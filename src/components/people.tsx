"use client";

import {
  ChevronLeft,
  ChevronRight,
  Download,
  Link2,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  downloadVCard,
  fmtDay,
  fmtShort,
  inDays,
  today,
  useStore,
  type Tab,
} from "@/lib/client";
import { momentsWith, rhythm, tasksWith } from "@/lib/derive";
import { PROJECT_STATUS_LABEL, TASK_SIDE_LABEL, type Item } from "@/lib/types";
import { Empty, Head, Seg, Sheet, Switch } from "./ui";

const WORK = [
  ["tasks", "Поручения"],
  ["projects", "Проекты"],
] as const;

const byDue = (a: Item<"task">, b: Item<"task">) =>
  (a.data.due || "9999").localeCompare(b.data.due || "9999");

function Back({ to, label }: { to: Tab; label: string }) {
  const { go } = useStore();
  return (
    <button className="back" onClick={() => go(to)}>
      <ChevronLeft size={18} /> {label}
    </button>
  );
}

/** One task: tick it off in place, or open it. */
export function TaskRow({
  task,
  hide,
}: {
  task: Item<"task">;
  hide?: "person" | "project";
}) {
  const { edit, save, list } = useStore();
  const t = today();
  const d = task.data;
  const project = d.projectId
    ? list("project").find((p) => p.id === d.projectId)?.data.title
    : "";
  const toggle = () =>
    save([
      {
        op: "put",
        id: task.id,
        kind: "task",
        data: { ...d, done: !d.done, doneAt: d.done ? "" : t },
      },
    ]);
  return (
    <div className="row">
      <input
        type="checkbox"
        className="tick"
        aria-label={`${d.done ? "Вернуть в работу" : "Выполнено"}: ${d.text}`}
        checked={d.done}
        onChange={toggle}
      />
      <button
        className="row-main"
        style={{ textAlign: "left" }}
        onClick={() => edit({ kind: "task", id: task.id })}
      >
        <span
          className={`row-title ${d.done ? "done" : ""}`}
          style={{ display: "block" }}
        >
          {d.text}
        </span>
        <span className="row-sub">
          {[
            hide === "person"
              ? ""
              : d.person
                ? `${d.side === "me" ? "ждёт" : "от:"} ${d.person}`
                : d.side === "them"
                  ? TASK_SIDE_LABEL.them
                  : "",
            hide === "project" ? "" : project,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </button>
      {d.done
        ? d.doneAt && <span className="chip good">{fmtShort(d.doneAt)}</span>
        : d.due && (
            <span className={`chip ${d.due < t ? "bad" : ""}`}>
              {fmtShort(d.due)}
            </span>
          )}
    </div>
  );
}

/* ---------- Tasks ---------- */

export function TasksView() {
  const { list, edit, go } = useStore();
  const [filter, setFilter] = useState<"me" | "them" | "done">("me");
  const all = list("task");
  const open = all.filter((x) => !x.data.done);
  const mine = open.filter((x) => x.data.side === "me");
  const theirs = open.filter((x) => x.data.side === "them");
  const shown =
    filter === "done"
      ? all
          .filter((x) => x.data.done)
          .sort((a, b) => b.data.doneAt.localeCompare(a.data.doneAt))
          .slice(0, 100)
      : (filter === "me" ? mine : theirs).sort(byDue);
  const inProtocols = list("protocol").reduce(
    (s, p) => s + p.data.actions.filter((a) => !a.done).length,
    0,
  );

  return (
    <>
      <Head title="Поручения" sub="Что ждут от вас и чего ждёте вы">
        <button
          className="btn primary small"
          onClick={() =>
            edit({
              kind: "task",
              preset: { side: filter === "them" ? "them" : "me" },
            })
          }
        >
          <Plus size={16} /> Поручение
        </button>
      </Head>
      <Switch options={WORK} value="tasks" onGo={go} />
      <Seg
        options={[
          ["me", `Ждут от меня${mine.length ? ` · ${mine.length}` : ""}`],
          ["them", `Я жду${theirs.length ? ` · ${theirs.length}` : ""}`],
          ["done", "Выполнено"],
        ]}
        value={filter}
        onChange={setFilter}
      />
      <div className="section" style={{ marginTop: 12 }}>
        {shown.length === 0 ? (
          <Empty
            title={filter === "done" ? "Пока ничего не закрыто" : "Здесь пусто"}
          >
            {filter === "me" &&
              "Продиктуйте: «Ермек просил прислать финмодель до пятницы»."}
            {filter === "them" &&
              "Продиктуйте: «Жду от Асель договор до среды»."}
          </Empty>
        ) : (
          <div className="list">
            {shown.map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        )}
      </div>
      {inProtocols > 0 && (
        <div className="section">
          <div className="list">
            <button className="row" onClick={() => go("protocols")}>
              <span className="row-main">
                <span className="row-title">Поручения из протоколов</span>
                <span className="row-sub">
                  То, что на встречах раздали другим участникам
                </span>
              </span>
              <span className="row-side">{inProtocols}</span>
              <ChevronRight size={18} color="var(--muted)" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Projects ---------- */

export function ProjectsView() {
  const { list, edit, go } = useStore();
  const t = today();
  const tasks = list("task");
  const order = { active: 0, paused: 1, done: 2 };
  const projects = list("project").sort(
    (a, b) =>
      order[a.data.status] - order[b.data.status] ||
      a.data.title.localeCompare(b.data.title, "ru"),
  );
  return (
    <>
      <Head title="Проекты" sub="Дела, в которых много задач">
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "project" })}
        >
          <Plus size={16} /> Проект
        </button>
      </Head>
      <Switch options={WORK} value="projects" onGo={go} />
      {projects.length === 0 ? (
        <Empty title="Проектов пока нет">
          Добавьте проект кнопкой сверху или продиктуйте: «Заведи проект Запуск
          склада».
        </Empty>
      ) : (
        <div className="list">
          {projects.map((p) => {
            const open = tasks.filter(
              (x) => x.data.projectId === p.id && !x.data.done,
            );
            const late = open.filter(
              (x) => x.data.due && x.data.due < t,
            ).length;
            return (
              <button
                key={p.id}
                className="row"
                onClick={() => go("project", p.id)}
              >
                <span
                  className={`stripe ${p.data.status === "active" ? "accent" : p.data.status === "done" ? "good" : ""}`}
                />
                <span className="row-main">
                  <span className="row-title">{p.data.title}</span>
                  <span className="row-sub">
                    {[
                      PROJECT_STATUS_LABEL[p.data.status],
                      p.data.due ? `срок ${fmtShort(p.data.due)}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="row-side">
                  {open.length > 0 && (
                    <span className="chip accent">задач: {open.length}</span>
                  )}
                  {late > 0 && (
                    <span className="chip bad">просрочено: {late}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

export function ProjectPage() {
  const { list, edit, param } = useStore();
  const project = list("project").find((p) => p.id === param);
  if (!project) {
    return (
      <>
        <Back to="projects" label="Проекты" />
        <Empty title="Проект не найден" />
      </>
    );
  }
  const tasks = list("task").filter((x) => x.data.projectId === project.id);
  const open = tasks.filter((x) => !x.data.done).sort(byDue);
  const done = tasks
    .filter((x) => x.data.done)
    .sort((a, b) => b.data.doneAt.localeCompare(a.data.doneAt));
  const d = project.data;
  return (
    <>
      <Back to="projects" label="Проекты" />
      <Head
        title={d.title}
        sub={[
          PROJECT_STATUS_LABEL[d.status],
          d.due ? `срок ${fmtDay(d.due)}` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <button
          className="btn small"
          aria-label="Изменить проект"
          onClick={() => edit({ kind: "project", id: project.id })}
        >
          <Pencil size={16} />
        </button>
        <button
          className="btn primary small"
          onClick={() =>
            edit({ kind: "task", preset: { projectId: project.id } })
          }
        >
          <Plus size={16} /> Задача
        </button>
      </Head>
      {d.goal && <p className="lead">{d.goal}</p>}
      {tasks.length > 0 && (
        <div
          className="meter"
          role="img"
          aria-label={`Выполнено ${done.length} из ${tasks.length}`}
        >
          <i style={{ width: `${(done.length / tasks.length) * 100}%` }} />
        </div>
      )}
      <section className="section">
        <h2 className="section-title">
          <span>В работе</span>
          <span>{open.length}</span>
        </h2>
        {open.length === 0 ? (
          <Empty title="Открытых задач нет">
            Добавьте задачу или продиктуйте её, назвав проект.
          </Empty>
        ) : (
          <div className="list">
            {open.map((x) => (
              <TaskRow key={x.id} task={x} hide="project" />
            ))}
          </div>
        )}
      </section>
      {done.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            <span>Выполнено</span>
            <span>{done.length}</span>
          </h2>
          <div className="list">
            {done.slice(0, 30).map((x) => (
              <TaskRow key={x.id} task={x} hide="project" />
            ))}
          </div>
        </section>
      )}
      {d.notes && (
        <section className="section">
          <h2 className="section-title">Заметки</h2>
          <p className="lead">{d.notes}</p>
        </section>
      )}
    </>
  );
}

/* ---------- Everyone: one feed of meetings, calls, mail ---------- */

export function FeedView() {
  const { items, edit, go } = useStore();
  const t = today();
  const [filter, setFilter] = useState<
    "all" | "touch" | "event" | "mail" | "protocol"
  >("all");
  const all = useMemo(() => momentsWith(null, items), [items]);
  const shown = all
    .filter((m) => m.day <= t && (filter === "all" || m.kind === filter))
    .slice(0, 200);
  return (
    <>
      <Head title="Люди" sub="Встречи, звонки и переписка">
        <button
          className="btn primary small"
          onClick={() => edit({ kind: "touch" })}
        >
          <Plus size={16} /> Общение
        </button>
      </Head>
      <Switch
        options={[
          ["contacts", "Контакты"],
          ["feed", "Лента общения"],
        ]}
        value="feed"
        onGo={go}
      />
      <Seg
        options={[
          ["all", "Всё"],
          ["touch", "Общение"],
          ["event", "Встречи"],
          ["mail", "Письма"],
          ["protocol", "Протоколы"],
        ]}
        value={filter}
        onChange={setFilter}
      />
      <div className="section" style={{ marginTop: 12 }}>
        {shown.length === 0 ? (
          <Empty title="Здесь пока пусто">
            Продиктуйте: «Созвонился с Ермеком, обсудили поставки» — запись
            появится здесь и в карточке контакта.
          </Empty>
        ) : (
          <div className="list">
            {shown.map((m) => (
              <button
                key={m.key}
                className="row"
                onClick={() => edit({ kind: m.kind, id: m.id })}
              >
                <span className="row-time date">{fmtShort(m.day)}</span>
                <span className="row-main">
                  <span className="row-title">{m.title}</span>
                  <span className="row-sub">
                    {[m.label, m.who].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/* ---------- One contact: what is owed both ways, and the history ---------- */

export function ContactPage() {
  const { list, items, edit, save, toast, param } = useStore();
  const [attach, setAttach] = useState(false);
  const contact = list("contact").find((c) => c.id === param);
  const t = today();
  const moments = useMemo(
    () => (contact ? momentsWith(contact, items) : []),
    [contact, items],
  );
  const tasks = useMemo(
    () => (contact ? tasksWith(contact, items) : []),
    [contact, items],
  );
  if (!contact) {
    return (
      <>
        <Back to="contacts" label="Контакты" />
        <Empty title="Контакт не найден" />
      </>
    );
  }
  const d = contact.data;
  const r = rhythm(moments, t);
  const mine = tasks
    .filter((x) => !x.data.done && x.data.side === "me")
    .sort(byDue);
  const theirs = tasks
    .filter((x) => !x.data.done && x.data.side === "them")
    .sort(byDue);
  const closed = tasks.filter((x) => x.data.done).length;
  const phone = d.phone.split(",")[0].trim();
  const who = { person: d.name, contactId: contact.id };
  const coming = moments.filter((m) => m.day > t).reverse();
  const tied = new Set(moments.map((m) => m.id));
  const loose = list("event")
    .filter((e) => e.data.start && !tied.has(e.id))
    .sort((a, b) => b.data.start.localeCompare(a.data.start))
    .slice(0, 30);

  return (
    <>
      <Back to="contacts" label="Контакты" />
      <Head
        title={d.name}
        sub={[d.company, d.position].filter(Boolean).join(" · ") || d.tags}
      >
        {phone && (
          <a
            className="btn small"
            href={`tel:${phone.replace(/[^\d+]/g, "")}`}
            aria-label={`Позвонить: ${phone}`}
          >
            <Phone size={16} />
          </a>
        )}
        <button
          className="btn small"
          onClick={() => edit({ kind: "contact", id: contact.id })}
        >
          <Pencil size={16} /> Карточка
        </button>
      </Head>

      <div className="stats">
        <div>
          <span>Последний контакт</span>
          <b>{r.last ? inDays(r.last) : "не было"}</b>
        </div>
        <div>
          <span>За 30 дней</span>
          <b>{r.in30}</b>
        </div>
        <div>
          <span>За 90 дней</span>
          <b>{r.in90}</b>
        </div>
      </div>
      {d.followUp && (
        <p className="lead">
          Связаться снова:{" "}
          <span className={`chip ${d.followUp <= t ? "bad" : "warn"}`}>
            {fmtDay(d.followUp)}
          </span>
        </p>
      )}

      <div className="actions" style={{ marginTop: 12 }}>
        <button
          className="btn small"
          onClick={() => edit({ kind: "touch", preset: who })}
        >
          <MessageCircle size={16} /> Общение
        </button>
        <button
          className="btn small"
          onClick={() => edit({ kind: "task", preset: { ...who, side: "me" } })}
        >
          <Plus size={16} /> Ждёт от меня
        </button>
        <button
          className="btn small"
          onClick={() =>
            edit({ kind: "task", preset: { ...who, side: "them" } })
          }
        >
          <Plus size={16} /> Я жду
        </button>
        <button
          className="btn small"
          onClick={() =>
            edit({
              kind: "event",
              preset: { people: d.name, contactIds: [contact.id], start: t },
            })
          }
        >
          <Plus size={16} /> Встреча
        </button>
        {loose.length > 0 && (
          <button className="btn small" onClick={() => setAttach(true)}>
            <Link2 size={16} /> Привязать встречу
          </button>
        )}
        <button
          className="btn small"
          onClick={() => {
            downloadVCard(`id=${encodeURIComponent(contact.id)}`);
            if (d.savedAt !== t)
              void save([
                {
                  op: "put",
                  id: contact.id,
                  kind: "contact",
                  data: { ...d, savedAt: t },
                },
              ]);
          }}
        >
          <Download size={16} />{" "}
          {d.savedAt ? "В телефон ещё раз" : "Сохранить в телефон"}
        </button>
      </div>
      {d.savedAt && (
        <p className="hint">
          Сохранён в телефон {fmtShort(d.savedAt)}
        </p>
      )}

      {coming.length > 0 && (
        <section className="section">
          <h2 className="section-title">Впереди</h2>
          <div className="list">
            {coming.map((m) => (
              <button
                key={m.key}
                className="row"
                onClick={() => edit({ kind: m.kind, id: m.id })}
              >
                <span className="stripe accent" />
                <span className="row-time date">{fmtShort(m.day)}</span>
                <span className="row-main">
                  <span className="row-title">{m.title}</span>
                  <span className="row-sub">
                    {[m.label, m.sub].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {attach && (
        <Sheet title="Привязать встречу" onClose={() => setAttach(false)}>
          <p className="hint" style={{ marginBottom: 10 }}>
            Встреча появится в ленте этого человека, а он — в карточке встречи.
          </p>
          <div className="list">
            {loose.map((e) => (
              <button
                key={e.id}
                className="row"
                onClick={async () => {
                  setAttach(false);
                  const data = {
                    ...e.data,
                    contactIds: [...e.data.contactIds, contact.id],
                  };
                  if (
                    await save([{ op: "put", id: e.id, kind: "event", data }])
                  )
                    toast("Встреча привязана");
                }}
              >
                <span className="row-time date">
                  {fmtShort(e.data.start.slice(0, 10))}
                </span>
                <span className="row-main">
                  <span className="row-title">{e.data.title}</span>
                  <span className="row-sub">
                    {[e.data.location, e.data.people]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {mine.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            <span>Ждёт от меня</span>
            <span>{mine.length}</span>
          </h2>
          <div className="list">
            {mine.map((x) => (
              <TaskRow key={x.id} task={x} hide="person" />
            ))}
          </div>
        </section>
      )}
      {theirs.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            <span>Я жду</span>
            <span>{theirs.length}</span>
          </h2>
          <div className="list">
            {theirs.map((x) => (
              <TaskRow key={x.id} task={x} hide="person" />
            ))}
          </div>
        </section>
      )}
      {mine.length + theirs.length === 0 && (
        <p className="hint" style={{ marginTop: 16 }}>
          Открытых поручений нет{closed ? `, закрыто: ${closed}` : ""}.
        </p>
      )}

      <section className="section">
        <h2 className="section-title">
          <span>Лента</span>
          <span>{r.total ? `всего ${r.total}` : ""}</span>
        </h2>
        {moments.every((m) => m.day > t) ? (
          <Empty title="Истории пока нет">
            Сюда попадут встречи, письма, протоколы и звонки с этим человеком.
            Продиктуйте: «Созвонился с {d.name.split(" ")[0]}, обсудили…»
          </Empty>
        ) : (
          <div className="list">
            {moments
              .filter((m) => m.day <= t)
              .map((m) => (
                <button
                  key={m.key}
                  className="row"
                  onClick={() => edit({ kind: m.kind, id: m.id })}
                >
                  <span className="row-time date">{fmtShort(m.day)}</span>
                  <span className="row-main">
                    <span className="row-title">{m.title}</span>
                    <span className="row-sub">
                      {[m.label, m.sub].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
              ))}
          </div>
        )}
      </section>

      {d.notes && (
        <section className="section">
          <h2 className="section-title">Заметки</h2>
          <p className="lead">{d.notes}</p>
        </section>
      )}
    </>
  );
}
