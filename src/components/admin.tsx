"use client";

import { LogOut, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, postJson } from "@/lib/client";
import { Empty, Head, Input, Sheet } from "./ui";

type User = {
  id: string;
  name: string;
  createdAt: string;
  lastLoginAt: string | null;
  lastActivity: string | null;
  total: number;
  week: number;
  tasks: number;
  tasksOpen: number;
  projects: number;
  contacts: number;
  events: number;
  notes: number;
};
type Data = { users: User[]; orphans: number };

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
        new Date(iso),
      )
    : "ещё не было";

const randomPin = () => String(Math.floor(Math.random() * 10_000)).padStart(4, "0");

/** The admin's whole screen: who can sign in, and how much each of them records. */
export function AdminView({ onLogout }: { onLogout: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<User | "new" | null>(null);

  const load = useCallback(
    () =>
      api<Data>("/api/admin/users")
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const sum = (f: (u: User) => number) => (data ? data.users.reduce((n, u) => n + f(u), 0) : 0);

  return (
    <main className="app">
      <Head title="Админ" sub="Пользователи и отчёт">
        <button className="btn" onClick={onLogout}>
          <LogOut size={18} /> Выйти
        </button>
      </Head>
      {error && <div className="notice">{error}</div>}

      <section className="section">
        <h2 className="section-title">
          <span>Пользователи</span>
          <span>{data ? data.users.length : ""}</span>
        </h2>
        {data && data.users.length === 0 ? (
          <Empty title="Пока никого нет">Добавьте первого пользователя и дайте ему PIN-код.</Empty>
        ) : (
          <div className="list">
            {data?.users.map((u) => (
              <button key={u.id} className="row" onClick={() => setEditing(u)}>
                <span className="row-main">
                  <span className="row-title">{u.name}</span>
                  <span className="row-sub">Последний вход: {when(u.lastLoginAt)}</span>
                </span>
                <span className="row-side">{u.total}</span>
              </button>
            ))}
          </div>
        )}
        <button className="btn primary" style={{ marginTop: 12, width: "100%" }} onClick={() => setEditing("new")}>
          <Plus size={18} /> Добавить пользователя
        </button>
        {data && data.orphans > 0 && (
          <p className="hint" style={{ marginTop: 12 }}>
            Записей, сделанных до появления пользователей: {data.orphans}. Сейчас их никто не видит. Откройте
            пользователя и нажмите «Передать ему старые записи».
          </p>
        )}
      </section>

      {data && data.users.length > 0 && (
        <section className="section">
          <h2 className="section-title">Отчёт</h2>
          <div className="stats">
            <div>
              <span>Записей всего</span>
              <b>{sum((u) => u.total)}</b>
            </div>
            <div>
              <span>За 7 дней</span>
              <b>{sum((u) => u.week)}</b>
            </div>
            <div>
              <span>Открытых поручений</span>
              <b>{sum((u) => u.tasksOpen)}</b>
            </div>
          </div>
          <div className="list report">
            <table>
              <thead>
                <tr>
                  <th>Кто</th>
                  <th>Всего</th>
                  <th>7 дней</th>
                  <th>Поручения</th>
                  <th>Проекты</th>
                  <th>Контакты</th>
                  <th>Встречи</th>
                  <th>Заметки</th>
                  <th>Последняя запись</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <th>{u.name}</th>
                    <td>{u.total}</td>
                    <td>{u.week}</td>
                    <td>
                      {u.tasks}
                      {u.tasksOpen > 0 && <small> · {u.tasksOpen} откр.</small>}
                    </td>
                    <td>{u.projects}</td>
                    <td>{u.contacts}</td>
                    <td>{u.events}</td>
                    <td>{u.notes}</td>
                    <td>{when(u.lastActivity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ marginTop: 10 }}>
            Отчёт показывает только количество записей. Содержимое видит только сам пользователь.
          </p>
        </section>
      )}

      {editing && (
        <UserSheet
          user={editing === "new" ? null : editing}
          orphans={data?.orphans ?? 0}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
    </main>
  );
}

function UserSheet({
  user,
  orphans,
  onClose,
  onDone,
}: {
  user: User | null;
  orphans: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(user?.name ?? "");
  const [pin, setPin] = useState(() => (user ? "" : randomPin()));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      await postJson("/api/admin/users", body);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const pinOk = /^\d{4}$/.test(pin) || (user !== null && pin === "");

  return (
    <Sheet
      title={user ? "Пользователь" : "Новый пользователь"}
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          disabled={busy || !name.trim() || !pinOk}
          onClick={() => send(user ? { op: "update", id: user.id, name, pin } : { op: "create", name, pin })}
        >
          {user ? "Сохранить" : "Добавить"}
        </button>
      }
    >
      <div className="form">
        <Input label="Имя" value={name} onChange={setName} autoFocus={!user} />
        <Input
          label={user ? "Новый PIN-код (пусто — оставить прежний)" : "PIN-код, 4 цифры"}
          value={pin}
          onChange={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
        />
        <button className="btn" onClick={() => setPin(randomPin())}>
          Случайный PIN-код
        </button>
        <p className="hint">
          {user
            ? "Прежний PIN-код посмотреть нельзя, можно только задать новый."
            : "Запишите PIN-код и передайте пользователю: позже посмотреть его будет нельзя, только заменить."}
        </p>
        {error && <div className="notice">{error}</div>}
        {user && orphans > 0 && (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              confirm(`Передать пользователю «${user.name}» старые записи (${orphans})? Вернуть их обратно нельзя.`) &&
              send({ op: "adopt", id: user.id })
            }
          >
            Передать ему старые записи ({orphans})
          </button>
        )}
        {user && (
          <button
            className="btn danger"
            disabled={busy}
            onClick={() =>
              confirm(`Удалить пользователя «${user.name}» и все его записи (${user.total})? Восстановить нельзя.`) &&
              send({ op: "delete", id: user.id })
            }
          >
            Удалить пользователя и его записи
          </button>
        )}
      </div>
    </Sheet>
  );
}
