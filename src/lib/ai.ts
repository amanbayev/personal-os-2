import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { db } from "./db";
import {
  AI_KINDS,
  AiCardResult,
  AiMailResult,
  AiNoteResult,
  SETTINGS_ID,
  parseData,
  type AiKind,
} from "./types";

export const aiConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

const MODEL = () => process.env.AI_MODEL || "claude-opus-5-5";

export class AiError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

type Effort = "low" | "medium" | "high";

async function ask<S extends z.ZodType>(
  schema: S,
  content: Anthropic.Beta.BetaContentBlockParam[],
  effort: Effort,
): Promise<z.infer<S>> {
  const client = new Anthropic();
  try {
    const res = await client.beta.messages.parse({
      model: MODEL(),
      max_tokens: 16000,
      // If the model declines a request, the API retries it on its default fallback.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: betaZodOutputFormat(schema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal") throw new AiError("ИИ отказался разбирать этот текст.", 422);
    if (res.stop_reason === "max_tokens" || !res.parsed_output) {
      throw new AiError("ИИ вернул неполный ответ. Попробуйте текст покороче.");
    }
    return res.parsed_output;
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError) {
      throw new AiError("Ключ ANTHROPIC_API_KEY не принят. Проверьте его в настройках Vercel.", 500);
    }
    if (e instanceof Anthropic.RateLimitError) {
      throw new AiError("ИИ сейчас перегружен. Повторите через минуту.", 429);
    }
    if (e instanceof Anthropic.APIError) {
      console.error("anthropic", e.status, e.message);
      throw new AiError(`Ошибка ИИ (${e.status ?? "сеть"}). Повторите попытку.`);
    }
    throw e;
  }
}

const KIND_GUIDE = `Record kinds:
- event: a meeting or appointment on the calendar. start/end are YYYY-MM-DDTHH:mm, or YYYY-MM-DD for a whole day. people = who takes part.
- date: an important date to remember (birthday, anniversary, deadline). date is YYYY-MM-DD; yearly = repeats every year.
- txn: a family budget operation. amount is a positive number in the owner's currency; type is expense or income; who = which family member.
- contact: a person in the owner's contact book. followUp is a YYYY-MM-DD date to get back to them.
- mail: an email the owner tracks. status: new (not handled), reply (the owner must reply), waiting (the owner waits for an answer), done. dueDate is YYYY-MM-DD.
- protocol: minutes of a meeting (type meeting), or a decision made by someone else that the owner must keep track of (type decision; author = who made it). decisions = list of decisions taken; actions = assigned tasks with owner and due date.`;

async function context() {
  const pool = await db();
  const { rows } = await pool.query<{ id: string; kind: string; data: Record<string, unknown> }>(
    "select id, kind, data from items where kind <> 'note' order by updated_at desc limit 1500",
  );
  const pick = (kind: string, fields: string[], limit: number) =>
    rows
      .filter((r) => r.kind === kind)
      .slice(0, limit)
      .map((r) => {
        const o: Record<string, unknown> = { id: r.id };
        for (const f of fields) if (r.data[f]) o[f] = r.data[f];
        return o;
      });
  const settings = parseData("settings", rows.find((r) => r.id === SETTINGS_ID)?.data);
  return {
    ids: new Map(rows.map((r) => [r.id, r.kind])),
    settings,
    records: {
      contact: pick("contact", ["name", "company", "position"], 400),
      event: pick("event", ["title", "start"], 80),
      date: pick("date", ["title", "date"], 100),
      mail: rows
        .filter((r) => r.kind === "mail" && r.data.status !== "done")
        .slice(0, 60)
        .map((r) => ({ id: r.id, from: r.data.from, subject: r.data.subject, status: r.data.status })),
      protocol: pick("protocol", ["title", "date", "author"], 40),
    },
  };
}

/** Turn a dictated or typed note into proposed records. Nothing is saved here. */
export async function extractNote(text: string, now: string) {
  const ctx = await context();
  const prompt = `You turn a personal note into structured records for the owner's private "personal OS" app. The app tracks mail, the calendar, important dates, meeting minutes and other people's decisions, the family budget, and contacts. The owner reviews every action you propose before it is saved, so propose what the note says and nothing more.

Current local date and time: ${now}
Budget currency: ${ctx.settings.currency}
Expense categories: ${ctx.settings.expenseCategories.join(", ")}
Income categories: ${ctx.settings.incomeCategories.join(", ")}

${KIND_GUIDE}

Records that already exist (JSON, most recently changed first):
${JSON.stringify(ctx.records)}

The note is transcribed speech or typed text. It may be in Russian, Kazakh or English and may contain recognition errors in names and numbers.
<note>
${text}
</note>

How to answer:
- One action per distinct thing to record. A note can produce several actions of different kinds, or none: if nothing is worth recording, return an empty list.
- Use op "update" with the id of an existing record only when the note clearly refers to that record (same person, same meeting, same email). Otherwise use op "create" with id null. When a name in the note is a near match for an existing contact, prefer that contact's spelling.
- On update, fill only the fields that change and leave the rest null. For notes, decisions and actions, give only the new text: the app appends it to what is already stored.
- Fields the note does not mention are null. Do not guess phone numbers, amounts, dates or names.
- Resolve relative dates ("завтра", "в пятницу", "через неделю") against the current date. A meeting with no stated time gets a date without a time.
- For a budget operation choose a category from the lists when one fits; otherwise give a short new one.
- label is one short line in Russian that tells the owner what will be saved, for example "Встреча с Ивановым, пт 5 дек 15:00" or "Расход 12 500 ${ctx.settings.currency}, продукты".
- summary is one or two sentences in Russian about what the note was.
- Write field values in the language the note uses.`;

  const out = await ask(AiNoteResult, [{ type: "text", text: prompt }], "medium");
  // An update must point at a real record of the same kind; otherwise it becomes a create.
  const actions = out.actions
    .filter((a) => (AI_KINDS as string[]).includes(a.kind))
    .map((a) => {
      const valid = a.op === "update" && a.id && ctx.ids.get(a.id) === (a.kind as AiKind);
      return valid ? a : { ...a, op: "create" as const, id: null };
    });
  return { summary: out.summary, actions };
}

/** Pull sender, subject, a summary and any deadline out of a pasted email. */
export async function parseMail(text: string, now: string) {
  const prompt = `The owner of a personal tracking app pasted the text of an email below. Extract what the app stores about it.

Current local date and time: ${now}

<email>
${text}
</email>

- from: the sender's name, with the organisation if it is stated. null if the text does not show it.
- subject: the subject line, or a short one you write from the content if there is none.
- receivedAt: the date the email was sent, YYYY-MM-DD, or null if it is not shown.
- summary: two to four sentences in the language of the email: what it says and what is asked of the owner.
- needsReply: true if the sender expects an answer or an action from the owner.
- dueDate: the date by which the owner must answer or act, YYYY-MM-DD, resolved against the current date. null if no deadline is stated.`;
  return ask(AiMailResult, [{ type: "text", text: prompt }], "low");
}

/** Read a photographed business card. */
export async function parseCard(base64: string, mediaType: "image/jpeg" | "image/png" | "image/webp") {
  const prompt = `This is a photo of a business card. Read it and return the contact details exactly as printed.

- name: the person's full name. company: the organisation. position: the job title.
- phone: all phone numbers, separated by ", ", mobile first. email: the email address.
- notes: anything else useful on the card (address, website, messenger handles), one item per line.
- If the card is printed in several languages, prefer Russian, then English.
- A field that is not on the card is null. Do not guess.`;
  return ask(
    AiCardResult,
    [
      { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
      { type: "text", text: prompt },
    ],
    "low",
  );
}
