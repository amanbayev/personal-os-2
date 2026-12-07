import { z } from "zod";

/* Data model. Every record is one row: { id, kind, data }. Dates are local
   wall-clock strings (YYYY-MM-DD or YYYY-MM-DDTHH:mm), never UTC. */

const str = (max = 4000) => z.string().trim().max(max).default("");
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(""))
  .default("");
const dayTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/)
  .or(z.literal(""))
  .default("");

export const MAIL_STATUS = ["new", "reply", "waiting", "done"] as const;
export const DATE_TYPES = ["birthday", "anniversary", "deadline", "other"] as const;
export const PROTOCOL_TYPES = ["meeting", "decision"] as const;
export const TXN_TYPES = ["expense", "income"] as const;
export const TASK_SIDES = ["me", "them"] as const;
export const PROJECT_STATUS = ["active", "paused", "done"] as const;
export const TOUCH_CHANNELS = ["meeting", "call", "message", "email", "other"] as const;

const ids = z.array(z.string().max(64)).max(50).default([]);

export const schemas = {
  mail: z.object({
    from: str(300),
    subject: str(500),
    body: str(60000),
    summary: str(4000),
    receivedAt: day,
    status: z.enum(MAIL_STATUS).default("new"),
    dueDate: day,
    contactIds: ids,
  }),
  event: z.object({
    title: str(500),
    start: dayTime,
    end: dayTime,
    location: str(500),
    people: str(1000),
    notes: str(20000),
    contactIds: ids,
  }),
  date: z.object({
    title: str(500),
    date: day,
    yearly: z.boolean().default(true),
    type: z.enum(DATE_TYPES).default("other"),
    notes: str(4000),
  }),
  protocol: z.object({
    title: str(500),
    date: day,
    type: z.enum(PROTOCOL_TYPES).default("meeting"),
    author: str(300),
    people: str(1000),
    contactIds: ids,
    summary: str(20000),
    decisions: z.array(z.string().trim().max(2000)).max(200).default([]),
    actions: z
      .array(
        z.object({
          id: z.string().max(64),
          text: str(2000),
          owner: str(300),
          due: day,
          done: z.boolean().default(false),
        }),
      )
      .max(300)
      .default([]),
  }),
  txn: z.object({
    date: day,
    amount: z.number().finite().min(0).max(1e13).default(0),
    type: z.enum(TXN_TYPES).default("expense"),
    category: str(100),
    who: str(100),
    note: str(1000),
  }),
  contact: z.object({
    name: str(300),
    company: str(300),
    position: str(300),
    phone: str(200),
    email: str(300),
    tags: str(500),
    source: str(1000),
    notes: str(20000),
    cardId: str(64),
    followUp: day,
    /** When the card was last downloaded to the phone, YYYY-MM-DD; "" if never. */
    savedAt: str(10),
  }),
  /* Something owed. side "me": the owner must do it (someone asked, or it is
     the owner's own to-do). side "them": the owner waits for that person. */
  task: z.object({
    text: str(2000),
    side: z.enum(TASK_SIDES).default("me"),
    person: str(300),
    contactId: str(64),
    projectId: str(64),
    due: day,
    done: z.boolean().default(false),
    doneAt: day,
    notes: str(20000),
  }),
  project: z.object({
    title: str(500),
    status: z.enum(PROJECT_STATUS).default("active"),
    goal: str(4000),
    due: day,
    notes: str(20000),
  }),
  /* One interaction that already happened: a call, a chat, a meeting. */
  touch: z.object({
    person: str(300),
    contactId: str(64),
    date: day,
    channel: z.enum(TOUCH_CHANNELS).default("call"),
    summary: str(4000),
  }),
  note: z.object({
    text: str(60000),
    source: z.enum(["voice", "text"]).default("text"),
    summary: str(2000),
    applied: z.array(z.string().max(500)).max(100).default([]),
  }),
  settings: z.object({
    currency: str(8).default("₸"),
    expenseCategories: z
      .array(z.string().trim().min(1).max(60))
      .max(60)
      .default([
        "Продукты",
        "Дом",
        "Транспорт",
        "Дети",
        "Здоровье",
        "Кафе",
        "Одежда",
        "Отдых",
        "Подарки",
        "Связь",
        "Прочее",
      ]),
    incomeCategories: z
      .array(z.string().trim().min(1).max(60))
      .max(60)
      .default(["Зарплата", "Бизнес", "Прочее"]),
    monthlyLimit: z.number().finite().min(0).max(1e13).default(0),
  }),
} as const;

export type Kind = keyof typeof schemas;
export const KINDS = Object.keys(schemas) as Kind[];
export type DataOf<K extends Kind> = z.infer<(typeof schemas)[K]>;

export type Item<K extends Kind = Kind> = {
  id: string;
  kind: K;
  data: DataOf<K>;
  createdAt: string;
  updatedAt: string;
};

export type Op =
  | { op: "put"; id: string; kind: Kind; data: unknown }
  | { op: "del"; id: string };

export const SETTINGS_ID = "settings";
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function parseData<K extends Kind>(kind: K, data: unknown): DataOf<K> {
  return schemas[kind].parse(data ?? {}) as DataOf<K>;
}

export const KIND_LABEL: Record<Kind, string> = {
  mail: "Письмо",
  event: "Встреча",
  date: "Важная дата",
  protocol: "Протокол",
  txn: "Операция",
  contact: "Контакт",
  task: "Поручение",
  project: "Проект",
  touch: "Общение",
  note: "Заметка",
  settings: "Настройки",
};

export const MAIL_STATUS_LABEL: Record<(typeof MAIL_STATUS)[number], string> = {
  new: "Новое",
  reply: "Ответить",
  waiting: "Жду ответа",
  done: "Готово",
};

export const TASK_SIDE_LABEL: Record<(typeof TASK_SIDES)[number], string> = {
  me: "Ждут от меня",
  them: "Я жду",
};

export const PROJECT_STATUS_LABEL: Record<(typeof PROJECT_STATUS)[number], string> = {
  active: "В работе",
  paused: "На паузе",
  done: "Завершён",
};

export const TOUCH_CHANNEL_LABEL: Record<(typeof TOUCH_CHANNELS)[number], string> = {
  meeting: "Встреча",
  call: "Звонок",
  message: "Переписка",
  email: "Письмо",
  other: "Другое",
};

export const DATE_TYPE_LABEL: Record<(typeof DATE_TYPES)[number], string> = {
  birthday: "День рождения",
  anniversary: "Годовщина",
  deadline: "Срок",
  other: "Другое",
};

/* ---------- What the AI returns ----------
   No nullable fields: the structured-output grammar limits how many union
   types a schema may hold. "" (or 0 for an amount) means "not mentioned". */

const t = z.string();
const opt = <T extends readonly [string, ...string[]]>(values: T) => z.enum([...values, ""] as [T[number] | "", ...(T[number] | "")[]]);

const aiData = {
  event: z.object({ title: t, start: t, end: t, location: t, people: t, notes: t, contactIds: z.array(t) }),
  date: z.object({ title: t, date: t, yearly: opt(["yes", "no"]), type: opt(DATE_TYPES), notes: t }),
  txn: z.object({ date: t, amount: z.number(), type: opt(TXN_TYPES), category: t, who: t, note: t }),
  contact: z.object({
    name: t,
    company: t,
    position: t,
    phone: t,
    email: t,
    tags: t,
    source: t,
    notes: t,
    followUp: t,
  }),
  mail: z.object({ from: t, subject: t, summary: t, status: opt(MAIL_STATUS), dueDate: t, contactIds: z.array(t) }),
  protocol: z.object({
    title: t,
    date: t,
    type: opt(PROTOCOL_TYPES),
    author: t,
    people: t,
    summary: t,
    decisions: z.array(t),
    actions: z.array(z.object({ text: t, owner: t, due: t })),
    contactIds: z.array(t),
  }),
  task: z.object({
    text: t,
    side: opt(TASK_SIDES),
    person: t,
    contactId: t,
    projectId: t,
    project: t,
    due: t,
    status: opt(["open", "done"]),
    notes: t,
  }),
  project: z.object({ title: t, status: opt(PROJECT_STATUS), goal: t, due: t, notes: t }),
  touch: z.object({ person: t, contactId: t, date: t, channel: opt(TOUCH_CHANNELS), summary: t }),
};

export type AiKind = keyof typeof aiData;
export const AI_KINDS = Object.keys(aiData) as AiKind[];

const action = <K extends AiKind>(kind: K) =>
  z.object({
    kind: z.literal(kind),
    op: z.enum(["create", "update"]),
    id: t,
    label: t,
    data: aiData[kind],
  });

export const AiAction = z.discriminatedUnion("kind", [
  action("event"),
  action("date"),
  action("txn"),
  action("contact"),
  action("mail"),
  action("protocol"),
  action("task"),
  action("project"),
  action("touch"),
]);
export type AiAction = z.infer<typeof AiAction>;

export const AiNoteResult = z.object({
  summary: t,
  actions: z.array(AiAction),
});

export const AiMailResult = z.object({
  from: t,
  subject: t,
  receivedAt: t,
  summary: t,
  needsReply: z.boolean(),
  dueDate: t,
});
export type AiMailResult = z.infer<typeof AiMailResult>;

export const AiCardResult = aiData.contact.omit({ followUp: true, tags: true, source: true });
export type AiCardResult = z.infer<typeof AiCardResult>;

export const AiDigestResult = z.object({ text: t });

/** A reviewed action, ready to become one record. */
export type Draft = {
  key: string;
  kind: AiKind;
  op: "create" | "update";
  id: string;
  label: string;
  data: DataOf<AiKind>;
  include: boolean;
  /** For a task: the project it names when that project has no id yet. */
  project?: string;
};

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Merge what the AI extracted into a new or existing record of that kind. */
export function toDraft(a: AiAction, existing: Item | undefined, today: string): Draft {
  const base = (existing ? { ...existing.data } : {}) as Record<string, unknown>;
  const src = a.data as Record<string, unknown>;
  for (const [k, v] of Object.entries(src)) {
    if (v === null || v === undefined || v === "" || v === 0 || k === "project") continue;
    if (k === "yearly") {
      base.yearly = v === "yes";
    } else if (k === "status" && a.kind === "task") {
      base.done = v === "done";
      base.doneAt = v === "done" ? today : "";
    } else if (k === "contactIds" && Array.isArray(v)) {
      base.contactIds = [...new Set([...((base.contactIds as string[]) ?? []), ...(v as string[])])];
    } else if (k === "decisions" && Array.isArray(v)) {
      base.decisions = [...((base.decisions as string[]) ?? []), ...v];
    } else if (k === "actions" && Array.isArray(v)) {
      const add = (v as { text: string; owner: string; due: string }[]).map((x) => ({
        id: newId(),
        text: x.text,
        owner: x.owner,
        due: x.due,
        done: false,
      }));
      base.actions = [...((base.actions as unknown[]) ?? []), ...add];
    } else if (existing && (k === "notes" || k === "note") && base[k]) {
      base[k] = `${base[k]}\n${v}`;
    } else {
      base[k] = v;
    }
  }
  if (!existing) {
    if (a.kind === "txn" || a.kind === "protocol" || a.kind === "touch") base.date ||= today;
    if (a.kind === "mail") base.receivedAt ||= today;
  }
  let data: DataOf<AiKind>;
  try {
    data = parseData(a.kind, base);
  } catch {
    // A malformed date or the like: keep what is valid, drop the rest.
    const shape = schemas[a.kind].shape as Record<string, z.ZodType>;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(base)) {
      if (shape[k]?.safeParse(v).success) clean[k] = v;
    }
    data = parseData(a.kind, clean);
  }
  return {
    key: newId(),
    kind: a.kind,
    op: existing ? "update" : "create",
    id: existing ? existing.id : newId(),
    label: a.label,
    data,
    include: true,
    project: a.kind === "task" && !a.data.projectId ? a.data.project : undefined,
  };
}

export { newId };
