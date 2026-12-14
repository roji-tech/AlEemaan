// "Show each CA" on a report card (task 0183): which CA columns a card draws, and what each subject puts in them. Pure, no database, safe for the browser, so the screen card, the plain
// card and the downloadable file cannot disagree.

export type CaPart = { name: string; max: number; score: number };
export type CaColumn = {
  /// The part's name as the scheme spells it (the first spelling met).
  name: string;
  /// What every subject marks this part out of, or null when subjects differ (the heading then says nothing about it).
  max: number | null;
};

/// From this many CA columns the figures are drawn smaller so the sheet still fits (4 or fewer use the usual size).
export const COMPACT_FROM = 5;

const keyOf = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

/// The CA columns of a card: every part name in order of first appearance across the subjects, matched ignoring case and extra spaces. Empty when no subject carries parts, which is how a
/// card without them (a preview, an old result) falls back to the single CA column.
export function caColumns(subjects: readonly { parts?: readonly CaPart[] }[]): CaColumn[] {
  const columns = new Map<string, CaColumn>();
  for (const subject of subjects)
    for (const part of subject.parts ?? []) {
      const key = keyOf(part.name);
      if (!key) continue;
      const seen = columns.get(key);
      if (!seen) columns.set(key, { name: part.name.replace(/\s+/g, " ").trim(), max: part.max });
      else if (seen.max !== part.max) seen.max = null;
    }
  return [...columns.values()];
}

/// The columns to draw: only when the option is exactly true (silence hides it, like the other layout options) and the card has parts to show.
export function columnsToShow(options: { eachCa?: unknown } | undefined, subjects: readonly { parts?: readonly CaPart[] }[]): CaColumn[] {
  return options?.eachCa === true ? caColumns(subjects) : [];
}

/// One subject's figure for a column, or null when the subject has no such part.
export function partFor(subject: { parts?: readonly CaPart[] }, column: CaColumn): CaPart | null {
  const key = keyOf(column.name);
  return subject.parts?.find((p) => keyOf(p.name) === key) ?? null;
}

/// The sum of a column over the subjects that have it, or null when none does.
export function columnSum(subjects: readonly { parts?: readonly CaPart[] }[], column: CaColumn): number | null {
  let sum = 0;
  let any = false;
  for (const subject of subjects) {
    const part = partFor(subject, column);
    if (part) {
      sum += part.score;
      any = true;
    }
  }
  return any ? Math.round(sum * 100) / 100 : null;
}
