import { randomUUID } from "crypto";
import { PIN_RE, asAdmin, pinHash } from "@/lib/auth";
import { db } from "@/lib/db";

/** Users with how much each has recorded. Counts only: the admin does not see the records. */
export async function GET() {
  const denied = await asAdmin();
  if (denied) return denied;
  const pool = await db();
  const users = await pool.query(
    `select u.id, u.name, u.created_at as "createdAt", u.last_login_at as "lastLoginAt",
            max(i.updated_at) as "lastActivity",
            count(i.id)::int as total,
            count(i.id) filter (where i.created_at > now() - interval '7 days')::int as week,
            count(i.id) filter (where i.kind = 'task')::int as tasks,
            count(i.id) filter (where i.kind = 'task' and i.data->>'done' = 'false')::int as "tasksOpen",
            count(i.id) filter (where i.kind = 'project')::int as projects,
            count(i.id) filter (where i.kind = 'contact')::int as contacts,
            count(i.id) filter (where i.kind = 'event')::int as events,
            count(i.id) filter (where i.kind = 'note')::int as notes
     from users u left join items i on i.user_id = u.id and i.kind <> 'settings'
     group by u.id order by u.created_at`,
  );
  const orphans = await pool.query("select count(*)::int as n from items where user_id = '' and kind <> 'settings'");
  return Response.json({ users: users.rows, orphans: orphans.rows[0].n });
}

const bad = (error: string, status = 400) => Response.json({ error }, { status });
const taken = (e: unknown) => (e as { code?: string }).code === "23505";

export async function POST(req: Request) {
  const denied = await asAdmin();
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
  const pin = typeof body.pin === "string" ? body.pin : "";
  const pool = await db();
  try {
    if (body.op === "create") {
      if (!name) return bad("Укажите имя.");
      if (!PIN_RE.test(pin)) return bad("PIN-код — ровно 4 цифры.");
      await pool.query("insert into users (id, name, pin_hash) values ($1, $2, $3)", [
        randomUUID(),
        name,
        await pinHash(pin),
      ]);
    } else if (body.op === "update") {
      if (!name) return bad("Укажите имя.");
      if (pin && !PIN_RE.test(pin)) return bad("PIN-код — ровно 4 цифры.");
      await pool.query("update users set name = $2 where id = $1", [id, name]);
      if (pin) await pool.query("update users set pin_hash = $2 where id = $1", [id, await pinHash(pin)]);
    } else if (body.op === "delete") {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("delete from items where user_id = $1", [id]);
        await client.query("delete from files where user_id = $1", [id]);
        await client.query("delete from users where id = $1", [id]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw e;
      } finally {
        client.release();
      }
    } else if (body.op === "adopt") {
      // Hand the records made before users existed to one user.
      const client = await pool.connect();
      try {
        await client.query("begin");
        if (!(await client.query("select 1 from users where id = $1", [id])).rows[0]) throw new Error("no user");
        await client.query(
          "delete from items where user_id = '' and id in (select id from items where user_id = $1)",
          [id],
        );
        await client.query("update items set user_id = $1 where user_id = ''", [id]);
        await client.query("update files set user_id = $1 where user_id = ''", [id]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw e;
      } finally {
        client.release();
      }
    } else {
      return bad("bad op");
    }
  } catch (e) {
    if (taken(e)) return bad("Этот PIN-код уже занят. Выберите другой.", 409);
    throw e;
  }
  return Response.json({ ok: true });
}
