import { dayNumber } from "@/lib/academics/session-progress";

// "The term ends soon" (task 0155). Pure: today is passed in as the viewer's own calendar day (see `session-progress.ts`), so every rule is tested without a clock.

/// The notice appears when this many days or fewer are left after today.
export const NOTICE_DAYS = 10;

export type EndingTerm = { branch: string; term: string; endDate: string };

const dateText = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/// One line for each term and end date still to come within the notice, soonest first; branches that share both are named together (when `nameBranches`).
export function endingLines(terms: readonly EndingTerm[], today: number, nameBranches: boolean): string[] {
  const lines = new Map<string, { term: string; endDate: string; left: number; branches: string[] }>();
  for (const t of terms) {
    const left = dayNumber(t.endDate) - today;
    if (left < 0 || left > NOTICE_DAYS) continue;
    const key = `${left}|${t.term}`;
    const line = lines.get(key) ?? { term: t.term, endDate: t.endDate, left, branches: [] };
    line.branches.push(t.branch);
    lines.set(key, line);
  }
  return [...lines.values()]
    .sort((a, b) => a.left - b.left || a.term.localeCompare(b.term))
    .map(({ term, endDate, left, branches }) => {
      const when = left === 0 ? "today" : left === 1 ? "tomorrow" : `in ${left} days`;
      return `${nameBranches ? `${branches.join(", ")}: ` : ""}${term} ends ${when} (${dateText(endDate)}).`;
    });
}
