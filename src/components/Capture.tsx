"use client";

import { Mic, Pencil, Sparkles, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, nowStamp, postJson, today, useStore } from "@/lib/client";
import { KIND_LABEL, newId, toDraft, type AiAction, type DataOf, type Draft, type Op } from "@/lib/types";
import { Editor } from "./forms";
import { Input, Sheet } from "./ui";

type Phase = "write" | "recording" | "transcribing" | "thinking" | "review";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Tie records saved together to each other: a new task to the contact or project created by the same note. */
function link(drafts: Draft[]): Draft[] {
  const people = drafts.filter((d) => d.kind === "contact").map((d) => ({ id: d.id, name: (d.data as DataOf<"contact">).name }));
  const projects = drafts.filter((d) => d.kind === "project").map((d) => ({ id: d.id, title: (d.data as DataOf<"project">).title }));
  return drafts.map((d) => {
    const data = { ...d.data } as Record<string, unknown>;
    if ((d.kind === "task" || d.kind === "touch") && !data.contactId && data.person) {
      const hit = people.find((p) => p.name && same(p.name, String(data.person)));
      if (hit) data.contactId = hit.id;
    }
    if (d.kind === "task" && !data.projectId && d.project) {
      const hit = projects.find((p) => same(p.title, d.project!));
      if (hit) data.projectId = hit.id;
    }
    if ((d.kind === "event" || d.kind === "protocol") && typeof data.people === "string") {
      const text = data.people.toLowerCase();
      const add = people.filter((p) => p.name.trim().length > 3 && text.includes(p.name.trim().toLowerCase())).map((p) => p.id);
      if (add.length) data.contactIds = [...new Set([...((data.contactIds as string[]) ?? []), ...add])];
    }
    return { ...d, data: data as Draft["data"] };
  });
}

const MAX_SECONDS = 300;
const MAX_BYTES = 4_200_000;

/** Dictate or type a note; the AI proposes records; the owner confirms them. */
export function Capture({ onClose, initialText = "" }: { onClose: () => void; initialText?: string }) {
  const { setup, items, save, toast } = useStore();
  const [phase, setPhase] = useState<Phase>("write");
  const [text, setText] = useState(initialText);
  const [source, setSource] = useState<"voice" | "text">("text");
  const [seconds, setSeconds] = useState(0);
  const [summary, setSummary] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelled = useRef(false);

  const stopTracks = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
  };

  useEffect(
    () => () => {
      cancelled.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stopTracks();
    },
    [],
  );

  const analyse = async (note: string) => {
    setPhase("thinking");
    try {
      const r = await postJson<{ summary: string; actions: AiAction[] }>("/api/ai", {
        mode: "note",
        text: note,
        now: nowStamp(),
      });
      const t = today();
      setSummary(r.summary);
      setDrafts(r.actions.map((a) => toDraft(a, a.id ? items.find((i) => i.id === a.id) : undefined, t)));
      setPhase("review");
    } catch (e) {
      toast((e as Error).message, true);
      setPhase("write");
    }
  };

  const upload = async (blob: Blob) => {
    if (blob.size > MAX_BYTES) {
      toast("Запись слишком длинная. Говорите не дольше пяти минут.", true);
      setPhase("write");
      return;
    }
    setPhase("transcribing");
    try {
      const form = new FormData();
      form.set("file", blob, blob.type.includes("mp4") ? "note.m4a" : "note.webm");
      const r = await api<{ text: string }>("/api/transcribe", { method: "POST", body: form });
      if (!r.text) {
        toast("Речь не распознана. Попробуйте ещё раз, ближе к микрофону.", true);
        setPhase("write");
        return;
      }
      const joined = text.trim() ? `${text.trim()}\n${r.text}` : r.text;
      setText(joined);
      setSource("voice");
      if (setup.ai) await analyse(joined);
      else setPhase("write");
    } catch (e) {
      toast((e as Error).message, true);
      setPhase("write");
    }
  };

  // Called straight from the tap: the browser asks for the microphone here.
  const record = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = () => {
        stopTracks();
        if (!cancelled.current) void upload(new Blob(chunks, { type: rec.mimeType }));
      };
      recorder.current = rec;
      rec.start(1000);
      setSeconds(0);
      setPhase("recording");
      timer.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS && rec.state === "recording") rec.stop();
          return s + 1;
        });
      }, 1000);
    } catch {
      toast("Нет доступа к микрофону. Разрешите его в настройках браузера.", true);
    }
  };

  const apply = async () => {
    setSaving(true);
    const chosen = link(drafts.filter((d) => d.include));
    const ops: Op[] = chosen.map((d) => ({ op: "put", id: d.id, kind: d.kind, data: d.data }));
    ops.push({
      op: "put",
      id: newId(),
      kind: "note",
      data: { text, source, summary, applied: chosen.map((d) => d.label) },
    });
    const ok = await save(ops);
    setSaving(false);
    if (ok) {
      toast(chosen.length ? `Записано: ${chosen.length}` : "Заметка сохранена");
      onClose();
    }
  };

  const chosen = drafts.filter((d) => d.include).length;
  const busy = phase === "transcribing" || phase === "thinking";
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  if (editing) {
    return (
      <Editor
        kind={editing.kind}
        initial={editing.data as never}
        isNew={editing.op === "create"}
        onClose={() => setEditing(null)}
        onSave={(data) => {
          setDrafts((ds) => ds.map((d) => (d.key === editing.key ? { ...d, data } : d)));
          setEditing(null);
        }}
      />
    );
  }

  return (
    <Sheet
      title={phase === "review" ? "Проверьте, что записать" : "Новая заметка"}
      onClose={onClose}
      footer={
        phase === "review" ? (
          <>
            <button className="btn" onClick={() => setPhase("write")}>
              <Pencil size={18} /> Текст
            </button>
            <button className="btn primary" disabled={saving} onClick={apply}>
              {chosen ? `Записать (${chosen})` : "Сохранить только заметку"}
            </button>
          </>
        ) : phase === "write" ? (
          <>
            {setup.ai && (
              <button className="btn" disabled={!text.trim()} onClick={() => apply()}>
                Только заметка
              </button>
            )}
            <button
              className="btn primary"
              disabled={!text.trim()}
              onClick={() => (setup.ai ? analyse(text.trim()) : apply())}
            >
              {setup.ai ? (
                <>
                  <Sparkles size={18} /> Разобрать
                </>
              ) : (
                "Сохранить заметку"
              )}
            </button>
          </>
        ) : undefined
      }
    >
      {phase === "review" ? (
        <div className="form">
          {summary && <p className="hint">{summary}</p>}
          <p className="quote">{text}</p>
          {drafts.length === 0 ? (
            <div className="notice">ИИ не нашёл в заметке ничего для разделов. Она сохранится как текст.</div>
          ) : (
            <div>
              {drafts.map((d) => (
                <div className="draft" key={d.key}>
                  <input
                    type="checkbox"
                    className="tick"
                    aria-label={`Записать: ${d.label}`}
                    checked={d.include}
                    onChange={(e) =>
                      setDrafts((ds) => ds.map((x) => (x.key === d.key ? { ...x, include: e.target.checked } : x)))
                    }
                  />
                  <div className="draft-main">
                    <div className="row-title">{d.label}</div>
                    <div className="choices" style={{ marginTop: 6 }}>
                      <span className="chip accent">{KIND_LABEL[d.kind]}</span>
                      <span className="chip">{d.op === "update" ? "изменение записи" : "новая запись"}</span>
                    </div>
                  </div>
                  <button className="btn small" onClick={() => setEditing(d)}>
                    Изменить
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="form">
          <div className="capture-stage">
            {busy ? (
              <>
                <div className="spinner" role="status" aria-label="Идёт обработка" />
                <p className="hint">
                  {phase === "transcribing" ? "Распознаю речь…" : "Разбираю заметку. Обычно это до полминуты."}
                </p>
              </>
            ) : phase === "recording" ? (
              <>
                <button className="rec-btn live" onClick={() => recorder.current?.stop()} aria-label="Остановить запись">
                  <Square size={30} fill="currentColor" />
                </button>
                <div className="timer">{clock}</div>
                <p className="hint">Говорите. Нажмите, когда закончите.</p>
              </>
            ) : (
              <>
                <button className="rec-btn" disabled={!setup.stt} onClick={record} aria-label="Начать запись">
                  <Mic size={38} />
                </button>
                <p className="hint">
                  {setup.stt
                    ? "Нажмите и расскажите: встреча, поручение, звонок, расход, новый контакт."
                    : "Распознавание речи пока не подключено. Напишите заметку текстом."}
                </p>
              </>
            )}
          </div>
          {!busy && phase !== "recording" && (
            <Input
              label="Или напишите"
              rows={5}
              value={text}
              onChange={(v) => {
                setText(v);
                if (!v) setSource("text");
              }}
              placeholder="Завтра в 15:00 встреча с Ермеком в офисе. Потратил 12 500 на продукты."
            />
          )}
        </div>
      )}
    </Sheet>
  );
}
