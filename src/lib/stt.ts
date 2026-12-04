/* Speech-to-text. The provider is whichever key is set; STT_PROVIDER picks
   one when several are. Each call is one multipart POST. */

type Provider = "elevenlabs" | "groq" | "openai";

const KEYS: Record<Provider, string> = {
  elevenlabs: "ELEVENLABS_API_KEY",
  groq: "GROQ_API_KEY",
  openai: "OPENAI_API_KEY",
};

export function sttProvider(): Provider | null {
  const wanted = (process.env.STT_PROVIDER || "").toLowerCase() as Provider;
  if (wanted in KEYS && process.env[KEYS[wanted]]) return wanted;
  return (Object.keys(KEYS) as Provider[]).find((p) => process.env[KEYS[p]]) ?? null;
}

export class SttError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

export async function transcribe(file: File): Promise<string> {
  const provider = sttProvider();
  if (!provider) throw new SttError("Распознавание речи не подключено.", 501);
  const key = process.env[KEYS[provider]]!;
  const model = process.env.STT_MODEL;
  const language = process.env.STT_LANGUAGE;
  const body = new FormData();
  body.set("file", file, file.name || "note.webm");

  let url: string;
  const headers: Record<string, string> = {};
  if (provider === "elevenlabs") {
    url = "https://api.elevenlabs.io/v1/speech-to-text";
    headers["xi-api-key"] = key;
    body.set("model_id", model || "scribe_v2");
    if (language) body.set("language_code", language);
  } else {
    url =
      provider === "groq"
        ? "https://api.groq.com/openai/v1/audio/transcriptions"
        : "https://api.openai.com/v1/audio/transcriptions";
    headers.Authorization = `Bearer ${key}`;
    body.set("model", model || (provider === "groq" ? "whisper-large-v3-turbo" : "gpt-4o-transcribe"));
    if (language) body.set("language", language);
  }

  const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(55_000) });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    console.error("stt", provider, res.status, detail);
    if (/missing_permissions|missing the permission/i.test(detail)) {
      throw new SttError(
        `У ключа ${KEYS[provider]} нет права на распознавание речи (Speech to Text). Включите его в настройках ключа или создайте новый ключ.`,
        500,
      );
    }
    if (/quota|credits/i.test(detail)) {
      throw new SttError("На счёте сервиса распознавания закончился лимит.", 402);
    }
    if (res.status === 401 || res.status === 403) {
      throw new SttError(`Ключ ${KEYS[provider]} не принят. Проверьте его в настройках Vercel.`, 500);
    }
    throw new SttError(`Сервис распознавания ответил ошибкой ${res.status}. Повторите попытку.`);
  }
  const json = (await res.json()) as { text?: string };
  return (json.text || "").trim();
}
