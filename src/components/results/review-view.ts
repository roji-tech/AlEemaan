// The Review queue's search, status filter and grouping (task 0168). Pure, so the rules are tested without a browser.

export type ReviewRow = {
  classArmId: string;
  armName: string;
  subjectId: string;
  subjectName: string;
  counts: Record<string, number>;
  /// Who submitted the results, and when (each person's latest time); used only to put the queue in submission order.
  submitted?: { at: string }[];
};

/// "order" is the flat list, the one that has waited longest first; "class" and "subject" fold it into groups.
export type GroupBy = "order" | "class" | "subject";

/// Text matches the class or the subject name, ignoring case and extra spaces; a status keeps only the rows that have at least one result in it.
export function filterQueue<T extends ReviewRow>(rows: T[], text: string, status: string): T[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (status && !(r.counts[status] > 0)) return false;
    const hay = `${r.armName} ${r.subjectName}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export type ReviewGroup<T> = { key: string; title: string; rows: T[]; counts: Record<string, number> };

const naturally = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/// Class → its subjects, or subject → its classes. Groups and the rows inside them are in natural order ("JSS 2" before "JSS 10"); each group carries the sum of its rows' counts.
export function groupQueue<T extends ReviewRow>(rows: T[], by: Exclude<GroupBy, "order">): ReviewGroup<T>[] {
  const groups = new Map<string, ReviewGroup<T>>();
  for (const r of rows) {
    const key = by === "class" ? r.classArmId : r.subjectId;
    const title = by === "class" ? r.armName : r.subjectName;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, title, rows: [], counts: {} }));
    g.rows.push(r);
    for (const [status, n] of Object.entries(r.counts)) g.counts[status] = (g.counts[status] ?? 0) + n;
  }
  const inner = (r: T) => (by === "class" ? r.subjectName : r.armName);
  return [...groups.values()]
    .sort((a, b) => naturally.compare(a.title, b.title))
    .map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => naturally.compare(inner(a), inner(b))) }));
}

/// Submission order: the group that was submitted first comes first (it has waited longest). A group with nothing submitted yet (only drafts) comes last; ties keep natural class, then subject, order.
export function orderBySubmission<T extends ReviewRow>(rows: T[]): T[] {
  const first = (r: T) => {
    const times = (r.submitted ?? []).map((w) => Date.parse(w.at)).filter((t) => Number.isFinite(t));
    return times.length ? Math.min(...times) : Number.POSITIVE_INFINITY;
  };
  return [...rows].sort((a, b) => {
    const ta = first(a);
    const tb = first(b);
    if (ta !== tb) return ta < tb ? -1 : 1;
    return naturally.compare(a.armName, b.armName) || naturally.compare(a.subjectName, b.subjectName);
  });
}
