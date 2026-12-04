import { isAuthed, passwordConfigured } from "@/lib/auth";
import { aiConfigured } from "@/lib/ai";
import { dbConfigured } from "@/lib/db";
import { sttProvider } from "@/lib/stt";

/** What is set up and whether this device is signed in. No secrets. */
export async function GET() {
  return Response.json({
    authed: await isAuthed(),
    setup: {
      db: dbConfigured(),
      password: passwordConfigured(),
      ai: aiConfigured(),
      stt: sttProvider() !== null,
    },
  });
}
