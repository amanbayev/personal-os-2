import { randomUUID } from "crypto";
import { guard } from "@/lib/auth";
import { db } from "@/lib/db";

const TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Store one image (a business card photo). The body is the image itself. */
export async function POST(req: Request) {
  const denied = await guard();
  if (denied) return denied;
  const mime = (req.headers.get("content-type") || "").split(";")[0];
  if (!TYPES.includes(mime)) return Response.json({ error: "Нужен JPEG, PNG или WebP." }, { status: 415 });
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length === 0 || data.length > 2_000_000) {
    return Response.json({ error: "Фото больше 2 МБ." }, { status: 413 });
  }
  const id = randomUUID();
  await (await db()).query("insert into files (id, mime, data) values ($1, $2, $3)", [id, mime, data]);
  return Response.json({ id });
}
