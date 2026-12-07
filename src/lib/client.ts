"use client";

import { createContext, useContext } from "react";
import type { DataOf, Item, Kind, Op } from "./types";

export type Setup = { db: boolean; password: boolean; ai: boolean; stt: boolean };
export const TABS = [
  "today",
  "mail",
  "calendar",
  "tasks",
  "projects",
  "project",
  "protocols",
  "budget",
  "contacts",
  "contact",
  "notes",
  "feed",
  "digest",
  "help",
  "more",
] as const;
export type Tab = (typeof TABS)[number];

export type EditTarget = { kind: Exclude<Kind, "settings">; id?: string; preset?: Record<string, unknown> };

export type Store = {
  items: Item[];
  setup: Setup;
  /** The signed-in user's name. */
  me: string;
  settings: DataOf<"settings">;
  list: <K extends Kind>(kind: K) => Item<K>[];
  save: (ops: Op[]) => Promise<boolean>;
  edit: (target: EditTarget) => void;
  /** The id in the address after the tab, for the contact and project pages. */
  param: string;
  go: (tab: Tab, param?: string) => void;
  /** Open the note sheet, optionally with text already typed in. */
  capture: (text?: string) => void;
  toast: (message: string, bad?: boolean) => void;
  logout: () => void;
};

export const StoreContext = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(StoreContext);
  if (!s) throw new Error("no store");
  return s;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError("Нет связи с сервером. Проверьте интернет.", 0);
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") {
    window.dispatchEvent(new Event("pos:signed-out"));
    throw new ApiError("Сессия закончилась. Войдите снова.", 401);
  }
  if (!res.ok) throw new ApiError(json.error || `Ошибка ${res.status}`, res.status);
  return json as T;
}

export const postJson = <T,>(path: string, body: unknown) =>
  api<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/* ---------- Dates (local wall-clock strings) ---------- */

const pad = (x: number) => String(x).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseDay = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s: string, days: number) => {
  const d = parseDay(s);
  d.setDate(d.getDate() + days);
  return ymd(d);
};
export const diffDays = (a: string, b: string) =>
  Math.round((parseDay(a).getTime() - parseDay(b).getTime()) / 86_400_000);

const WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
export const nowStamp = () => {
  const d = new Date();
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}, ${WEEKDAYS[d.getDay()]}`;
};

const dayFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", weekday: "short" });
const dayYearFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" });
const longFmt = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" });
const monthFmt = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" });

export const fmtDay = (s: string) => {
  if (!s) return "";
  const d = parseDay(s);
  return d.getFullYear() === new Date().getFullYear() ? dayFmt.format(d) : dayYearFmt.format(d);
};
const shortFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });
/** "3 дек." — for tight places; adds the year when it is not this one. */
export const fmtShort = (s: string) => {
  if (!s) return "";
  const d = parseDay(s);
  return d.getFullYear() === new Date().getFullYear() ? shortFmt.format(d) : dayYearFmt.format(d);
};
export const fmtLong = (s: string) => longFmt.format(parseDay(s));
export const fmtMonth = (ym: string) => monthFmt.format(parseDay(`${ym}-01`));
export const fmtTime = (s: string) => (s.length > 10 ? s.slice(11, 16) : "");
export const relDay = (s: string) => {
  const n = diffDays(s, today());
  if (n === 0) return "Сегодня";
  if (n === 1) return "Завтра";
  if (n === -1) return "Вчера";
  return fmtDay(s);
};
export const inDays = (s: string) => {
  const n = diffDays(s, today());
  if (n === 0) return "сегодня";
  if (n === 1) return "завтра";
  if (n < 0) return `${-n} дн. назад`;
  return `через ${n} дн.`;
};

/** The next time a date falls on or after `from`; yearly dates roll forward. */
export const nextOccurrence = (date: string, yearly: boolean, from: string) => {
  if (!date || !yearly || date >= from) return date;
  const md = date.slice(5);
  const y = Number(from.slice(0, 4));
  const thisYear = `${y}-${md}`;
  return thisYear >= from ? thisYear : `${y + 1}-${md}`;
};

const moneyFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
export const fmtMoney = (amount: number, currency: string) => `${moneyFmt.format(amount)} ${currency}`;

/** Shrink a photo so it uploads fast and reads well. */
export async function shrinkImage(file: File, max = 1400): Promise<{ blob: Blob; dataUrl: string }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no blob"))), "image/jpeg", 0.82),
  );
  return { blob, dataUrl: canvas.toDataURL("image/jpeg", 0.82) };
}

/** Download contacts as a .vcf file the phone offers to add to Contacts. */
export function downloadVCard(query: string) {
  const a = document.createElement("a");
  a.href = `/api/vcard?${query}`;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}
