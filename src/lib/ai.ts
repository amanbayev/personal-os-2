import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { db } from "./db";
import {
  AI_KINDS,
  AiCardResult,
  AiDigestResult,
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

function fail(e: unknown): never {
  if (e instanceof AiError) throw e;
  if (e instanceof Anthropic.AuthenticationError) {
    throw new AiError("Ключ ANTHROPIC_API_KEY не принят. Проверьте его в настройках Vercel.", 500);
  }
  if (e instanceof Anthropic.PermissionDeniedError) {
    throw new AiError("Ключу ANTHROPIC_API_KEY не хватает прав или на счёте нет средств.", 500);
  }
  if (e instanceof Anthropic.RateLimitError) {
    throw new AiError("ИИ сейчас перегружен. Повторите через минуту.", 429);
  }
  if (e instanceof Anthropic.APIError) {
    console.error("anthropic", e.status, e.message);
    if (e.status === 400 && /credit|billing/i.test(e.message)) {
      throw new AiError("На счёте Anthropic закончились средства. Пополните баланс в консоли Anthropic.", 402);
    }
    throw new AiError(`Ошибка ИИ (${e.status ?? "сеть"}). Повторите попытку.`);
  }
  throw e;
}

/** Ask for JSON in plain text and check it here. Used when the API cannot compile the schema. */
async function askLoose<S extends z.ZodType>(
  client: Anthropic,
  schema: S,
  content: Anthropic.Beta.BetaContentBlockParam[],
  effort: Effort,
): Promise<z.infer<S>> {
  const rules = `Answer with one JSON object and nothing else: no prose, no code fence. It must match this JSON Schema exactly, with every property present:\n${JSON.stringify(z.toJSONSchema(schema))}`;
  const res = await client.beta.messages.create({
    model: MODEL(),
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort },
    messages: [{ role: "user", content: [...content, { type: "text", text: rules }] }],
  });
  if (res.stop_reason === "refusal") throw new AiError("ИИ отказался разбирать этот текст.", 422);
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return schema.parse(JSON.parse(json));
  } catch {
    throw new AiError("ИИ вернул ответ не в том виде. Повторите попытку.");
  }
}

async function ask<S extends z.ZodType>(
  schema: S,
  content: Anthropic.Beta.BetaContentBlockParam[],
  effort: Effort,
  /** The API cannot compile the largest schema, so that one is checked here instead. */
  loose = false,
): Promise<z.infer<S>> {
  const client = new Anthropic();
  if (loose) {
    try {
      return await askLoose(client, schema, content, effort);
    } catch (e) {
      fail(e);
    }
  }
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
    const schemaRejected =
      e instanceof Anthropic.BadRequestError && /schema|output_config|format|compil/i.test(e.message);
    if (!schemaRejected) fail(e);
    console.error("anthropic schema rejected, retrying without it:", (e as Error).message);
    try {
      return await askLoose(client, schema, content, effort);
    } catch (e2) {
      fail(e2);
    }
  }
}

const KIND_GUIDE = `Record kinds:
- event: a meeting or appointment on the calendar. start/end are YYYY-MM-DDTHH:mm, or YYYY-MM-DD for a whole day. people = who takes part.
- date: an important date to remember (birthday, anniversary, deadline). date is YYYY-MM-DD; yearly = repeats every year.
- txn: a family budget operation. amount is a positive number in the owner's currency; type is expense or income; who = which family member.
- contact: a person in the owner's contact book. followUp is a YYYY-MM-DD date to get back to them.
- mail: an email the owner tracks. status: new (not handled), reply (the owner must reply), waiting (the owner waits for an answer), done. dueDate is YYYY-MM-DD.
- protocol: minutes of a meeting (type meeting), or a decision made by someone else that the owner must keep track of (type decision; author = who made it). decisions = list of decisions taken. actions = assignments between other people that the owner only keeps on record (owner = who does it).
- task: something owed between the owner and another person, or the owner's own to-do. side "me": the owner must do it (someone asked the owner for it and is waiting, or the owner set it for themselves). side "them": the owner asked another person and is waiting for it. person = the other person's name; contactId = that person's id when they are in the contact list. projectId = the id of the project the task belongs to; when the project is new in this same note, leave projectId empty and put its title in project. status: "done" when the note says the thing is finished, otherwise "open". due is YYYY-MM-DD.
- project: a piece of work the owner runs, with tasks under it. status: active, paused or done. goal = what it should achieve.
- touch: an interaction with a person that has already happened and is worth remembering: a call, a chat in a messenger, an email exchange, a meeting in person. channel: meeting, call, message, email or other. summary = what was discussed. date is YYYY-MM-DD.`;

async function context(userId: string) {
  const pool = await db();
  const { rows } = await pool.query<{ id: string; kind: string; data: Record<string, unknown> }>(
    "select id, kind, data from items where user_id = $1 and kind <> 'note' order by updated_at desc limit 1500",
    [userId],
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
      project: pick("project", ["title", "status"], 80),
      task: rows
        .filter((r) => r.kind === "task" && !r.data.done)
        .slice(0, 150)
        .map((r) => {
          const o: Record<string, unknown> = { id: r.id };
          for (const f of ["text", "side", "person", "due", "projectId"]) if (r.data[f]) o[f] = r.data[f];
          return o;
        }),
    },
  };
}

/** Turn a dictated or typed note into proposed records. Nothing is saved here. */
export async function extractNote(text: string, now: string, userId: string) {
  const ctx = await context(userId);
  const prompt = `You turn a personal note into structured records for the owner's private "personal OS" app. The app tracks mail, the calendar, important dates, meeting minutes and other people's decisions, the family budget, contacts, tasks owed to and by the owner, projects, and a log of interactions with people. The owner reviews every action you propose before it is saved, so propose what the note says and nothing more.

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
- Use op "update" with the id of an existing record only when the note clearly refers to that record (same person, same meeting, same email, same task). Otherwise use op "create" with id "". When a name in the note is a near match for an existing contact, prefer that contact's spelling.
- On update, fill only the fields that change and leave the rest empty. For notes, decisions and actions, give only the new text: the app appends it to what is already stored.
- A field the note does not mention is an empty string "" (0 for an amount, an empty list for a list). Do not guess phone numbers, amounts, dates or names.
- Resolve relative dates ("завтра", "в пятницу", "через неделю") against the current date. A meeting with no stated time gets a date without a time.
- Past or future decides the kind. Something planned is an event. A conversation that already took place is a touch; if it also produced decisions, record a protocol instead of the touch.
- An assignment where the owner is one side (the owner must do it, or someone owes it to the owner) is always its own task action, also when it comes out of a meeting. Do not repeat it in protocol.actions.
- When the note says a task is finished ("отправил", "сделал", "получил от него"), update the matching open task with status "done" rather than creating a new one. If no open task matches, do not invent one.
- Link people: put the ids of existing contacts who take part into contactIds (events, mail, protocols) or contactId (tasks, touches). For a person who is not in the contact list, leave the id empty and give the name in person or people. Create a contact only when the note gives details about a new person (who they are, where they work, how to reach them), not for every name mentioned.
- For a budget operation choose a category from the lists when one fits; otherwise give a short new one.
- label is one short line in Russian that tells the owner what will be saved, for example "Встреча с Ивановым, пт 5 дек 15:00", "Расход 12 500 ${ctx.settings.currency}, продукты", "Жду от Асель договор до ср 9 дек" or "Закрыть: отправить финмодель Ермеку".
- summary is one or two sentences in Russian about what the note was.
- Write field values in the language the note uses.`;

  const out = await ask(AiNoteResult, [{ type: "text", text: prompt }], "medium", true);
  // Ids the model returns must point at real records of the right kind.
  const is = (id: unknown, kind: string) => typeof id === "string" && ctx.ids.get(id) === kind;
  const actions = out.actions
    .filter((a) => (AI_KINDS as string[]).includes(a.kind))
    .map((a) => {
      const data = { ...a.data } as Record<string, unknown>;
      if (Array.isArray(data.contactIds)) data.contactIds = data.contactIds.filter((id) => is(id, "contact"));
      if ("contactId" in data && !is(data.contactId, "contact")) data.contactId = "";
      if ("projectId" in data && !is(data.projectId, "project")) data.projectId = "";
      const valid = a.op === "update" && is(a.id, a.kind as AiKind);
      return { ...a, data, op: valid ? ("update" as const) : ("create" as const), id: valid ? a.id : "" };
    });
  return { summary: out.summary, actions: actions as typeof out.actions };
}

/** Pull sender, subject, a summary and any deadline out of a pasted email. */
export async function parseMail(text: string, now: string) {
  const prompt = `The owner of a personal tracking app pasted the text of an email below. Extract what the app stores about it.

Current local date and time: ${now}

<email>
${text}
</email>

- from: the sender's name, with the organisation if it is stated. "" if the text does not show it.
- subject: the subject line, or a short one you write from the content if there is none.
- receivedAt: the date the email was sent, YYYY-MM-DD, or "" if it is not shown.
- summary: two to four sentences in the language of the email: what it says and what is asked of the owner.
- needsReply: true if the sender expects an answer or an action from the owner.
- dueDate: the date by which the owner must answer or act, YYYY-MM-DD, resolved against the current date. "" if no deadline is stated.`;
  return ask(AiMailResult, [{ type: "text", text: prompt }], "low");
}

/** Read a photographed business card. */
export async function parseCard(base64: string, mediaType: "image/jpeg" | "image/png" | "image/webp") {
  const prompt = `This is a photo of a business card. Read it and return the contact details exactly as printed.

- name: the person's full name. company: the organisation. position: the job title.
- phone: all phone numbers, separated by ", ", mobile first. email: the email address.
- notes: anything else useful on the card (address, website, messenger handles), one item per line.
- If the card is printed in several languages, prefer Russian, then English.
- A field that is not on the card is an empty string "". Do not guess.`;
  return ask(
    AiCardResult,
    [
      { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
      { type: "text", text: prompt },
    ],
    "low",
  );
}

/** Write the day's or week's results in words from facts the app has already counted. */
export async function writeDigest(facts: string, period: "day" | "week", now: string) {
  const prompt = `You write the owner's ${period === "day" ? "daily" : "weekly"} review for their private "personal OS" app. Below are the facts the app collected for the period, as JSON: meetings and other interactions, mail, tasks the owner owes and tasks others owe the owner, projects, new contacts, and the family budget.

Current local date and time: ${now}

<facts>
${facts}
</facts>

Write the review in Russian, as plain text without markdown, for the owner to read on a phone in under a minute:
- Start with two or three sentences on what the period was about: what got done and with whom.
- Then a short paragraph that begins "Ждут от вас:" naming what the owner still owes and to whom, overdue items first. Leave the paragraph out if there is nothing.
- Then a short paragraph that begins "Вы ждёте:" naming what others owe the owner. Leave it out if there is nothing.
- Then one or two sentences on money if there were budget operations.
- End with one or two sentences on what deserves attention next: an overdue item, a person the owner has not answered, a deadline coming up.
Use only what the facts state. Name people and amounts exactly as given. If the period is nearly empty, say so in one sentence.`;
  return ask(AiDigestResult, [{ type: "text", text: prompt }], "low");
}
