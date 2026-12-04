"use client";

import { Camera, Plus, Sparkles, Trash2, X } from "lucide-react";
import { createContext, useContext, useRef, useState } from "react";
import { api, nowStamp, postJson, shrinkImage, today, useStore, type Tab } from "@/lib/client";
import {
  DATE_TYPES,
  DATE_TYPE_LABEL,
  KIND_LABEL,
  MAIL_STATUS,
  MAIL_STATUS_LABEL,
  PROJECT_STATUS,
  PROJECT_STATUS_LABEL,
  TASK_SIDES,
  TASK_SIDE_LABEL,
  TOUCH_CHANNELS,
  TOUCH_CHANNEL_LABEL,
  newId,
  parseData,
  type AiCardResult,
  type AiMailResult,
  type DataOf,
  type Kind,
} from "@/lib/types";
import { Input, Seg, Sheet } from "./ui";

type FormKind = Exclude<Kind, "settings">;
type FormProps<K extends FormKind> = {
  value: DataOf<K>;
  set: (patch: Partial<DataOf<K>>) => void;
};

/** Lets a field inside the editor save the record and jump to another page. */
const LeaveContext = createContext<((to: Tab, id: string) => void) | null>(null);

/** Suggest contacts whose name or company matches what is typed. */
function useContactSearch(query: string, skip: string[] = []) {
  const { list } = useStore();
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return list("contact")
    .filter((c) => !skip.includes(c.id) && `${c.data.name} ${c.data.company}`.toLowerCase().includes(q))
    .slice(0, 5);
}

/** One person: free text, tied to a contact when one is picked from the suggestions. */
function PersonField({
  label,
  person,
  contactId,
  onChange,
}: {
  label: string;
  person: string;
  contactId: string;
  onChange: (patch: { person: string; contactId: string }) => void;
}) {
  const found = useContactSearch(contactId ? "" : person);
  return (
    <div className="field">
      <Input
        label={label}
        value={person}
        placeholder="Имя"
        onChange={(v) => onChange({ person: v, contactId: "" })}
      />
      {contactId ? (
        <span className="hint">Связано с карточкой контакта.</span>
      ) : (
        found.length > 0 && (
          <div className="choices">
            {found.map((c) => (
              <button
                key={c.id}
                type="button"
                className="choice"
                onClick={() => onChange({ person: c.data.name, contactId: c.id })}
              >
                {c.data.name}
                {c.data.company ? `, ${c.data.company}` : ""}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

/** Several contacts linked to a record, so it shows up in their history. */
function ContactsField({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { list } = useStore();
  const [q, setQ] = useState("");
  const found = useContactSearch(q, value);
  const chosen = list("contact").filter((c) => value.includes(c.id));
  const leave = useContext(LeaveContext);
  if (list("contact").length === 0) return null;
  return (
    <div className="field">
      <span className="label">Связанные люди</span>
      {chosen.length > 0 && (
        <div className="who">
          {chosen.map((c) => (
            <div className="who-row" key={c.id}>
              <button type="button" disabled={!leave} onClick={() => leave?.("contact", c.id)}>
                {c.data.name}
                <small>{[c.data.company, c.data.position].filter(Boolean).join(", ") || "Открыть карточку"}</small>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Отвязать: ${c.data.name}`}
                onClick={() => onChange(value.filter((id) => id !== c.id))}
              >
                <X size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
      <input
        className="input"
        aria-label="Найти контакт"
        placeholder="Привязать: имя или компания"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {found.length > 0 && (
        <div className="choices">
          {found.map((c) => (
            <button
              key={c.id}
              type="button"
              className="choice"
              onClick={() => {
                onChange([...value, c.id]);
                setQ("");
              }}
            >
              {c.data.name}
              {c.data.company ? `, ${c.data.company}` : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MailForm({ value, set }: FormProps<"mail">) {
  const { setup, toast } = useStore();
  const [busy, setBusy] = useState(false);
  const parse = async () => {
    setBusy(true);
    try {
      const r = await postJson<AiMailResult>("/api/ai", { mode: "mail", text: value.body, now: nowStamp() });
      set({
        from: r.from || value.from,
        subject: r.subject || value.subject,
        receivedAt: r.receivedAt || value.receivedAt,
        summary: r.summary || value.summary,
        dueDate: r.dueDate || value.dueDate,
        status: r.needsReply && value.status === "new" ? "reply" : value.status,
      });
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Input
        label="Текст письма"
        rows={6}
        value={value.body}
        onChange={(body) => set({ body })}
        placeholder="Скопируйте письмо из почты и вставьте сюда"
      />
      {setup.ai && (
        <button type="button" className="btn soft" disabled={busy || value.body.trim().length < 20} onClick={parse}>
          <Sparkles size={18} />
          {busy ? "Разбираю…" : "Заполнить поля по тексту"}
        </button>
      )}
      <Input label="От кого" value={value.from} onChange={(from) => set({ from })} />
      <ContactsField value={value.contactIds} onChange={(contactIds) => set({ contactIds })} />
      <Input label="Тема" value={value.subject} onChange={(subject) => set({ subject })} />
      <Seg
        label="Что с письмом"
        options={MAIL_STATUS.map((s) => [s, MAIL_STATUS_LABEL[s]] as const)}
        value={value.status}
        onChange={(status) => set({ status })}
      />
      <div className="pair">
        <Input label="Получено" type="date" value={value.receivedAt} onChange={(receivedAt) => set({ receivedAt })} />
        <Input label="Срок ответа" type="date" value={value.dueDate} onChange={(dueDate) => set({ dueDate })} />
      </div>
      <Input label="Суть" rows={3} value={value.summary} onChange={(summary) => set({ summary })} />
    </>
  );
}

function EventForm({ value, set }: FormProps<"event">) {
  const date = value.start.slice(0, 10);
  const time = value.start.slice(11, 16);
  const endTime = value.end.slice(11, 16);
  const compose = (d: string, t: string) => (d ? (t ? `${d}T${t}` : d) : "");
  return (
    <>
      <Input label="Что" value={value.title} onChange={(title) => set({ title })} placeholder="Встреча с…" />
      <Input
        label="Дата"
        type="date"
        value={date}
        onChange={(d) => set({ start: compose(d, time), end: endTime ? compose(d, endTime) : "" })}
      />
      <div className="pair">
        <Input label="Начало" type="time" value={time} onChange={(t) => set({ start: compose(date, t) })} />
        <Input label="Конец" type="time" value={endTime} onChange={(t) => set({ end: t ? compose(date, t) : "" })} />
      </div>
      <Input label="Где" value={value.location} onChange={(location) => set({ location })} />
      <Input label="Участники" value={value.people} onChange={(people) => set({ people })} />
      <ContactsField value={value.contactIds} onChange={(contactIds) => set({ contactIds })} />
      <Input label="Заметки" rows={3} value={value.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

function DateForm({ value, set }: FormProps<"date">) {
  return (
    <>
      <Input label="Что" value={value.title} onChange={(title) => set({ title })} placeholder="День рождения мамы" />
      <Input label="Дата" type="date" value={value.date} onChange={(date) => set({ date })} />
      <div className="field">
        <span className="label">Тип</span>
        <div className="choices">
          {DATE_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              className="choice"
              aria-pressed={value.type === t}
              onClick={() => set({ type: t, yearly: t === "birthday" || t === "anniversary" })}
            >
              {DATE_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={value.yearly} onChange={(e) => set({ yearly: e.target.checked })} />
        Повторяется каждый год
      </label>
      <Input label="Заметки" rows={2} value={value.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

function ProtocolForm({ value, set }: FormProps<"protocol">) {
  const decisions = value.decisions;
  const actions = value.actions;
  return (
    <>
      <Seg
        options={[
          ["meeting", "Протокол встречи"],
          ["decision", "Чужое решение"],
        ]}
        value={value.type}
        onChange={(type) => set({ type })}
      />
      <Input label="Название" value={value.title} onChange={(title) => set({ title })} />
      <div className="pair">
        <Input label="Дата" type="date" value={value.date} onChange={(date) => set({ date })} />
        <Input
          label={value.type === "decision" ? "Кто решил" : "Кто вёл"}
          value={value.author}
          onChange={(author) => set({ author })}
        />
      </div>
      <Input label="Участники" value={value.people} onChange={(people) => set({ people })} />
      <ContactsField value={value.contactIds} onChange={(contactIds) => set({ contactIds })} />
      <Input label="Суть" rows={3} value={value.summary} onChange={(summary) => set({ summary })} />

      <div className="field">
        <span className="label">Решения</span>
        <div className="sublist">
          {decisions.map((d, i) => (
            <div className="subitem" key={i}>
              <textarea
                className="input"
                rows={2}
                aria-label={`Решение ${i + 1}`}
                value={d}
                onChange={(e) => set({ decisions: decisions.map((x, j) => (j === i ? e.target.value : x)) })}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label="Убрать решение"
                onClick={() => set({ decisions: decisions.filter((_, j) => j !== i) })}
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
          <button type="button" className="btn small" onClick={() => set({ decisions: [...decisions, ""] })}>
            <Plus size={16} /> Решение
          </button>
        </div>
      </div>

      <div className="field">
        <span className="label">Поручения участникам</span>
        <div className="sublist">
          {actions.map((a, i) => {
            const patch = (p: Partial<(typeof actions)[number]>) =>
              set({ actions: actions.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div className="subitem" key={a.id}>
                <input
                  type="checkbox"
                  className="tick"
                  aria-label="Выполнено"
                  checked={a.done}
                  onChange={(e) => patch({ done: e.target.checked })}
                />
                <div className="form">
                  <textarea
                    className="input"
                    rows={2}
                    aria-label="Что сделать"
                    placeholder="Что сделать"
                    value={a.text}
                    onChange={(e) => patch({ text: e.target.value })}
                  />
                  <div className="pair">
                    <input
                      className="input"
                      aria-label="Кто отвечает"
                      placeholder="Кто"
                      value={a.owner}
                      onChange={(e) => patch({ owner: e.target.value })}
                    />
                    <input
                      className="input"
                      type="date"
                      aria-label="Срок"
                      value={a.due}
                      onChange={(e) => patch({ due: e.target.value })}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Убрать поручение"
                  onClick={() => set({ actions: actions.filter((_, j) => j !== i) })}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="btn small"
            onClick={() => set({ actions: [...actions, { id: newId(), text: "", owner: "", due: "", done: false }] })}
          >
            <Plus size={16} /> Поручение
          </button>
        </div>
      </div>
    </>
  );
}

function TxnForm({ value, set }: FormProps<"txn">) {
  const { settings } = useStore();
  const [raw, setRaw] = useState(value.amount ? String(value.amount) : "");
  const cats = value.type === "income" ? settings.incomeCategories : settings.expenseCategories;
  const all = value.category && !cats.includes(value.category) ? [...cats, value.category] : cats;
  return (
    <>
      <Seg
        options={[
          ["expense", "Расход"],
          ["income", "Доход"],
        ]}
        value={value.type}
        onChange={(type) => set({ type, category: "" })}
      />
      <Input
        label={`Сумма, ${settings.currency}`}
        big
        inputMode="decimal"
        value={raw}
        placeholder="0"
        onChange={(v) => {
          const clean = v.replace(/[^\d.,]/g, "");
          setRaw(clean);
          const num = Number(clean.replace(",", "."));
          set({ amount: Number.isFinite(num) ? num : 0 });
        }}
      />
      <div className="field">
        <span className="label">Категория</span>
        <div className="choices">
          {all.map((c) => (
            <button
              key={c}
              type="button"
              className="choice"
              aria-pressed={value.category === c}
              onClick={() => set({ category: c })}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="pair">
        <Input label="Дата" type="date" value={value.date} onChange={(date) => set({ date })} />
        <Input label="Кто" value={value.who} onChange={(who) => set({ who })} placeholder="Я, жена…" />
      </div>
      <Input label="Комментарий" value={value.note} onChange={(note) => set({ note })} />
    </>
  );
}

function ContactForm({ value, set }: FormProps<"contact">) {
  const { setup, toast } = useStore();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onPhoto = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const { blob, dataUrl } = await shrinkImage(f);
      const upload = api<{ id: string }>("/api/files", {
        method: "POST",
        headers: { "content-type": "image/jpeg" },
        body: blob,
      });
      const read = setup.ai
        ? postJson<AiCardResult>("/api/ai", { mode: "card", image: dataUrl }).catch((e) => {
            toast((e as Error).message, true);
            return null;
          })
        : Promise.resolve(null);
      const [{ id }, card] = await Promise.all([upload, read]);
      const patch: Partial<DataOf<"contact">> = { cardId: id };
      if (card) {
        for (const k of ["name", "company", "position", "phone", "email"] as const) {
          if (card[k] && !value[k]) patch[k] = card[k]!;
        }
        if (card.notes) patch.notes = value.notes ? `${value.notes}\n${card.notes}` : card.notes;
      }
      set(patch);
    } catch (e) {
      toast((e as Error).message || "Не удалось обработать фото.", true);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };

  return (
    <>
      <input
        ref={file}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => onPhoto(e.target.files?.[0])}
      />
      {value.cardId && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="card-photo" src={`/api/files/${value.cardId}`} alt="Визитка" />
      )}
      <button type="button" className="btn soft" disabled={busy} onClick={() => file.current?.click()}>
        <Camera size={18} />
        {busy ? "Читаю визитку…" : value.cardId ? "Переснять визитку" : "Сфотографировать визитку"}
      </button>
      {!setup.ai && <p className="hint">Фото сохранится. Поля заполнятся сами, когда подключите ИИ.</p>}
      <Input label="Имя" value={value.name} onChange={(name) => set({ name })} />
      <div className="pair">
        <Input label="Компания" value={value.company} onChange={(company) => set({ company })} />
        <Input label="Должность" value={value.position} onChange={(position) => set({ position })} />
      </div>
      <Input label="Телефон" inputMode="tel" value={value.phone} onChange={(phone) => set({ phone })} />
      <Input label="Почта" inputMode="email" value={value.email} onChange={(email) => set({ email })} />
      <Input label="Метки" value={value.tags} onChange={(tags) => set({ tags })} placeholder="банк, партнёр" />
      <Input label="Где познакомились" value={value.source} onChange={(source) => set({ source })} />
      <Input label="Связаться снова" type="date" value={value.followUp} onChange={(followUp) => set({ followUp })} />
      <Input label="Заметки" rows={4} value={value.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

function TaskForm({ value, set }: FormProps<"task">) {
  const { list } = useStore();
  const projects = list("project").filter((p) => p.data.status !== "done" || p.id === value.projectId);
  return (
    <>
      <Input label="Что нужно сделать" rows={2} value={value.text} onChange={(text) => set({ text })} />
      <Seg
        label="Кто кому должен"
        options={TASK_SIDES.map((x) => [x, TASK_SIDE_LABEL[x]] as const)}
        value={value.side}
        onChange={(side) => set({ side })}
      />
      <PersonField
        label={value.side === "me" ? "Кто ждёт" : "От кого жду"}
        person={value.person}
        contactId={value.contactId}
        onChange={set}
      />
      <Input label="Срок" type="date" value={value.due} onChange={(due) => set({ due })} />
      {projects.length > 0 && (
        <div className="field">
          <span className="label">Проект</span>
          <div className="choices">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                className="choice"
                aria-pressed={value.projectId === p.id}
                onClick={() => set({ projectId: value.projectId === p.id ? "" : p.id })}
              >
                {p.data.title}
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={value.done}
          onChange={(e) => set({ done: e.target.checked, doneAt: e.target.checked ? today() : "" })}
        />
        Выполнено
      </label>
      <Input label="Заметки" rows={3} value={value.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

function ProjectForm({ value, set }: FormProps<"project">) {
  return (
    <>
      <Input label="Название" value={value.title} onChange={(title) => set({ title })} />
      <Seg
        label="Состояние"
        options={PROJECT_STATUS.map((x) => [x, PROJECT_STATUS_LABEL[x]] as const)}
        value={value.status}
        onChange={(status) => set({ status })}
      />
      <Input label="Цель" rows={2} value={value.goal} onChange={(goal) => set({ goal })} />
      <Input label="Срок" type="date" value={value.due} onChange={(due) => set({ due })} />
      <Input label="Заметки" rows={4} value={value.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

function TouchForm({ value, set }: FormProps<"touch">) {
  return (
    <>
      <PersonField label="С кем" person={value.person} contactId={value.contactId} onChange={set} />
      <div className="field">
        <span className="label">Как</span>
        <div className="choices">
          {TOUCH_CHANNELS.map((c) => (
            <button
              key={c}
              type="button"
              className="choice"
              aria-pressed={value.channel === c}
              onClick={() => set({ channel: c })}
            >
              {TOUCH_CHANNEL_LABEL[c]}
            </button>
          ))}
        </div>
      </div>
      <Input label="Когда" type="date" value={value.date} onChange={(date) => set({ date })} />
      <Input label="О чём говорили" rows={4} value={value.summary} onChange={(summary) => set({ summary })} />
    </>
  );
}

function NoteForm({ value, set }: FormProps<"note">) {
  return (
    <>
      {value.summary && <p className="hint">{value.summary}</p>}
      <Input label="Текст" rows={8} value={value.text} onChange={(text) => set({ text })} />
      {value.applied.length > 0 && (
        <div className="field">
          <span className="label">Что было записано по этой заметке</span>
          <div className="choices">
            {value.applied.map((a, i) => (
              <span className="chip accent" key={i}>
                {a}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** A record can be saved once any of these fields is filled. */
const REQUIRED: Record<FormKind, string[]> = {
  mail: ["subject", "from"],
  event: ["title"],
  date: ["title"],
  protocol: ["title"],
  txn: ["amount"],
  contact: ["name"],
  task: ["text"],
  project: ["title"],
  touch: ["person", "summary"],
  note: ["text"],
};

const PRESETS: Partial<Record<FormKind, () => Record<string, unknown>>> = {
  mail: () => ({ receivedAt: today() }),
  event: () => ({ start: today() }),
  protocol: () => ({ date: today() }),
  txn: () => ({ date: today() }),
  touch: () => ({ date: today() }),
};

export function blank<K extends FormKind>(kind: K, preset?: Record<string, unknown>): DataOf<K> {
  return parseData(kind, { ...PRESETS[kind]?.(), ...preset });
}

/** The edit sheet for one record of any kind. It never talks to the server itself. */
export function Editor<K extends FormKind>({
  kind,
  initial,
  isNew,
  onSave,
  onDelete,
  onClose,
  onLeave,
}: {
  kind: K;
  initial: DataOf<K>;
  isNew: boolean;
  onSave: (data: DataOf<K>) => void;
  onDelete?: () => void;
  onClose: () => void;
  /** Go to another page; unsaved changes are saved first. */
  onLeave?: (to: Tab, id: string) => void;
}) {
  const [value, setValue] = useState<DataOf<K>>(initial);
  const [confirm, setConfirm] = useState(false);
  const set = (patch: Partial<DataOf<K>>) => setValue((v) => ({ ...v, ...patch }));
  const filled = REQUIRED[kind].some((f) => Boolean((value as Record<string, unknown>)[f]));
  const props = { value, set } as unknown as { value: never; set: never };
  const leave = (to: Tab, id: string) => {
    if (value !== initial && filled) onSave(value);
    onLeave?.(to, id);
  };

  return (
    <Sheet
      title={isNew ? `${KIND_LABEL[kind]}: новая запись` : KIND_LABEL[kind]}
      onClose={onClose}
      footer={
        confirm ? (
          <>
            <button className="btn" onClick={() => setConfirm(false)}>
              Оставить
            </button>
            <button className="btn primary" style={{ background: "var(--bad)", color: "#fff" }} onClick={onDelete}>
              Удалить навсегда
            </button>
          </>
        ) : (
          <>
            {onDelete && (
              <button className="btn danger" aria-label="Удалить" onClick={() => setConfirm(true)}>
                <Trash2 size={18} />
              </button>
            )}
            <button className="btn primary" disabled={!filled} onClick={() => onSave(value)}>
              Сохранить
            </button>
          </>
        )
      }
    >
      <LeaveContext.Provider value={onLeave ? leave : null}>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        {kind === "mail" && <MailForm {...props} />}
        {kind === "event" && <EventForm {...props} />}
        {kind === "date" && <DateForm {...props} />}
        {kind === "protocol" && <ProtocolForm {...props} />}
        {kind === "txn" && <TxnForm {...props} />}
        {kind === "contact" && <ContactForm {...props} />}
        {kind === "task" && <TaskForm {...props} />}
        {kind === "project" && <ProjectForm {...props} />}
        {kind === "touch" && <TouchForm {...props} />}
        {kind === "note" && <NoteForm {...props} />}
      </form>
      </LeaveContext.Provider>
    </Sheet>
  );
}
