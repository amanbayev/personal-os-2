import { ZodError } from "zod";
import { asUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ID_RE, KINDS, parseData, type Kind } from "@/lib/types";

export async function GET() {
  const me = await asUser();
  if (me instanceof Response) return me;
  const pool = await db();
  const { rows } = await pool.query(
    `select id, kind, data, created_at as "createdAt", updated_at as "updatedAt"
     from items where user_id = $1 order by created_at desc`,
    [me.userId],
  );
  return Response.json({ items: rows });
}

/** Apply a batch of changes in one transaction: all of them, or none. */
export async function POST(req: Request) {
  const me = await asUser();
  if (me instanceof Response) return me;
  const body = (await req.json().catch(() => null)) as { ops?: unknown } | null;
  if (!body || !Array.isArray(body.ops) || body.ops.length > 200) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  type Clean = { op: "put"; id: string; kind: Kind; data: unknown } | { op: "del"; id: string };
  const ops: Clean[] = [];
  try {
    for (const raw of body.ops as Record<string, unknown>[]) {
      const id = String(raw?.id ?? "");
      if (!ID_RE.test(id)) throw new Error("bad id");
      if (raw.op === "del") {
        ops.push({ op: "del", id });
      } else if (raw.op === "put" && KINDS.includes(raw.kind as Kind)) {
        const kind = raw.kind as Kind;
        ops.push({ op: "put", id, kind, data: parseData(kind, raw.data) });
      } else {
        throw new Error("bad op");
      }
    }
  } catch (e) {
    const detail = e instanceof ZodError ? e.issues.map((i) => i.path.join(".")).join(", ") : "";
    return Response.json({ error: `Не удалось сохранить: неверные данные ${detail}` }, { status: 400 });
  }

  const client = await (await db()).connect();
  try {
    await client.query("begin");
    for (const op of ops) {
      if (op.op === "del") {
        await client.query("delete from items where user_id = $1 and id = $2", [me.userId, op.id]);
      } else {
        await client.query(
          `insert into items (user_id, id, kind, data) values ($1, $2, $3, $4)
           on conflict (user_id, id) do update set data = excluded.data, updated_at = now()
           where items.kind = excluded.kind`,
          [me.userId, op.id, op.kind, JSON.stringify(op.data)],
        );
      }
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
  return Response.json({ ok: true });
}
