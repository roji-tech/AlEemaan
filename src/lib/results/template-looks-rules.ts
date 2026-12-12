import { LAYOUT_OPTION_KEYS } from "@/lib/results/templates-rules";

// Earlier looks of a result template (task 0184): the pure rules that read what a template's look was from its audit rows and put it in words. No database, no clock, safe for the browser.
// Every saved change of a template's look writes an audit row with the look before and the look after (`applyTemplateLayout`), so nothing extra is stored.

/// A template's look: the card (null = the branch's standard layout) and the switches that are set.
export type Look = { layoutCode: string | null; options: Record<string, boolean> };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/// The look in a stored audit value, or null when the value is not a look (a rename, a scheme change and the like carry other fields). Only known switches with a true or false are kept, and
/// a template with no card of its own has no switches.
export function readLook(json: unknown): Look | null {
  if (!isObject(json) || !("layoutCode" in json)) return null;
  const code = json.layoutCode;
  if (code !== null && typeof code !== "string") return null;
  const options: Record<string, boolean> = {};
  if (code !== null && isObject(json.layoutOptions))
    for (const key of LAYOUT_OPTION_KEYS) {
      const value = json.layoutOptions[key];
      if (typeof value === "boolean") options[key] = value;
    }
  return { layoutCode: code, options };
}

/// Two looks are the same when they name the same card and every switch reads the same (a switch left unset reads as off).
export function sameLook(a: Look, b: Look): boolean {
  return a.layoutCode === b.layoutCode && LAYOUT_OPTION_KEYS.every((k) => (a.options[k] === true) === (b.options[k] === true));
}

export type EarlierLook = { look: Look; replacedAt: string; by: string };

/// The looks the template had before, newest first: from audit rows (newest first) that carry a look before and after, leaving out the present look and any look already listed.
export function earlierLooks(
  current: Look,
  rows: readonly { at: Date | string; by: string; before: unknown; after: unknown }[],
  limit = 20,
): EarlierLook[] {
  const out: EarlierLook[] = [];
  for (const row of rows) {
    const before = readLook(row.before);
    if (!before || !readLook(row.after)) continue;
    if (sameLook(before, current) || out.some((o) => sameLook(o.look, before))) continue;
    out.push({ look: before, replacedAt: new Date(row.at).toISOString(), by: row.by });
    if (out.length >= limit) break;
  }
  return out;
}

const SWITCH_WORDS: Record<(typeof LAYOUT_OPTION_KEYS)[number], string> = {
  logo: "school logo",
  signatureLine: "signature line",
  nextTermDate: "next-term date",
  classArm: "class arm",
  verifyLinks: "verify links",
  eachCa: "each CA",
};

/// A look in words: "Basic card, with school logo, each CA".
export function lookWords(look: Look, cardName: (code: string) => string): string {
  if (look.layoutCode === null) return "The branch's standard layout";
  const on = LAYOUT_OPTION_KEYS.filter((k) => look.options[k] === true).map((k) => SWITCH_WORDS[k]);
  return `${cardName(look.layoutCode)}${on.length ? `, with ${on.join(", ")}` : ", with no switches on"}`;
}
