import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { cookies, headers } from "next/headers";
import { db, dbConfigured } from "./db";

/* Two ways in. The admin signs in with APP_PASSWORD and only manages users.
   Each user signs in with a four-digit PIN that is unique to them and sees
   only their own records. The session cookie names who it is and when it
   expires, signed with a key derived from the admin password, so changing
   that password signs every device out. */

const COOKIE = "pos_session";
const MAX_AGE = 60 * 60 * 24 * 180;
export const PIN_RE = /^\d{4}$/;

const password = () => process.env.APP_PASSWORD || "";
export const passwordConfigured = () => password().length >= 8;

const key = () => createHash("sha256").update(`pos-session:${password()}`).digest();
const sign = (body: string) => createHmac("sha256", key()).update(body).digest("hex");

const same = (a: string, b: string) => {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
};

export type Session = { role: "admin" } | { role: "user"; userId: string; name: string };

export async function session(): Promise<Session | null> {
  if (!passwordConfigured()) return null;
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  const [who, exp, mac] = raw.split(".");
  if (!who || !exp || !mac || !/^\d+$/.test(exp)) return null;
  if (Number(exp) < Date.now()) return null;
  if (!same(mac, sign(`${who}.${exp}`))) return null;
  if (who === "admin") return { role: "admin" };
  // A removed user is signed out everywhere at once.
  const { rows } = await (await db()).query("select name from users where id = $1", [who]);
  return rows[0] ? { role: "user", userId: who, name: rows[0].name } : null;
}

const deny = (status: number) =>
  Response.json({ error: status === 401 ? "unauthorized" : "forbidden" }, { status });

/** The signed-in user, or the response to send back when there is none. */
export async function asUser(): Promise<{ userId: string; name: string } | Response> {
  const s = await session();
  if (!s) return deny(401);
  return s.role === "user" ? s : deny(403);
}

/** Null for the admin, else the response to send back. */
export async function asAdmin(): Promise<Response | null> {
  const s = await session();
  if (!s) return deny(401);
  return s.role === "admin" ? null : deny(403);
}

async function open(who: string) {
  const exp = String(Date.now() + MAX_AGE * 1000);
  (await cookies()).set(COOKIE, `${who}.${exp}.${sign(`${who}.${exp}`)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

/** PINs are stored as a keyed hash, so the database can keep them unique without holding them. */
export async function pinHash(pin: string) {
  const pool = await db();
  await pool.query("insert into meta (key, value) values ('pin_key', $1) on conflict (key) do nothing", [
    randomBytes(32).toString("hex"),
  ]);
  const { rows } = await pool.query("select value from meta where key = 'pin_key'");
  return createHmac("sha256", rows[0].value).update(pin).digest("hex");
}

const ip = async () => ((await headers()).get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);

const failures = async (where: string, args: unknown[]) =>
  (await (await db()).query(`select count(*)::int as n from login_attempts where ${where}`, args)).rows[0].n as number;

async function miss(kind: "admin" | "pin", from: string) {
  const pool = await db();
  await pool.query("insert into login_attempts (kind, ip) values ($1, $2)", [kind, from]);
  await pool.query("delete from login_attempts where ts < now() - interval '1 day'");
  await new Promise((r) => setTimeout(r, 600));
}

export type LoginResult = "ok" | "wrong" | "locked";

export async function loginAdmin(attempt: string): Promise<LoginResult> {
  if (!passwordConfigured() || !dbConfigured()) return "wrong";
  if ((await failures("kind = 'admin' and ts > now() - interval '15 minutes'", [])) >= 8) return "locked";
  if (!same(attempt, password())) {
    await miss("admin", await ip());
    return "wrong";
  }
  await open("admin");
  return "ok";
}

/** A PIN has only 10 000 values, so guesses are capped per address and for everyone together. */
export async function loginPin(pin: string): Promise<LoginResult> {
  if (!passwordConfigured() || !dbConfigured()) return "wrong";
  const from = await ip();
  if ((await failures("kind = 'pin' and ip = $1 and ts > now() - interval '15 minutes'", [from])) >= 5) return "locked";
  if ((await failures("kind = 'pin' and ts > now() - interval '1 hour'", [])) >= 30) return "locked";
  const pool = await db();
  const found = PIN_RE.test(pin)
    ? await pool.query("update users set last_login_at = now() where pin_hash = $1 returning id", [await pinHash(pin)])
    : { rows: [] };
  if (!found.rows[0]) {
    await miss("pin", from);
    return "wrong";
  }
  await open(found.rows[0].id);
  return "ok";
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}
