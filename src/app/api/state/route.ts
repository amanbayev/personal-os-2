import { passwordConfigured, session } from "@/lib/auth";
import { aiConfigured } from "@/lib/ai";
import { dbConfigured } from "@/lib/db";
import { sttProvider } from "@/lib/stt";

/** What is set up and who is signed in on this device. No secrets. */
export async function GET() {
  const s = dbConfigured() ? await session() : null;
  return Response.json({
    authed: s !== null,
    role: s?.role ?? null,
    name: s?.role === "user" ? s.name : "",
    setup: {
      db: dbConfigured(),
      password: passwordConfigured(),
      ai: aiConfigured(),
      stt: sttProvider() !== null,
    },
  });
}
