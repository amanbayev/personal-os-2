import { asUser } from "@/lib/auth";
import { AiError, aiConfigured, extractNote, parseCard, parseMail, writeDigest } from "@/lib/ai";

export const maxDuration = 120;

const NOW_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}, [а-яё]+$/i;

export async function POST(req: Request) {
  const me = await asUser();
  if (me instanceof Response) return me;
  if (!aiConfigured()) return Response.json({ error: "ИИ не подключён." }, { status: 501 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const now = typeof body.now === "string" && NOW_RE.test(body.now) ? body.now : "";
  try {
    if (body.mode === "note" || body.mode === "mail") {
      if (!text || !now) return Response.json({ error: "Нет текста." }, { status: 400 });
      if (text.length > 60_000) {
        return Response.json({ error: "Текст длиннее 60 000 знаков. Сократите его." }, { status: 413 });
      }
      const result = body.mode === "note" ? await extractNote(text, now, me.userId) : await parseMail(text, now);
      return Response.json(result);
    }
    if (body.mode === "digest") {
      if (!text || !now || text.length > 60_000) return Response.json({ error: "Нет данных." }, { status: 400 });
      return Response.json(await writeDigest(text, body.period === "week" ? "week" : "day", now));
    }
    if (body.mode === "card") {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image ?? ""));
      if (!m) return Response.json({ error: "Нужно фото визитки." }, { status: 400 });
      return Response.json(await parseCard(m[2], m[1] as "image/jpeg" | "image/png" | "image/webp"));
    }
    return Response.json({ error: "bad mode" }, { status: 400 });
  } catch (e) {
    if (e instanceof AiError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "Не удалось получить ответ ИИ. Повторите попытку." }, { status: 502 });
  }
}
