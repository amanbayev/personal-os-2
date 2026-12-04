import { createHash, createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { db, dbConfigured } from "./db";

/* One owner, one password (APP_PASSWORD). The session cookie is an expiry
   time signed with a key derived from the password, so changing the password
   signs every device out. */

const COOKIE = "pos_session";
const MAX_AGE = 60 * 60 * 24 * 180;

const password = () => process.env.APP_PASSWORD || "";
export const passwordConfigured = () => password().length >= 8;

const key = () => createHash("sha256").update(`pos-session:${password()}`).digest();
const sign = (exp: string) => createHmac("sha256", key()).update(exp).digest("hex");

const same = (a: string, b: string) => {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
};

export async function isAuthed(): Promise<boolean> {
  if (!passwordConfigured()) return false;
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  const [exp, mac] = raw.split(".");
  if (!exp || !mac || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Date.now()) return false;
  return same(mac, sign(exp));
}

/** Returns a 401 response for a request without a valid session, else null. */
export async function guard(): Promise<Response | null> {
  if (await isAuthed()) return null;
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

export type LoginResult = "ok" | "wrong" | "locked";

export async function login(attempt: string): Promise<LoginResult> {
  if (!passwordConfigured()) return "wrong";
  const pool = dbConfigured() ? await db().catch(() => null) : null;
  if (pool) {
    const { rows } = await pool.query(
      "select count(*)::int as n from login_attempts where ts > now() - interval '15 minutes'",
    );
    if (rows[0].n >= 8) return "locked";
  }
  if (!same(attempt, password())) {
    if (pool) {
      await pool.query("insert into login_attempts default values");
      await pool.query("delete from login_attempts where ts < now() - interval '1 day'");
    }
    await new Promise((r) => setTimeout(r, 600));
    return "wrong";
  }
  const exp = String(Date.now() + MAX_AGE * 1000);
  (await cookies()).set(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
  return "ok";
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}
