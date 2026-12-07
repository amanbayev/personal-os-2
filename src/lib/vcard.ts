import type { DataOf } from "./types";

/* A contact as a vCard 3.0, the version both iPhone and Android Contacts read. */

const esc = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/([,;])/g, "\\$1");
const parts = (s: string) =>
  s
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);

export function toVCard(c: DataOf<"contact">) {
  const name = c.name.trim();
  const shown = name || c.company.trim() || c.email.trim() || "Без имени";
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${esc(shown)}`];
  // The whole name goes in the given-name slot: the app cannot tell which word is the surname,
  // and this way the phone shows it exactly as typed.
  lines.push(`N:;${esc(name)};;;`);
  if (!name && c.company.trim()) lines.push("X-ABShowAs:COMPANY");
  if (c.company.trim()) lines.push(`ORG:${esc(c.company.trim())}`);
  if (c.position.trim()) lines.push(`TITLE:${esc(c.position.trim())}`);
  parts(c.phone).forEach((p, i) =>
    lines.push(
      `TEL;TYPE=${i === 0 ? "CELL" : "VOICE"}:${p.replace(/[^\d+]/g, "")}`,
    ),
  );
  parts(c.email).forEach((e) => lines.push(`EMAIL;TYPE=INTERNET:${esc(e)}`));
  if (c.tags.trim())
    lines.push(`CATEGORIES:${parts(c.tags).map(esc).join(",")}`);
  if (c.notes.trim()) lines.push(`NOTE:${esc(c.notes.trim())}`);
  lines.push("END:VCARD");
  return lines.join("\r\n") + "\r\n";
}

const LATIN: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
  ә: "a",
  ғ: "g",
  қ: "q",
  ң: "n",
  ө: "o",
  ұ: "u",
  ү: "u",
  һ: "h",
  і: "i",
};

/** The file name a downloaded card gets. Latin letters only: some browsers drop a Cyrillic name
    and save the file as "download", which the phone then does not open as a contact. The name
    inside the card stays as typed. */
export function vcardName(s: string) {
  const latin = [...s]
    .map((ch) => {
      const l = LATIN[ch.toLowerCase()];
      if (l === undefined) return ch;
      return ch === ch.toLowerCase()
        ? l
        : l.charAt(0).toUpperCase() + l.slice(1);
    })
    .join("")
    .replace(/[^A-Za-z0-9 ._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${latin || "contact"}.vcf`;
}
