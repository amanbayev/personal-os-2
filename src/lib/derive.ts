import { TOUCH_CHANNEL_LABEL, type Item, type Kind } from "./types";

/* Things worked out from the records: who the owner dealt with and when. */

export type Moment = {
  key: string;
  day: string;
  label: string;
  title: string;
  sub: string;
  /** Who it was with, as written in the record. */
  who: string;
  kind: Exclude<Kind, "settings">;
  id: string;
};

const of = <K extends Kind>(items: Item[], kind: K) => items.filter((i): i is Item<K> => i.kind === kind);

/** A record belongs to a contact when it is linked by id or names them in full. */
function linked(contact: Item<"contact">, ids: string[] | string, ...texts: string[]) {
  if (Array.isArray(ids) ? ids.includes(contact.id) : ids === contact.id) return true;
  const name = contact.data.name.trim().toLowerCase();
  return name.length > 3 && texts.some((t) => t.toLowerCase().includes(name));
}

/** Every dated dealing with one contact, or with anyone when no contact is given. Newest first. */
export function momentsWith(contact: Item<"contact"> | null, items: Item[]): Moment[] {
  const out: Moment[] = [];
  const mentions = (c: Item<"contact"> | null, ids: string[] | string, ...texts: string[]) =>
    c === null || linked(c, ids, ...texts);
  for (const x of of(items, "touch")) {
    if (!x.data.date || !mentions(contact, x.data.contactId, x.data.person)) continue;
    out.push({
      key: x.id,
      day: x.data.date,
      label: TOUCH_CHANNEL_LABEL[x.data.channel],
      title: x.data.summary || TOUCH_CHANNEL_LABEL[x.data.channel],
      sub: "",
      who: x.data.person,
      kind: "touch",
      id: x.id,
    });
  }
  for (const x of of(items, "event")) {
    if (!x.data.start || !mentions(contact, x.data.contactIds, x.data.people, x.data.title)) continue;
    out.push({
      key: x.id,
      day: x.data.start.slice(0, 10),
      label: "Встреча",
      title: x.data.title,
      sub: x.data.location,
      who: x.data.people,
      kind: "event",
      id: x.id,
    });
  }
  for (const x of of(items, "mail")) {
    if (!x.data.receivedAt || !mentions(contact, x.data.contactIds, x.data.from)) continue;
    out.push({
      key: x.id,
      day: x.data.receivedAt,
      label: "Письмо",
      title: x.data.subject || "Без темы",
      sub: x.data.summary,
      who: x.data.from,
      kind: "mail",
      id: x.id,
    });
  }
  for (const x of of(items, "protocol")) {
    if (!x.data.date || !mentions(contact, x.data.contactIds, x.data.people, x.data.author)) continue;
    out.push({
      key: x.id,
      day: x.data.date,
      label: x.data.type === "decision" ? "Решение" : "Протокол",
      title: x.data.title,
      sub: x.data.summary,
      who: x.data.people || x.data.author,
      kind: "protocol",
      id: x.id,
    });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

/** Names of everyone on a meeting: the typed list plus linked contacts it does not already name. */
export function peopleOn(data: { people: string; contactIds: string[] }, items: Item[]) {
  const typed = data.people.toLowerCase();
  const extra = of(items, "contact")
    .filter((c) => data.contactIds.includes(c.id) && !typed.includes(c.data.name.trim().toLowerCase()))
    .map((c) => c.data.name);
  return [data.people, ...extra].filter(Boolean).join(", ");
}

export function tasksWith(contact: Item<"contact">, items: Item[]) {
  return of(items, "task").filter((x) => linked(contact, x.data.contactId, x.data.person));
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** How often the owner and a contact have been in touch, counted up to today. */
export function rhythm(moments: Moment[], today: string) {
  const past = moments.filter((m) => m.day <= today);
  const within = (n: number) => past.filter((m) => daysBetween(today, m.day) <= n).length;
  return {
    last: past[0]?.day ?? "",
    next: moments.filter((m) => m.day > today).at(-1)?.day ?? "",
    in30: within(30),
    in90: within(90),
    total: past.length,
  };
}

/** What else must change when a record is deleted, so nothing points at it any more. */
export function unlinkOps(gone: Item, items: Item[]): { op: "put"; id: string; kind: Kind; data: unknown }[] {
  const out: { op: "put"; id: string; kind: Kind; data: unknown }[] = [];
  for (const i of items) {
    const d = i.data as Record<string, unknown>;
    if (gone.kind === "project" && i.kind === "task" && d.projectId === gone.id) {
      out.push({ op: "put", id: i.id, kind: i.kind, data: { ...d, projectId: "" } });
    } else if (gone.kind === "contact" && (i.kind === "task" || i.kind === "touch") && d.contactId === gone.id) {
      out.push({ op: "put", id: i.id, kind: i.kind, data: { ...d, contactId: "" } });
    } else if (gone.kind === "contact" && Array.isArray(d.contactIds) && d.contactIds.includes(gone.id)) {
      out.push({ op: "put", id: i.id, kind: i.kind, data: { ...d, contactIds: d.contactIds.filter((x) => x !== gone.id) } });
    }
  }
  return out;
}
