"use client";

import { CalendarDays, Delete, LayoutGrid, ListChecks, Mic, Sun, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  StoreContext,
  TABS,
  api,
  postJson,
  type EditTarget,
  type Setup,
  type Store,
  type Tab,
} from "@/lib/client";
import { unlinkOps } from "@/lib/derive";
import { SETTINGS_ID, parseData, type Item, type Kind, type Op } from "@/lib/types";
import { Capture } from "./Capture";
import { AdminView } from "./admin";
import { DigestView } from "./digest";
import { Editor, blank } from "./forms";
import { HelpView } from "./help";
import { ContactPage, FeedView, ProjectPage, ProjectsView, TasksView } from "./people";
import {
  BudgetView,
  CalendarView,
  ContactsView,
  MailView,
  MoreView,
  NotesView,
  ProtocolsView,
  TodayView,
} from "./views";

type State = { authed: boolean; role: "admin" | "user" | null; name: string; setup: Setup };

/** Records saved by an older version lack newer fields; fill them with defaults. */
const tidy = (items: Item[]) =>
  items.map((i) => {
    try {
      return { ...i, data: parseData(i.kind, i.data) } as Item;
    } catch {
      return i;
    }
  });

const readHash = () => window.location.hash.slice(1);
const parseRoute = (hash: string): { tab: Tab; param: string } => {
  const [head, param = ""] = hash.split("/");
  const tab = (TABS as readonly string[]).includes(head) ? (head as Tab) : "today";
  return { tab, param };
};
const NAV: { tab: Tab; label: string; icon: React.ReactNode; match: Tab[] }[] = [
  { tab: "today", label: "Сегодня", icon: <Sun size={22} />, match: ["today", "digest"] },
  { tab: "tasks", label: "Дела", icon: <ListChecks size={22} />, match: ["tasks", "projects", "project"] },
  { tab: "calendar", label: "Календарь", icon: <CalendarDays size={22} />, match: ["calendar"] },
  { tab: "contacts", label: "Люди", icon: <Users size={22} />, match: ["contacts", "contact", "feed"] },
  { tab: "more", label: "Ещё", icon: <LayoutGrid size={22} />, match: ["more", "mail", "protocols", "budget", "notes", "help"] },
];

const onHashChange = (notify: () => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};

export default function App() {
  const [state, setState] = useState<State | null>(null);
  const [failed, setFailed] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const hash = useSyncExternalStore(onHashChange, readHash, () => "");
  const route = useMemo(() => parseRoute(hash), [hash]);
  const tab = route.tab;
  const param = route.param;
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [capture, setCapture] = useState<{ text: string } | null>(null);
  const [toast, setToast] = useState<{ message: string; bad: boolean } | null>(null);

  const showToast = useCallback((message: string, bad = false) => setToast({ message, bad }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadItems = useCallback(async () => {
    const r = await api<{ items: Item[] }>("/api/items");
    setItems(tidy(r.items));
  }, []);

  const boot = useCallback(
    () =>
      api<State>("/api/state")
        .then(async (s) => {
          const loaded = s.role === "user" && s.setup.db ? (await api<{ items: Item[] }>("/api/items")).items : null;
          setState(s);
          setItems(loaded && tidy(loaded));
        })
        .catch((e: Error) => setFailed(e.message)),
    [],
  );

  useEffect(() => {
    void boot();
    const onSignedOut = () => {
      setItems(null);
      setState((s) => (s ? { ...s, authed: false } : s));
    };
    window.addEventListener("pos:signed-out", onSignedOut);
    return () => window.removeEventListener("pos:signed-out", onSignedOut);
  }, [boot]);

  const go = useCallback((next: Tab, id = "") => {
    window.location.hash = next === "today" ? "" : id ? `${next}/${id}` : next;
    window.scrollTo(0, 0);
  }, []);
  const openCapture = useCallback((text = "") => setCapture({ text }), []);

  /** Show the change at once, then send it; on failure, reload the truth. */
  const save = useCallback(
    async (ops: Op[]) => {
      const stamp = new Date().toISOString();
      setItems((prev) => {
        let next = prev ?? [];
        for (const op of ops) {
          if (op.op === "del") {
            next = next.filter((i) => i.id !== op.id);
          } else {
            const old = next.find((i) => i.id === op.id);
            const item = {
              id: op.id,
              kind: op.kind,
              data: parseData(op.kind, op.data),
              createdAt: old?.createdAt ?? stamp,
              updatedAt: stamp,
            } as Item;
            next = old ? next.map((i) => (i.id === op.id ? item : i)) : [item, ...next];
          }
        }
        return next;
      });
      try {
        await postJson("/api/items", { ops });
        return true;
      } catch (e) {
        showToast((e as Error).message, true);
        await loadItems().catch(() => undefined);
        return false;
      }
    },
    [loadItems, showToast],
  );

  const list = useCallback(
    <K extends Kind>(kind: K) => (items ?? []).filter((i): i is Item<K> => i.kind === kind),
    [items],
  );

  const store = useMemo<Store | null>(() => {
    if (!state || !items) return null;
    return {
      items,
      setup: state.setup,
      me: state.name,
      settings: parseData("settings", items.find((i) => i.id === SETTINGS_ID)?.data),
      list,
      save,
      edit: setEditing,
      param,
      go,
      capture: openCapture,
      toast: showToast,
      logout: async () => {
        await postJson("/api/logout", {}).catch(() => undefined);
        setItems(null);
        setState((s) => (s ? { ...s, authed: false } : s));
      },
    };
  }, [state, items, list, save, param, go, openCapture, showToast]);

  if (failed) {
    return (
      <main className="center">
        <h1 className="h1">Не удалось открыть</h1>
        <p className="sub">{failed}</p>
        <button
          className="btn primary"
          onClick={() => {
            setFailed("");
            void boot();
          }}
        >
          Повторить
        </button>
      </main>
    );
  }
  if (!state) return <Splash />;
  if (!state.setup.db || !state.setup.password) return <SetupScreen setup={state.setup} />;
  if (!state.authed) return <Login onDone={boot} />;
  if (state.role === "admin") {
    return (
      <AdminView
        onLogout={async () => {
          await postJson("/api/logout", {}).catch(() => undefined);
          setState((s) => (s ? { ...s, authed: false, role: null } : s));
        }}
      />
    );
  }
  if (!store) return <Splash />;

  const editItem = editing?.id ? store.items.find((i) => i.id === editing.id) : undefined;
  const editingContact = editItem?.kind === "contact";
  const mailBadge = store.list("mail").filter((m) => m.data.status === "new" || m.data.status === "reply").length;

  return (
    <StoreContext.Provider value={store}>
      <main className="app">
        {tab === "today" && <TodayView />}
        {tab === "mail" && <MailView />}
        {tab === "calendar" && <CalendarView />}
        {tab === "protocols" && <ProtocolsView />}
        {tab === "budget" && <BudgetView />}
        {tab === "contacts" && <ContactsView />}
        {tab === "notes" && <NotesView />}
        {tab === "more" && <MoreView />}
        {tab === "tasks" && <TasksView />}
        {tab === "projects" && <ProjectsView />}
        {tab === "project" && <ProjectPage />}
        {tab === "contact" && <ContactPage />}
        {tab === "feed" && <FeedView />}
        {tab === "digest" && <DigestView />}
        {tab === "help" && <HelpView />}
      </main>

      <nav className="nav" aria-label="Разделы">
        <div className="nav-inner">
          {NAV.map((n) => (
            <button
              key={n.tab}
              className="tab"
              aria-current={n.match.includes(tab) ? "page" : undefined}
              onClick={() => go(n.tab)}
            >
              {n.icon}
              {n.label}
              {n.tab === "more" && mailBadge > 0 && <span className="badge">{mailBadge}</span>}
            </button>
          ))}
        </div>
      </nav>
      <button className="mic" aria-label="Новая заметка голосом" onClick={() => openCapture()}>
        <Mic size={28} />
      </button>

      {editing && (
        <Editor
          key={editing.id ?? "new"}
          kind={editing.kind}
          initial={(editItem ? editItem.data : blank(editing.kind, editing.preset)) as never}
          isNew={!editItem}
          onClose={() => setEditing(null)}
          onLeave={(to, id) => {
            setEditing(null);
            go(to, id);
          }}
          onSave={async (data) => {
            const id = editItem?.id ?? crypto.randomUUID();
            setEditing(null);
            const saved = await save([{ op: "put", id, kind: editing.kind, data }]);
            if (saved && !editItem && editing.kind === "contact") go("contact", id);
          }}
          onDelete={
            editItem
              ? async () => {
                  setEditing(null);
                  const cardId = editItem.kind === "contact" ? (editItem as Item<"contact">).data.cardId : "";
                  if (await save([{ op: "del", id: editItem.id }, ...unlinkOps(editItem, store.items)])) {
                    if (cardId) void api(`/api/files/${cardId}`, { method: "DELETE" }).catch(() => undefined);
                    showToast("Удалено");
                    if (editingContact) go("contacts");
                    if (editItem.kind === "project") go("projects");
                  }
                }
              : undefined
          }
        />
      )}
      {capture && <Capture initialText={capture.text} onClose={() => setCapture(null)} />}
      {toast && (
        <div className={`toast ${toast.bad ? "bad" : ""}`} role="status">
          {toast.message}
        </div>
      )}
    </StoreContext.Provider>
  );
}

function Splash() {
  return (
    <main className="center" style={{ alignItems: "center" }}>
      <div className="spinner" role="status" aria-label="Загрузка" />
    </main>
  );
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"] as const;

/** Users sign in with a four-digit PIN on a keypad; the admin with the password. */
function Login({ onDone }: { onDone: () => void }) {
  const [admin, setAdmin] = useState(false);
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = useCallback(
    async (body: { pin: string } | { password: string }) => {
      setBusy(true);
      setError("");
      try {
        await postJson("/api/login", body);
        onDone();
      } catch (err) {
        setError((err as Error).message);
        setPin("");
        setBusy(false);
      }
    },
    [onDone],
  );

  const press = useCallback(
    (k: string) => {
      if (busy) return;
      setError("");
      if (k === "del") return setPin((p) => p.slice(0, -1));
      const next = (pin + k).slice(0, 4);
      setPin(next);
      if (next.length === 4) void send({ pin: next });
    },
    [busy, pin, send],
  );

  useEffect(() => {
    if (admin) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("del");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [admin, press]);

  if (admin) {
    return (
      <main className="center">
        <div>
          <h1 className="h1">Вход для админа</h1>
          <p className="sub">Админ добавляет пользователей и смотрит отчёт.</p>
        </div>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void send({ password });
          }}
        >
          <div className="field">
            <label className="label" htmlFor="password">
              Пароль
            </label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <div className="notice">{error}</div>}
          <button className="btn primary" disabled={busy || !password}>
            {busy ? "Проверяю…" : "Войти"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAdmin(false);
              setError("");
            }}
          >
            Назад к PIN-коду
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="center pin-screen">
      <div>
        <h1 className="h1">Персональная ОС</h1>
        <p className="sub">Введите свой PIN-код</p>
      </div>
      <div className="pin-dots" aria-label={`Введено цифр: ${pin.length} из 4`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i < pin.length ? "on" : ""} />
        ))}
      </div>
      <div className="notice pin-error" role="alert" style={{ visibility: error ? "visible" : "hidden" }}>
        {error || "·"}
      </div>
      <div className="keypad">
        {KEYS.map((k, i) =>
          k === "" ? (
            <span key={i} />
          ) : (
            <button key={i} className="key" disabled={busy} onClick={() => press(k)} aria-label={k === "del" ? "Стереть" : k}>
              {k === "del" ? <Delete size={26} /> : k}
            </button>
          ),
        )}
      </div>
      <button
        className="btn"
        onClick={() => {
          setAdmin(true);
          setError("");
        }}
      >
        Войти как админ
      </button>
    </main>
  );
}

function SetupScreen({ setup }: { setup: Setup }) {
  const steps: { ok: boolean; title: string; text: React.ReactNode }[] = [
    {
      ok: setup.db,
      title: "База данных",
      text: (
        <>
          В проекте на Vercel откройте Storage, создайте базу Neon (Postgres) и подключите её к проекту. Переменная{" "}
          <code>DATABASE_URL</code> появится сама.
        </>
      ),
    },
    {
      ok: setup.password,
      title: "Пароль для входа",
      text: (
        <>
          В Settings → Environment Variables добавьте <code>APP_PASSWORD</code>: не короче 8 знаков, лучше длинную
          фразу.
        </>
      ),
    },
    {
      ok: setup.ai,
      title: "ИИ-разбор (можно позже)",
      text: (
        <>
          Ключ <code>ANTHROPIC_API_KEY</code> включает разбор заметок, писем и визиток.
        </>
      ),
    },
    {
      ok: setup.stt,
      title: "Распознавание речи (можно позже)",
      text: (
        <>
          Ключ <code>ELEVENLABS_API_KEY</code> или <code>GROQ_API_KEY</code> включает диктовку.
        </>
      ),
    },
  ];
  return (
    <main className="center">
      <div>
        <h1 className="h1">Осталось подключить</h1>
        <p className="sub">
          Приложение развёрнуто, но ему пока негде хранить данные. После каждого шага сделайте Redeploy в Vercel.
        </p>
      </div>
      <ul className="steps">
        {steps.map((s) => (
          <li key={s.title}>
            <span className={`state ${s.ok ? "ok" : ""}`}>{s.ok ? "✓" : "·"}</span>
            <span>
              <b>{s.title}</b>
              <br />
              <span className="hint">{s.ok ? "Готово." : s.text}</span>
            </span>
          </li>
        ))}
      </ul>
      <button className="btn" onClick={() => window.location.reload()}>
        Проверить снова
      </button>
    </main>
  );
}
