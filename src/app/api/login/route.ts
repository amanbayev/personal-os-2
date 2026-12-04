import { login } from "@/lib/auth";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  const result = await login(typeof body.password === "string" ? body.password : "");
  if (result === "ok") return Response.json({ ok: true });
  if (result === "locked") {
    return Response.json(
      { error: "Слишком много попыток. Подождите 15 минут." },
      { status: 429 },
    );
  }
  return Response.json({ error: "Неверный пароль." }, { status: 401 });
}
