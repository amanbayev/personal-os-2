import { loginAdmin, loginPin } from "@/lib/auth";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { password?: unknown; pin?: unknown };
  const byPin = typeof body.pin === "string";
  const result = byPin
    ? await loginPin(body.pin as string)
    : await loginAdmin(typeof body.password === "string" ? body.password : "");
  if (result === "ok") return Response.json({ ok: true });
  if (result === "locked") {
    return Response.json({ error: "Слишком много попыток. Подождите 15 минут." }, { status: 429 });
  }
  return Response.json({ error: byPin ? "Такого PIN-кода нет." : "Неверный пароль." }, { status: 401 });
}
