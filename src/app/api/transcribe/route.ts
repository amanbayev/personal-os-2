import { asUser } from "@/lib/auth";
import { SttError, transcribe } from "@/lib/stt";

export const maxDuration = 60;

export async function POST(req: Request) {
  const me = await asUser();
  if (me instanceof Response) return me;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "Запись пустая." }, { status: 400 });
  }
  try {
    return Response.json({ text: await transcribe(file) });
  } catch (e) {
    if (e instanceof SttError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "Не удалось распознать запись. Повторите попытку." }, { status: 502 });
  }
}
