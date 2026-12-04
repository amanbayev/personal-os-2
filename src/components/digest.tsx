"use client";

import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import {
  addDays,
  fmtDay,
  fmtMoney,
  fmtShort,
  fmtTime,
  nowStamp,
  parseDay,
  postJson,
  today,
  useStore,
  ymd,
  type EditTarget,
} from "@/lib/client";
import { momentsWith } from "@/lib/derive";
import { MAIL_STATUS_LABEL, TOUCH_CHANNEL_LABEL, newId, type Item, type Kind } from "@/lib/types";
import { TaskRow } from "./people";
import { Empty, Head, Seg } from "./ui";

type Mode = "day" | "week";
type Line = { key: string; when: string; title: string; sub: string; target: EditTarget };

const of = <K extends Kind>(items: Item[], kind: K) => items.filter((i): i is Item<K> => i.kind === kind);
const madeOn = (i: Item) => ymd(new Date(i.createdAt));

function bounds(anchor: string, mode: Mode) {
  if (mode === "day") return { from: anchor, to: anchor };
  const from = addDays(anchor, -((parseDay(anchor).getDay() + 6) % 7));
  return { from, to: addDays(from, 6) };
}

/** Everything that happened in a period, counted from the records. */
function collect(items: Item[], from: string, to: string, t: string) {
  const inside = (day: string) => day >= from && day <= to;
  const events = of(items, "event")
    .filter((e) => inside(e.data.start.slice(0, 10)))
    .sort((a, b) => a.data.start.localeCompare(b.data.start));
  const touches = of(items, "touch").filter((x) => inside(x.data.date));
  const protocols = of(items, "protocol").filter((p) => inside(p.data.date));
  const mails = of(items, "mail").filter((m) => inside(m.data.receivedAt));
  const tasks = of(items, "task");
  const closed = tasks.filter((x) => x.data.done && inside(x.data.doneAt));
  const added = tasks.filter((x) => inside(madeOn(x)));
  const open = tasks.filter((x) => !x.data.done).sort((a, b) => (a.data.due || "9999").localeCompare(b.data.due || "9999"));
  const txns = of(items, "txn").filter((x) => inside(x.data.date));
  const spent = txns.filter((x) => x.data.type === "expense").reduce((s, x) => s + x.data.amount, 0);
  const earned = txns.filter((x) => x.data.type === "income").reduce((s, x) => s + x.data.amount, 0);
  const cats = new Map<string, number>();
  for (const x of txns) {
    if (x.data.type === "expense") cats.set(x.data.category || "Без категории", (cats.get(x.data.category || "Без категории") ?? 0) + x.data.amount);
  }
  const people = of(items, "contact")
    .map((c) => ({ c, n: momentsWith(c, items).filter((m) => inside(m.day) && m.day <= t).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const projects = of(items, "project")
    .map((p) => ({
      p,
      closed: closed.filter((x) => x.data.projectId === p.id).length,
      added: added.filter((x) => x.data.projectId === p.id).length,
    }))
    .filter((x) => x.closed + x.added > 0);
  const span = to === from ? 1 : 7;
  const nextFrom = addDays(to, 1);
  const nextTo = addDays(to, span);
  return {
    events,
    touches,
    protocols,
    mails,
    closed,
    added,
    mine: open.filter((x) => x.data.side === "me"),
    theirs: open.filter((x) => x.data.side === "them"),
    spent,
    earned,
    cats: [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4),
    people,
    projects,
    newContacts: of(items, "contact").filter((c) => inside(madeOn(c))),
    notes: of(items, "note").filter((n) => inside(madeOn(n))).length,
    next: {
      events: of(items, "event")
        .filter((e) => e.data.start.slice(0, 10) >= nextFrom && e.data.start.slice(0, 10) <= nextTo)
        .sort((a, b) => a.data.start.localeCompare(b.data.start)),
      due: open.filter((x) => x.data.due >= nextFrom && x.data.due <= nextTo),
    },
  };
}

function Lines({ lines }: { lines: Line[] }) {
  const { edit } = useStore();
  return (
    <div className="list">
      {lines.map((l) => (
        <button key={l.key} className="row" onClick={() => edit(l.target)}>
          {l.when && <span className={`row-time ${l.when.length > 5 ? "date" : ""}`}>{l.when}</span>}
          <span className="row-main">
            <span className="row-title">{l.title}</span>
            {l.sub && <span className="row-sub">{l.sub}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function DigestView() {
  const { items, settings, setup, save, toast, go } = useStore();
  const t = today();
  const [mode, setMode] = useState<Mode>("day");
  const [anchor, setAnchor] = useState(t);
  const [written, setWritten] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { from, to } = bounds(anchor, mode);
  const key = `${mode}:${from}`;
  const f = useMemo(() => collect(items, from, to, t), [items, from, to, t]);
  const cur = settings.currency;
  const label = mode === "day" ? fmtDay(from) : `${fmtShort(from)} – ${fmtShort(to)}`;
  const stamp = (day: string, time = "") => (mode === "day" ? time || "—" : fmtShort(day));

  const met: Line[] = [
    ...f.events.map((e) => ({
      key: e.id,
      when: stamp(e.data.start.slice(0, 10), fmtTime(e.data.start)),
      title: e.data.title,
      sub: ["Встреча", e.data.people, e.data.location].filter(Boolean).join(" · "),
      target: { kind: "event" as const, id: e.id },
    })),
    ...f.touches.map((x) => ({
      key: x.id,
      when: stamp(x.data.date),
      title: x.data.person || TOUCH_CHANNEL_LABEL[x.data.channel],
      sub: [TOUCH_CHANNEL_LABEL[x.data.channel], x.data.summary].filter(Boolean).join(" · "),
      target: { kind: "touch" as const, id: x.id },
    })),
    ...f.protocols.map((p) => ({
      key: p.id,
      when: stamp(p.data.date),
      title: p.data.title,
      sub: [p.data.type === "decision" ? "Решение" : "Протокол", p.data.decisions.length ? `решений: ${p.data.decisions.length}` : ""]
        .filter(Boolean)
        .join(" · "),
      target: { kind: "protocol" as const, id: p.id },
    })),
  ];
  const mailLines: Line[] = f.mails.map((m) => ({
    key: m.id,
    when: stamp(m.data.receivedAt),
    title: m.data.subject || "Без темы",
    sub: [MAIL_STATUS_LABEL[m.data.status], m.data.from].filter(Boolean).join(" · "),
    target: { kind: "mail" as const, id: m.id },
  }));
  const nextLines: Line[] = f.next.events.map((e) => ({
    key: e.id,
    when: fmtShort(e.data.start.slice(0, 10)),
    title: e.data.title,
    sub: [fmtTime(e.data.start), e.data.people].filter(Boolean).join(" · "),
    target: { kind: "event" as const, id: e.id },
  }));
  const empty =
    met.length + mailLines.length + f.closed.length + f.added.length + f.newContacts.length + f.notes === 0 &&
    f.spent + f.earned === 0;

  const write = async () => {
    setBusy(true);
    const task = (x: Item<"task">) => ({ what: x.data.text, who: x.data.person, due: x.data.due, overdue: Boolean(x.data.due && x.data.due < t) });
    const facts = {
      period: mode === "day" ? from : `${from}..${to}`,
      meetings: f.events.map((e) => ({ title: e.data.title, start: e.data.start, people: e.data.people })),
      interactions: f.touches.map((x) => ({ person: x.data.person, how: x.data.channel, date: x.data.date, about: x.data.summary })),
      protocols: f.protocols.map((p) => ({ title: p.data.title, date: p.data.date, decisions: p.data.decisions })),
      mailReceived: f.mails.map((m) => ({ from: m.data.from, subject: m.data.subject, status: m.data.status, due: m.data.dueDate })),
      tasksClosedInPeriod: f.closed.map((x) => ({ what: x.data.text, who: x.data.person, side: x.data.side })),
      tasksAddedInPeriod: f.added.map((x) => ({ what: x.data.text, who: x.data.person, side: x.data.side })),
      ownerStillOwes: f.mine.slice(0, 40).map(task),
      othersOweOwner: f.theirs.slice(0, 40).map(task),
      peopleInTouch: f.people.slice(0, 30).map((x) => ({ name: x.c.data.name, times: x.n })),
      newContacts: f.newContacts.map((c) => ({ name: c.data.name, company: c.data.company })),
      projects: f.projects.map((x) => ({ title: x.p.data.title, tasksClosed: x.closed, tasksAdded: x.added })),
      budget: { currency: cur, spent: f.spent, earned: f.earned, topExpenseCategories: f.cats },
      comingNext: {
        meetings: f.next.events.map((e) => ({ title: e.data.title, start: e.data.start })),
        tasksDue: f.next.due.slice(0, 20).map((x) => ({ what: x.data.text, who: x.data.person, side: x.data.side, due: x.data.due })),
      },
    };
    try {
      const r = await postJson<{ text: string }>("/api/ai", {
        mode: "digest",
        period: mode,
        text: JSON.stringify(facts),
        now: nowStamp(),
      });
      setWritten({ key, text: r.text });
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const keep = async () => {
    if (!written) return;
    const title = `${mode === "day" ? "Итоги дня" : "Итоги недели"}, ${label}`;
    const ok = await save([
      { op: "put", id: newId(), kind: "note", data: { text: written.text, source: "text", summary: title, applied: [] } },
    ]);
    if (ok) toast("Итог сохранён в заметках");
  };

  const text = written?.key === key ? written.text : "";

  return (
    <>
      <Head title="Итоги" sub="Что произошло и что осталось" />
      <Seg
        options={[
          ["day", "День"],
          ["week", "Неделя"],
        ]}
        value={mode}
        onChange={setMode}
      />
      <div className="cal-head">
        <button className="icon-btn" aria-label="Раньше" onClick={() => setAnchor(addDays(anchor, mode === "day" ? -1 : -7))}>
          <ChevronLeft size={22} />
        </button>
        <span className="cal-month">{label}</span>
        <button
          className="icon-btn"
          aria-label="Позже"
          disabled={to >= t}
          onClick={() => setAnchor(addDays(anchor, mode === "day" ? 1 : 7))}
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <div className="tiles">
        <div className="tile">
          <span className="tile-label">Встречи и общение</span>
          <span className="tile-value">{met.length}</span>
        </div>
        <div className="tile">
          <span className="tile-label">Закрыто поручений</span>
          <span className="tile-value">
            {f.closed.length}
            <small>новых: {f.added.length}</small>
          </span>
        </div>
        <div className="tile">
          <span className="tile-label">Писем получено</span>
          <span className="tile-value">{f.mails.length}</span>
        </div>
        <div className="tile">
          <span className="tile-label">Потрачено</span>
          <span className="tile-value">{fmtMoney(Math.round(f.spent), cur)}</span>
        </div>
      </div>

      {setup.ai && (
        <section className="section">
          {text ? (
            <>
              <p className="quote">{text}</p>
              <div className="actions" style={{ marginTop: 10 }}>
                <button className="btn small" onClick={keep}>
                  Сохранить в заметки
                </button>
                <button className="btn small" disabled={busy} onClick={write}>
                  {busy ? "Пишу…" : "Написать заново"}
                </button>
              </div>
            </>
          ) : (
            <button className="btn soft wide" disabled={busy} onClick={write}>
              <Sparkles size={18} /> {busy ? "Пишу итог…" : "Написать итог словами"}
            </button>
          )}
        </section>
      )}

      {empty && (
        <section className="section">
          <Empty title="За этот период записей нет">Продиктуйте, что было за день: встречи, звонки, поручения.</Empty>
        </section>
      )}

      {met.length > 0 && (
        <section className="section">
          <h2 className="section-title">Встречи и общение</h2>
          <Lines lines={met} />
        </section>
      )}

      {f.people.length > 0 && (
        <section className="section">
          <h2 className="section-title">С кем были на связи</h2>
          <div className="list">
            {f.people.slice(0, 12).map(({ c, n }) => (
              <button key={c.id} className="row" onClick={() => go("contact", c.id)}>
                <span className="row-main">
                  <span className="row-title">{c.data.name}</span>
                  <span className="row-sub">{[c.data.company, c.data.position].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="row-side">{n > 1 ? `${n} раза` : "1 раз"}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {f.closed.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            <span>Закрыто</span>
            <span>{f.closed.length}</span>
          </h2>
          <div className="list">
            {f.closed.map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        </section>
      )}

      {f.mine.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            <span>Сейчас ждут от вас</span>
            <span>{f.mine.length}</span>
          </h2>
          <div className="list">
            {f.mine.slice(0, 8).map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        </section>
      )}

      {f.theirs.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            <span>Сейчас ждёте вы</span>
            <span>{f.theirs.length}</span>
          </h2>
          <div className="list">
            {f.theirs.slice(0, 8).map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        </section>
      )}

      {mailLines.length > 0 && (
        <section className="section">
          <h2 className="section-title">Почта</h2>
          <Lines lines={mailLines} />
        </section>
      )}

      {f.projects.length > 0 && (
        <section className="section">
          <h2 className="section-title">Проекты</h2>
          <div className="list">
            {f.projects.map(({ p, closed, added }) => (
              <button key={p.id} className="row" onClick={() => go("project", p.id)}>
                <span className="row-main">
                  <span className="row-title">{p.data.title}</span>
                  <span className="row-sub">
                    {[closed ? `закрыто задач: ${closed}` : "", added ? `новых: ${added}` : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {f.newContacts.length > 0 && (
        <section className="section">
          <h2 className="section-title">Новые контакты</h2>
          <div className="list">
            {f.newContacts.map((c) => (
              <button key={c.id} className="row" onClick={() => go("contact", c.id)}>
                <span className="row-main">
                  <span className="row-title">{c.data.name}</span>
                  <span className="row-sub">{[c.data.company, c.data.position].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {f.spent + f.earned > 0 && (
        <section className="section">
          <h2 className="section-title">Бюджет</h2>
          <div className="list">
            {f.earned > 0 && (
              <div className="row">
                <span className="row-main">
                  <span className="row-title">Получено</span>
                </span>
                <span className="amount income">+{fmtMoney(f.earned, cur)}</span>
              </div>
            )}
            {f.cats.map(([name, sum]) => (
              <div className="row" key={name}>
                <span className="row-main">
                  <span className="row-title">{name}</span>
                </span>
                <span className="amount">−{fmtMoney(sum, cur)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {to >= t && nextLines.length + f.next.due.length > 0 && (
        <section className="section">
          <h2 className="section-title">{mode === "day" ? "Завтра" : "На следующей неделе"}</h2>
          {nextLines.length > 0 && <Lines lines={nextLines} />}
          {f.next.due.length > 0 && (
            <div className="list" style={{ marginTop: nextLines.length ? 10 : 0 }}>
              {f.next.due.slice(0, 8).map((x) => (
                <TaskRow key={x.id} task={x} />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
