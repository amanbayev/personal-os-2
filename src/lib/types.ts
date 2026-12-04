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

export const schemas = {
  mail: z.object({
    from: str(300),
    subject: str(500),
    body: str(60000),
    summary: str(4000),
    receivedAt: day,
    status: z.enum(MAIL_STATUS).default("new"),
    dueDate: day,
  }),
  event: z.object({
    title: str(500),
    start: dayTime,
    end: dayTime,
    location: str(500),
    people: str(1000),
    notes: str(20000),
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
  note: "Заметка",
  settings: "Настройки",
};

export const MAIL_STATUS_LABEL: Record<(typeof MAIL_STATUS)[number], string> = {
  new: "Новое",
  reply: "Ответить",
  waiting: "Жду ответа",
  done: "Готово",
};

export const DATE_TYPE_LABEL: Record<(typeof DATE_TYPES)[number], string> = {
  birthday: "День рождения",
  anniversary: "Годовщина",
  deadline: "Срок",
  other: "Другое",
};

/* ---------- What the AI returns ---------- */

const n = z.string().nullable();

const aiData = {
  event: z.object({ title: n, start: n, end: n, location: n, people: n, notes: n }),
  date: z.object({
    title: n,
    date: n,
    yearly: z.boolean().nullable(),
    type: z.enum(DATE_TYPES).nullable(),
    notes: n,
  }),
  txn: z.object({
    date: n,
    amount: z.number().nullable(),
    type: z.enum(TXN_TYPES).nullable(),
    category: n,
    who: n,
    note: n,
  }),
  contact: z.object({
    name: n,
    company: n,
    position: n,
    phone: n,
    email: n,
    tags: n,
    source: n,
    notes: n,
    followUp: n,
  }),
  mail: z.object({
    from: n,
    subject: n,
    summary: n,
    status: z.enum(MAIL_STATUS).nullable(),
    dueDate: n,
  }),
  protocol: z.object({
    title: n,
    date: n,
    type: z.enum(PROTOCOL_TYPES).nullable(),
    author: n,
    people: n,
    summary: n,
    decisions: z.array(z.string()),
    actions: z.array(z.object({ text: z.string(), owner: n, due: n })),
  }),
};

export type AiKind = keyof typeof aiData;
export const AI_KINDS = Object.keys(aiData) as AiKind[];

const action = <K extends AiKind>(kind: K) =>
  z.object({
    kind: z.literal(kind),
    op: z.enum(["create", "update"]),
    id: n,
    label: z.string(),
    data: aiData[kind],
  });

export const AiAction = z.discriminatedUnion("kind", [
  action("event"),
  action("date"),
  action("txn"),
  action("contact"),
  action("mail"),
  action("protocol"),
]);
export type AiAction = z.infer<typeof AiAction>;

export const AiNoteResult = z.object({
  summary: z.string(),
  actions: z.array(AiAction),
});

export const AiMailResult = z.object({
  from: n,
  subject: n,
  receivedAt: n,
  summary: z.string(),
  needsReply: z.boolean(),
  dueDate: n,
});
export type AiMailResult = z.infer<typeof AiMailResult>;

export const AiCardResult = aiData.contact.omit({ followUp: true, tags: true, source: true });
export type AiCardResult = z.infer<typeof AiCardResult>;

/** A reviewed action, ready to become one record. */
export type Draft = {
  key: string;
  kind: AiKind;
  op: "create" | "update";
  id: string;
  label: string;
  data: DataOf<AiKind>;
  include: boolean;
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
    if (v === null || v === undefined || v === "") continue;
    if (k === "decisions" && Array.isArray(v)) {
      base.decisions = [...((base.decisions as string[]) ?? []), ...v];
    } else if (k === "actions" && Array.isArray(v)) {
      const add = (v as { text: string; owner: string | null; due: string | null }[]).map((x) => ({
        id: newId(),
        text: x.text,
        owner: x.owner ?? "",
        due: x.due ?? "",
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
    if (a.kind === "txn" || a.kind === "protocol") base.date ||= today;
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
  };
}

export { newId };
