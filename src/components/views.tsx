"use client";

import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FolderKanban,
  Handshake,
  HelpCircle,
  ListChecks,
  LogOut,
  Mail,
  Mic,
  Phone,
  Plus,
  Search,
  Sigma,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  addDays,
  diffDays,
  downloadVCard,
  fmtDay,
  fmtLong,
  fmtMoney,
  fmtMonth,
  fmtShort,
  fmtTime,
  inDays,
  nextOccurrence,
  parseDay,
  relDay,
  today,
  useStore,
  ymd,
  type Tab,
} from "@/lib/client";
import { momentsWith, peopleOn, rhythm } from "@/lib/derive";
import {
  DATE_TYPE_LABEL,
  MAIL_STATUS_LABEL,
  SETTINGS_ID,
  TASK_SIDE_LABEL,
  type DataOf,
  type Item,
  type Kind,
} from "@/lib/types";
import { Empty, Head, Input, Seg, Switch } from "./ui";

type Tone = "" | "bad" | "warn" | "accent" | "good";
type Entry = {
  key: string;
  day: string;
  time: string;
  title: string;
  sub: string;
  tone: Tone;
  kind: Exclude<Kind, "settings">;
  id: string;
};

/** Everything with a date on it, from every section, as one flat agenda. */
function useAgenda(): Entry[] {
  const { list, items } = useStore();
  return useMemo(() => {
    const t = today();
    const out: Entry[] = [];
    for (const e of list("event")) {
      if (!e.data.start) continue;
      out.push({
        key: e.id,
        day: e.data.start.slice(0, 10),
        time: fmtTime(e.data.start),
        title: e.data.title,
        sub: [e.data.location, peopleOn(e.data, items)]
          .filter(Boolean)
          .join(" · "),
        tone: "accent",
        kind: "event",
        id: e.id,
      });
    }
    for (const d of list("date")) {
      if (!d.data.date) continue;
      out.push({
        key: d.id,
        day: nextOccurrence(d.data.date, d.data.yearly, t),
        time: "",
        title: d.data.title,
        sub: DATE_TYPE_LABEL[d.data.type],
        tone: "warn",
        kind: "date",
        id: d.id,
      });
    }
    for (const m of list("mail")) {
      if (m.data.status === "done" || !m.data.dueDate) continue;
      out.push({
        key: m.id,
        day: m.data.dueDate,
        time: "",
        title: m.data.subject || m.data.from,
        sub: `Письмо · ${MAIL_STATUS_LABEL[m.data.status]}${m.data.from ? ` · ${m.data.from}` : ""}`,
        tone: "",
        kind: "mail",
        id: m.id,
      });
    }
    for (const p of list("protocol")) {
      for (const a of p.data.actions) {
        if (a.done || !a.due) continue;
        out.push({
          key: `${p.id}:${a.id}`,
          day: a.due,
          time: "",
          title: a.text,
          sub: `Поручение${a.owner ? ` · ${a.owner}` : ""} · ${p.data.title}`,
          tone: "",
          kind: "protocol",
          id: p.id,
        });
      }
    }
    for (const x of list("task")) {
      if (x.data.done || !x.data.due) continue;
      out.push({
        key: x.id,
        day: x.data.due,
        time: "",
        title: x.data.text,
        sub: [TASK_SIDE_LABEL[x.data.side], x.data.person]
          .filter(Boolean)
          .join(" · "),
        tone: x.data.side === "me" ? "accent" : "",
        kind: "task",
        id: x.id,
      });
    }
    for (const c of list("contact")) {
      if (!c.data.followUp) continue;
      out.push({
        key: c.id,
        day: c.data.followUp,
        time: "",
        title: `Связаться: ${c.data.name}`,
        sub: [c.data.company, c.data.phone].filter(Boolean).join(" · "),
        tone: "",
        kind: "contact",
        id: c.id,
      });
    }
    return out.sort((a, b) =>
      (a.day + (a.time || "99")).localeCompare(b.day + (b.time || "99")),
    );
  }, [list, items]);
}

function AgendaRow({ e, late }: { e: Entry; late?: boolean }) {
  const { edit } = useStore();
  return (
    <button className="row" onClick={() => edit({ kind: e.kind, id: e.id })}>
      <span className={`stripe ${late ? "bad" : e.tone}`} />
      {!late && (
        <span className={`row-time ${e.time ? "" : "none"}`}>
          {e.time || "—"}
        </span>
      )}
      <span className="row-main">
        <span className="row-title">{e.title}</span>
        {e.sub && <span className="row-sub">{e.sub}</span>}
      </span>
      {late && <span className="chip bad">{inDays(e.day)}</span>}
    </button>
  );
}

const monthOf = (day: string) => day.slice(0, 7);
export function TodayView() {
  const { list, go, setup } = useStore();
  const agenda = useAgenda();
  const t = today();
  const horizon = addDays(t, 7);
  const late = agenda.filter(
    (e) => e.day < t && e.kind !== "event" && e.kind !== "date",
  );
  const ahead = agenda.filter((e) => e.day >= t && e.day <= horizon);
  const days = [...new Set(ahead.map((e) => e.day))];
  const meetings = agenda.filter(
    (e) => e.kind === "event" && e.day === t,
  ).length;
  const open = list("task").filter((x) => !x.data.done);
  const mine = open.filter((x) => x.data.side === "me");
  const lateMine = mine.filter((x) => x.data.due && x.data.due < t).length;
  const waiting = open.filter((x) => x.data.side === "them").length;
  const projects = list("project").filter(
    (p) => p.data.status === "active",
  ).length;
  const week = Array.from({ length: 7 }, (_, i) =>
    addDays(t, i - ((parseDay(t).getDay() + 6) % 7)),
  );

  const tiles: {
    tab: Tab;
    label: string;
    icon: React.ReactNode;
    value: string;
    note?: string;
    lead?: boolean;
  }[] = [
    {
      tab: "tasks",
      label: "Ждут от меня",
      icon: <ListChecks size={15} />,
      value: String(mine.length),
      note: lateMine ? `просрочено ${lateMine}` : undefined,
      lead: true,
    },
    {
      tab: "tasks",
      label: "Я жду от других",
      icon: <Handshake size={15} />,
      value: String(waiting),
    },
    {
      tab: "calendar",
      label: "Встречи сегодня",
      icon: <CalendarDays size={15} />,
      value: String(meetings),
    },
    {
      tab: "projects",
      label: "Проекты в работе",
      icon: <FolderKanban size={15} />,
      value: String(projects),
    },
  ];

  return (
    <>
      <Head title={fmtLong(t)} sub="Персональная ОС">
        <button className="btn small" onClick={() => go("digest")}>
          <Sigma size={16} /> Итоги
        </button>
      </Head>
      <div className="week">
        {week.map((day) => (
          <button
            key={day}
            className={`${day === t ? "now" : ""} ${agenda.some((e) => e.day === day) ? "busy" : ""}`}
            aria-label={fmtDay(day)}
            onClick={() => go("calendar")}
          >
            {DOW[(parseDay(day).getDay() + 6) % 7]}
            <b>{Number(day.slice(8))}</b>
            <i />
          </button>
        ))}
      </div>
      <div className="tiles">
        {tiles.map((x) => (
          <button
            key={x.label}
            className={`tile ${x.lead ? "lead-tile" : ""}`}
            onClick={() => go(x.tab)}
          >
            <span className="tile-label">
              {x.icon}
              {x.label}
            </span>
            <span className="tile-value">
              {x.value}
              {x.note && <small>{x.note}</small>}
            </span>
          </button>
        ))}
      </div>

      {late.length > 0 && (
        <section className="section">
          <h2 className="section-title bad">Просрочено</h2>
          <div className="list">
            {late.map((e) => (
              <AgendaRow key={e.key} e={e} late />
            ))}
          </div>
        </section>
      )}

      {days.map((day) => (
        <section className="section" key={day}>
          <h2 className="section-title">
            <span>{relDay(day)}</span>
            {diffDays(day, t) < 2 && <span>{fmtDay(day)}</span>}
          </h2>
          <div className="list">
            {ahead
              .filter((e) => e.day === day)
              .map((e) => (
                <AgendaRow key={e.key} e={e} />
              ))}
          </div>
        </section>
      ))}

      {late.length === 0 && days.length === 0 && (
        <section className="section">
          <Empty title="На ближайшую неделю ничего нет">
            Нажмите на микрофон внизу и продиктуйте встречу, расход или
            поручение.
            {!setup.stt &&
              " Пока распознавание речи не подключено, заметку можно набрать текстом."}
          </Empty>
        </section>
      )}
    </>
  );
}

/* ---------- Mail ---------- */

const MAIL_FILTERS = [
  ["open", "В работе"],
  ["waiting", "Жду ответа"],
  ["done", "Готово"],
] as const;

export function MailView() {
  const { list, edit } = useStore();
  const [filter, setFilter] =
    useState<(typeof MAIL_FILTERS)[number][0]>("open");
  const t = today();
  const mails = list("mail")
    .filter((m) =>
      filter === "open"
        ? m.data.status === "new" || m.data.status === "reply"
        : m.data.status === filter,
    )
    .sort((a, b) =>
      filter === "done"
        ? b.data.receivedAt.localeCompare(a.data.receivedAt)
        : (a.data.dueDate || "9999").localeCompare(b.data.dueDate || "9999") ||
          b.data.receivedAt.localeCompare(a.data.receivedAt),
    );
  return (
    <>
      <Head title="Почта" sub="Письма, которые нельзя потерять">
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "mail" })}
        >
          <Plus size={16} /> Письмо
        </button>
      </Head>
      <Seg options={MAIL_FILTERS} value={filter} onChange={setFilter} />
      <div className="section" style={{ marginTop: 12 }}>
        {mails.length === 0 ? (
          <Empty
            title={filter === "open" ? "Все письма разобраны" : "Здесь пусто"}
          >
            {filter === "open" &&
              "Скопируйте важное письмо из рабочей почты и добавьте его сюда."}
          </Empty>
        ) : (
          <div className="list">
            {mails.map((m) => {
              const late =
                m.data.status !== "done" &&
                m.data.dueDate &&
                m.data.dueDate < t;
              return (
                <button
                  key={m.id}
                  className="row"
                  onClick={() => edit({ kind: "mail", id: m.id })}
                >
                  <span
                    className={`stripe ${late ? "bad" : m.data.status === "reply" ? "accent" : ""}`}
                  />
                  <span className="row-main">
                    <span className="row-title">
                      {m.data.subject || "Без темы"}
                    </span>
                    <span className="row-sub">
                      {[m.data.from, m.data.summary]
                        .filter(Boolean)
                        .join(" — ")}
                    </span>
                  </span>
                  <span className="row-side">
                    <span
                      className={`chip ${m.data.status === "reply" ? "accent" : m.data.status === "done" ? "good" : ""}`}
                    >
                      {MAIL_STATUS_LABEL[m.data.status]}
                    </span>
                    {m.data.dueDate && m.data.status !== "done" && (
                      <span className={late ? "chip bad" : ""}>
                        до {fmtShort(m.data.dueDate)}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

/* ---------- Calendar ---------- */

const DOW = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];

export function CalendarView() {
  const { list, items, edit } = useStore();
  const t = today();
  const [month, setMonth] = useState(monthOf(t));
  const [picked, setPicked] = useState(t);
  const events = list("event");
  const dates = list("date");

  const shift = (n: number) => {
    const d = parseDay(`${month}-01`);
    d.setMonth(d.getMonth() + n);
    setMonth(monthOf(ymd(d)));
  };

  const cells = useMemo(() => {
    const first = parseDay(`${month}-01`);
    const lead = (first.getDay() + 6) % 7;
    const start = addDays(`${month}-01`, -lead);
    const last = new Date(
      first.getFullYear(),
      first.getMonth() + 1,
      0,
    ).getDate();
    const count = Math.ceil((lead + last) / 7) * 7;
    return Array.from({ length: count }, (_, i) => addDays(start, i));
  }, [month]);

  const onDay = (day: string) => ({
    events: events
      .filter((e) => e.data.start.slice(0, 10) === day)
      .sort((a, b) => a.data.start.localeCompare(b.data.start)),
    dates: dates.filter((d) =>
      d.data.yearly
        ? d.data.date.slice(5) === day.slice(5) && d.data.date <= day
        : d.data.date === day,
    ),
  });
  const sel = onDay(picked);

  const upcoming = dates
    .map((d) => ({ d, next: nextOccurrence(d.data.date, d.data.yearly, t) }))
    .filter((x) => x.next >= t)
    .sort((a, b) => a.next.localeCompare(b.next))
    .slice(0, 8);

  return (
    <>
      <Head title="Календарь">
        <button
          className="btn small"
          onClick={() => edit({ kind: "date", preset: { date: picked } })}
        >
          <Plus size={16} /> Дата
        </button>
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "event", preset: { start: picked } })}
        >
          <Plus size={16} /> Встреча
        </button>
      </Head>

      <div className="cal-head">
        <button
          className="icon-btn"
          aria-label="Предыдущий месяц"
          onClick={() => shift(-1)}
        >
          <ChevronLeft size={22} />
        </button>
        <span className="cal-month">{fmtMonth(month)}</span>
        <button
          className="icon-btn"
          aria-label="Следующий месяц"
          onClick={() => shift(1)}
        >
          <ChevronRight size={22} />
        </button>
      </div>
      <div className="cal">
        {DOW.map((d) => (
          <div className="cal-dow" key={d}>
            {d}
          </div>
        ))}
        {cells.map((day) => {
          const info = onDay(day);
          return (
            <button
              key={day}
              className={`cal-day ${monthOf(day) !== month ? "out" : ""} ${day === t ? "today" : ""}`}
              aria-pressed={day === picked}
              aria-label={fmtDay(day)}
              onClick={() => setPicked(day)}
            >
              {Number(day.slice(8))}
              <span className="dots">
                {info.events.length > 0 && <i className="dot" />}
                {info.dates.length > 0 && <i className="dot date" />}
              </span>
            </button>
          );
        })}
      </div>

      <section className="section">
        <h2 className="section-title">
          {relDay(picked) === fmtDay(picked)
            ? fmtDay(picked)
            : `${relDay(picked)}, ${fmtDay(picked)}`}
        </h2>
        {sel.events.length + sel.dates.length === 0 ? (
          <Empty title="В этот день свободно" />
        ) : (
          <div className="list">
            {sel.dates.map((d) => (
              <button
                key={d.id}
                className="row"
                onClick={() => edit({ kind: "date", id: d.id })}
              >
                <span className="stripe warn" />
                <span className="row-time none">—</span>
                <span className="row-main">
                  <span className="row-title">{d.data.title}</span>
                  <span className="row-sub">
                    {DATE_TYPE_LABEL[d.data.type]}
                  </span>
                </span>
              </button>
            ))}
            {sel.events.map((e) => (
              <button
                key={e.id}
                className="row"
                onClick={() => edit({ kind: "event", id: e.id })}
              >
                <span className="stripe accent" />
                <span
                  className={`row-time ${fmtTime(e.data.start) ? "" : "none"}`}
                >
                  {fmtTime(e.data.start) || "—"}
                </span>
                <span className="row-main">
                  <span className="row-title">{e.data.title}</span>
                  <span className="row-sub">
                    {[e.data.location, peopleOn(e.data, items)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {e.data.end && (
                  <span className="row-side">до {fmtTime(e.data.end)}</span>
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      {upcoming.length > 0 && (
        <section className="section">
          <h2 className="section-title">Ближайшие важные даты</h2>
          <div className="list">
            {upcoming.map(({ d, next }) => (
              <button
                key={d.id}
                className="row"
                onClick={() => edit({ kind: "date", id: d.id })}
              >
                <span className="stripe warn" />
                <span className="row-main">
                  <span className="row-title">{d.data.title}</span>
                  <span className="row-sub">{fmtDay(next)}</span>
                </span>
                <span
                  className={`chip ${diffDays(next, t) <= 7 ? "warn" : ""}`}
                >
                  {inDays(next)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/* ---------- Protocols ---------- */

export function ProtocolsView() {
  const { list, edit, save } = useStore();
  const [filter, setFilter] = useState<"all" | "meeting" | "decision">("all");
  const t = today();
  const all = list("protocol");
  const shown = all
    .filter((p) => filter === "all" || p.data.type === filter)
    .sort((a, b) => b.data.date.localeCompare(a.data.date));
  const open = all
    .flatMap((p) =>
      p.data.actions.filter((a) => !a.done).map((a) => ({ p, a })),
    )
    .sort((x, y) => (x.a.due || "9999").localeCompare(y.a.due || "9999"));

  const finish = (p: Item<"protocol">, actionId: string) =>
    save([
      {
        op: "put",
        id: p.id,
        kind: "protocol",
        data: {
          ...p.data,
          actions: p.data.actions.map((a) =>
            a.id === actionId ? { ...a, done: true } : a,
          ),
        },
      },
    ]);

  return (
    <>
      <Head title="Протоколы" sub="Встречи, решения, поручения">
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "protocol" })}
        >
          <Plus size={16} /> Запись
        </button>
      </Head>

      {open.length > 0 && (
        <section>
          <h2 className="section-title">
            <span>Открытые поручения</span>
            <span>{open.length}</span>
          </h2>
          <div className="list">
            {open.map(({ p, a }) => (
              <div className="row" key={a.id}>
                <input
                  type="checkbox"
                  className="tick"
                  aria-label={`Выполнено: ${a.text}`}
                  checked={false}
                  onChange={() => finish(p, a.id)}
                />
                <button
                  className="row-main"
                  onClick={() => edit({ kind: "protocol", id: p.id })}
                >
                  <span
                    className="row-title"
                    style={{ display: "block", textAlign: "left" }}
                  >
                    {a.text}
                  </span>
                  <span className="row-sub" style={{ textAlign: "left" }}>
                    {[a.owner, p.data.title].filter(Boolean).join(" · ")}
                  </span>
                </button>
                {a.due && (
                  <span className={`chip ${a.due < t ? "bad" : ""}`}>
                    {fmtShort(a.due)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <Seg
          options={[
            ["all", "Все"],
            ["meeting", "Встречи"],
            ["decision", "Чужие решения"],
          ]}
          value={filter}
          onChange={setFilter}
        />
        <div style={{ marginTop: 12 }}>
          {shown.length === 0 ? (
            <Empty title="Записей пока нет">
              Добавьте протокол встречи или решение, за которым нужно следить.
            </Empty>
          ) : (
            <div className="list">
              {shown.map((p) => {
                const left = p.data.actions.filter((a) => !a.done).length;
                return (
                  <button
                    key={p.id}
                    className="row"
                    onClick={() => edit({ kind: "protocol", id: p.id })}
                  >
                    <span
                      className={`stripe ${p.data.type === "decision" ? "warn" : "accent"}`}
                    />
                    <span className="row-main">
                      <span className="row-title">{p.data.title}</span>
                      <span className="row-sub">
                        {[
                          p.data.type === "decision" ? "Решение" : "Встреча",
                          p.data.author,
                          p.data.decisions.length
                            ? `решений: ${p.data.decisions.length}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="row-side">
                      {fmtShort(p.data.date)}
                      {left > 0 && (
                        <span className="chip accent">ещё {left}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

/* ---------- Budget ---------- */

export function BudgetView() {
  const { list, edit, settings } = useStore();
  const [month, setMonth] = useState(monthOf(today()));
  const cur = settings.currency;
  const txns = list("txn")
    .filter((x) => monthOf(x.data.date) === month)
    .sort(
      (a, b) =>
        b.data.date.localeCompare(a.data.date) ||
        b.createdAt.localeCompare(a.createdAt),
    );
  const spent = txns
    .filter((x) => x.data.type === "expense")
    .reduce((s, x) => s + x.data.amount, 0);
  const earned = txns
    .filter((x) => x.data.type === "income")
    .reduce((s, x) => s + x.data.amount, 0);
  const limit = settings.monthlyLimit;

  const cats = new Map<string, number>();
  for (const x of txns) {
    if (x.data.type !== "expense") continue;
    const c = x.data.category || "Без категории";
    cats.set(c, (cats.get(c) ?? 0) + x.data.amount);
  }
  const catRows = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  const top = catRows[0]?.[1] ?? 0;
  const days = [...new Set(txns.map((x) => x.data.date))];

  const shift = (n: number) => {
    const d = parseDay(`${month}-01`);
    d.setMonth(d.getMonth() + n);
    setMonth(monthOf(ymd(d)));
  };

  return (
    <>
      <Head title="Бюджет" sub="Семейные доходы и расходы">
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "txn" })}
        >
          <Plus size={16} /> Операция
        </button>
      </Head>
      <div className="cal-head">
        <button
          className="icon-btn"
          aria-label="Предыдущий месяц"
          onClick={() => shift(-1)}
        >
          <ChevronLeft size={22} />
        </button>
        <span className="cal-month">{fmtMonth(month)}</span>
        <button
          className="icon-btn"
          aria-label="Следующий месяц"
          onClick={() => shift(1)}
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <div className="totals">
        <div className="label">Потрачено</div>
        <div className="total-main">{fmtMoney(spent, cur)}</div>
        {limit > 0 && (
          <>
            <div className={`meter ${spent > limit ? "over" : ""}`}>
              <i
                style={{ width: `${Math.min(100, (spent / limit) * 100)}%` }}
              />
            </div>
            <p className="hint" style={{ marginTop: 6 }}>
              {spent > limit
                ? `Лимит превышен на ${fmtMoney(spent - limit, cur)}`
                : `Осталось ${fmtMoney(limit - spent, cur)} из ${fmtMoney(limit, cur)}`}
            </p>
          </>
        )}
        <div className="total-row">
          <span>
            Получено<b>{fmtMoney(earned, cur)}</b>
          </span>
          <span>
            Остаток
            <b style={{ color: earned - spent < 0 ? "var(--bad)" : undefined }}>
              {fmtMoney(earned - spent, cur)}
            </b>
          </span>
        </div>
      </div>

      {catRows.length > 0 && (
        <section className="section">
          <h2 className="section-title">Куда ушло</h2>
          <div className="list">
            {catRows.map(([name, sum]) => (
              <div className="cat" key={name}>
                <div className="cat-line">
                  <span>{name}</span>
                  <span>{fmtMoney(sum, cur)}</span>
                </div>
                <div className="meter">
                  <i style={{ width: `${top ? (sum / top) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {days.length === 0 ? (
        <section className="section">
          <Empty title="За этот месяц операций нет">
            Добавьте расход кнопкой сверху или продиктуйте: «потратил пять тысяч
            на продукты».
          </Empty>
        </section>
      ) : (
        days.map((day) => (
          <section className="section" key={day}>
            <h2 className="section-title">{relDay(day)}</h2>
            <div className="list">
              {txns
                .filter((x) => x.data.date === day)
                .map((x) => (
                  <button
                    key={x.id}
                    className="row"
                    onClick={() => edit({ kind: "txn", id: x.id })}
                  >
                    <span className="row-main">
                      <span className="row-title">
                        {x.data.category || "Без категории"}
                      </span>
                      <span className="row-sub">
                        {[x.data.who, x.data.note].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className={`amount ${x.data.type}`}>
                      {x.data.type === "income" ? "+" : "−"}
                      {fmtMoney(x.data.amount, cur)}
                    </span>
                  </button>
                ))}
            </div>
          </section>
        ))
      )}
    </>
  );
}

/* ---------- Contacts ---------- */

export function ContactsView() {
  const { list, items, edit, go, save, toast } = useStore();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"name" | "quiet">("name");
  const unsaved = list("contact").filter((c) => !c.data.savedAt);
  /** Mark cards as saved to the phone, so their button leaves the list. */
  const markSaved = async (cs: Item<"contact">[]) => {
    const t = today();
    for (let i = 0; i < cs.length; i += 200) {
      const ops = cs
        .slice(i, i + 200)
        .map((c) => ({
          op: "put" as const,
          id: c.id,
          kind: "contact" as const,
          data: { ...c.data, savedAt: t },
        }));
      if (!(await save(ops))) return false;
    }
    return true;
  };
  const saveOne = async (c: Item<"contact">) => {
    downloadVCard(`id=${encodeURIComponent(c.id)}`);
    await markSaved([c]);
  };
  const saveAll = async () => {
    downloadVCard("unsaved=1");
    if (await markSaved(unsaved))
      toast(
        `Файл с контактами: ${unsaved.length}. Откройте его, чтобы добавить в телефон.`,
      );
  };
  const t = today();
  const lastSeen = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of items)
      if (c.kind === "contact")
        m.set(c.id, rhythm(momentsWith(c as Item<"contact">, items), t).last);
    return m;
  }, [items, t]);
  const needle = q.trim().toLowerCase();
  const people = list("contact")
    .filter((c) =>
      needle
        ? [
            c.data.name,
            c.data.company,
            c.data.position,
            c.data.tags,
            c.data.phone,
            c.data.email,
            c.data.notes,
          ]
            .join(" ")
            .toLowerCase()
            .includes(needle)
        : true,
    )
    .sort((a, b) =>
      sort === "quiet"
        ? (lastSeen.get(a.id) || "0").localeCompare(lastSeen.get(b.id) || "0")
        : a.data.name.localeCompare(b.data.name, "ru"),
    );
  return (
    <>
      <Head title="Люди" sub="Контакты и визитки">
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "contact" })}
        >
          <Plus size={16} /> Контакт
        </button>
      </Head>
      <Switch
        options={[
          ["contacts", "Контакты"],
          ["feed", "Лента общения"],
        ]}
        value="contacts"
        onGo={go}
      />
      <div className="search">
        <Search size={18} />
        <input
          className="input"
          type="search"
          aria-label="Поиск по контактам"
          placeholder="Имя, компания, метка"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {unsaved.length > 1 && !needle && (
        <button
          className="btn"
          style={{ width: "100%", marginBottom: 12 }}
          onClick={saveAll}
        >
          <Download size={18} /> Сохранить в телефон всех новых:{" "}
          {unsaved.length}
        </button>
      )}
      {list("contact").length > 1 && (
        <div style={{ marginBottom: 12 }}>
          <Seg
            options={[
              ["name", "По имени"],
              ["quiet", "Давно не общались"],
            ]}
            value={sort}
            onChange={setSort}
          />
        </div>
      )}
      {people.length === 0 ? (
        <Empty title={needle ? "Никого не нашлось" : "Контактов пока нет"}>
          {!needle &&
            "Добавьте контакт и сфотографируйте визитку: поля заполнятся сами."}
        </Empty>
      ) : (
        <div className="list">
          {people.map((c) => {
            const phone = c.data.phone.split(",")[0].trim();
            return (
              <div className="row" key={c.id}>
                <button
                  className="row-main"
                  style={{ textAlign: "left" }}
                  onClick={() => go("contact", c.id)}
                >
                  <span className="row-title" style={{ display: "block" }}>
                    {c.data.name}
                  </span>
                  <span className="row-sub">
                    {[
                      [c.data.company, c.data.position]
                        .filter(Boolean)
                        .join(" · ") || c.data.tags,
                      lastSeen.get(c.id)
                        ? `общались ${inDays(lastSeen.get(c.id)!)}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
                {c.data.followUp && (
                  <span
                    className={`chip ${c.data.followUp <= t ? "bad" : "warn"}`}
                  >
                    {fmtShort(c.data.followUp)}
                  </span>
                )}
                {!c.data.savedAt && (
                  <button
                    className="icon-btn"
                    onClick={() => saveOne(c)}
                    aria-label={`Сохранить в телефон: ${c.data.name}`}
                  >
                    <Download size={18} />
                  </button>
                )}
                {phone && (
                  <a
                    className="icon-btn"
                    href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                    aria-label={`Позвонить: ${phone}`}
                  >
                    <Phone size={18} />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

/* ---------- Notes ---------- */

export function NotesView() {
  const { list, edit, capture } = useStore();
  const notes = list("note").sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  return (
    <>
      <Head title="Заметки" sub="Всё, что вы надиктовали">
        <button className="btn primary small" onClick={() => capture()}>
          <Mic size={16} /> Новая
        </button>
      </Head>
      {notes.length === 0 ? (
        <Empty title="Заметок пока нет">
          Нажмите на микрофон и расскажите, что нужно записать.
        </Empty>
      ) : (
        <div className="list">
          {notes.map((x) => (
            <button
              key={x.id}
              className="row"
              onClick={() => edit({ kind: "note", id: x.id })}
            >
              <span className="row-main">
                <span className="row-title">
                  {x.data.summary || x.data.text.slice(0, 80)}
                </span>
                <span className="row-sub">{x.data.text}</span>
              </span>
              <span className="row-side">
                {fmtShort(ymd(new Date(x.createdAt)))}
                {x.data.applied.length > 0 && (
                  <span className="chip accent">
                    записей: {x.data.applied.length}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------- More ---------- */

type Theme = "auto" | "light" | "dark";
const THEMES = [
  ["auto", "Как в телефоне"],
  ["light", "Светлая"],
  ["dark", "Тёмная"],
] as const;
const readTheme = (): Theme => {
  const t =
    typeof document === "undefined"
      ? ""
      : document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "auto";
};

export function MoreView() {
  const { go, list, items, settings, setup, save, toast, logout, me } =
    useStore();
  const [form, setForm] = useState(() => ({
    currency: settings.currency,
    expense: settings.expenseCategories.join(", "),
    income: settings.incomeCategories.join(", "),
    limit: settings.monthlyLimit ? String(settings.monthlyLimit) : "",
  }));
  const [theme, setTheme] = useState<Theme>(readTheme);
  const pickTheme = (t: Theme) => {
    setTheme(t);
    try {
      if (t === "auto") localStorage.removeItem("theme");
      else localStorage.setItem("theme", t);
    } catch {
      // Private mode: the choice holds until the page is closed.
    }
    if (t === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
  };
  const split = (s: string) => [
    ...new Set(
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];

  const saveSettings = async () => {
    const data: DataOf<"settings"> = {
      currency: form.currency.trim() || "₸",
      expenseCategories: split(form.expense),
      incomeCategories: split(form.income),
      monthlyLimit:
        Number(form.limit.replace(/\s/g, "").replace(",", ".")) || 0,
    };
    if (await save([{ op: "put", id: SETTINGS_ID, kind: "settings", data }]))
      toast("Настройки сохранены");
  };

  const exportAll = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          { exportedAt: new Date().toISOString(), items },
          null,
          2,
        ),
      ],
      {
        type: "application/json",
      },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `personal-os-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const mailOpen = list("mail").filter(
    (m) => m.data.status === "new" || m.data.status === "reply",
  ).length;
  const links: {
    tab: Tab;
    label: string;
    icon: React.ReactNode;
    count: number | "";
  }[] = [
    { tab: "mail", label: "Почта", icon: <Mail size={20} />, count: mailOpen },
    {
      tab: "digest",
      label: "Итоги дня и недели",
      icon: <Sigma size={20} />,
      count: "",
    },
    {
      tab: "protocols",
      label: "Протоколы и решения",
      icon: <FileText size={20} />,
      count: list("protocol").length,
    },
    {
      tab: "budget",
      label: "Семейный бюджет",
      icon: <Wallet size={20} />,
      count: list("txn").length,
    },
    {
      tab: "notes",
      label: "Заметки",
      icon: <Mic size={20} />,
      count: list("note").length,
    },
    {
      tab: "help",
      label: "Что умеет система",
      icon: <HelpCircle size={20} />,
      count: "",
    },
  ];

  return (
    <>
      <Head title="Ещё" />
      <div className="list">
        {links.map((l) => (
          <button key={l.tab} className="row" onClick={() => go(l.tab)}>
            {l.icon}
            <span className="row-main">
              <span className="row-title">{l.label}</span>
            </span>
            <span className="row-side">{l.count}</span>
            <ChevronRight size={18} color="var(--muted)" />
          </button>
        ))}
      </div>

      <section className="section">
        <h2 className="section-title">Оформление</h2>
        <Seg options={THEMES} value={theme} onChange={pickTheme} />
      </section>

      <section className="section">
        <h2 className="section-title">Бюджет</h2>
        <div className="list" style={{ padding: 14 }}>
          <div className="form">
            <div className="pair">
              <Input
                label="Валюта"
                value={form.currency}
                onChange={(currency) => setForm({ ...form, currency })}
              />
              <Input
                label="Лимит расходов в месяц"
                inputMode="decimal"
                value={form.limit}
                placeholder="Без лимита"
                onChange={(limit) => setForm({ ...form, limit })}
              />
            </div>
            <Input
              label="Категории расходов, через запятую"
              rows={3}
              value={form.expense}
              onChange={(expense) => setForm({ ...form, expense })}
            />
            <Input
              label="Категории доходов, через запятую"
              rows={2}
              value={form.income}
              onChange={(income) => setForm({ ...form, income })}
            />
            <button className="btn primary" onClick={saveSettings}>
              Сохранить настройки
            </button>
          </div>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Подключения</h2>
        <ul className="steps">
          <li>
            <span className={`state ${setup.stt ? "ok" : ""}`}>
              {setup.stt ? "✓" : "·"}
            </span>
            <span>
              <b>Распознавание речи</b>
              <br />
              <span className="hint">
                {setup.stt
                  ? "Работает. Диктуйте заметки микрофоном."
                  : "Не подключено. Добавьте в Vercel ключ ELEVENLABS_API_KEY или GROQ_API_KEY."}
              </span>
            </span>
          </li>
          <li>
            <span className={`state ${setup.ai ? "ok" : ""}`}>
              {setup.ai ? "✓" : "·"}
            </span>
            <span>
              <b>ИИ-разбор заметок, писем и визиток</b>
              <br />
              <span className="hint">
                {setup.ai
                  ? "Работает."
                  : "Не подключён. Добавьте в Vercel ключ ANTHROPIC_API_KEY."}
              </span>
            </span>
          </li>
        </ul>
      </section>

      <section className="section">
        <div className="actions">
          <button className="btn" onClick={exportAll}>
            <Download size={18} /> Скачать все данные
          </button>
          <button className="btn danger" onClick={logout}>
            <LogOut size={18} /> Выйти{me && ` (${me})`}
          </button>
        </div>
      </section>
    </>
  );
}
