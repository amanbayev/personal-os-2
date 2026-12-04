import { asUser } from "@/lib/auth";
import { db } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const me = await asUser();
  if (me instanceof Response) return me;
  const { id } = await params;
  const { rows } = await (await db()).query("select mime, data from files where id = $1 and user_id = $2", [id, me.userId]);
  if (!rows[0]) return new Response("not found", { status: 404 });
  return new Response(rows[0].data, {
    headers: { "content-type": rows[0].mime, "cache-control": "private, max-age=31536000, immutable" },
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const me = await asUser();
  if (me instanceof Response) return me;
  const { id } = await params;
  await (await db()).query("delete from files where id = $1 and user_id = $2", [id, me.userId]);
  return Response.json({ ok: true });
}
