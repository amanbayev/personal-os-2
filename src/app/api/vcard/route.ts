import { asUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseData } from "@/lib/types";
import { toVCard, vcardName } from "@/lib/vcard";

/** One contact (?id=) or every contact not yet saved to the phone (?unsaved=1), as a .vcf file. */
export async function GET(req: Request) {
  const me = await asUser();
  if (me instanceof Response) return me;
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "";
  const { rows } = await (
    await db()
  ).query<{ data: unknown }>(
    id
      ? "select data from items where user_id = $1 and kind = 'contact' and id = $2"
      : "select data from items where user_id = $1 and kind = 'contact' and coalesce(data->>'savedAt', '') = '' order by data->>'name'",
    id ? [me.userId, id] : [me.userId],
  );
  if (rows.length === 0) return new Response("not found", { status: 404 });
  const cards = rows.map((r) => parseData("contact", r.data));
  const file =
    cards.length === 1
      ? vcardName(cards[0].name || cards[0].company)
      : `contacts-${cards.length}.vcf`;
  return new Response(cards.map(toVCard).join(""), {
    headers: {
      "content-type": "text/vcard; charset=utf-8",
      "content-disposition": `attachment; filename="${file}"`,
      "cache-control": "no-store",
    },
  });
}
