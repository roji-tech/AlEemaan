// Snapshots of a saved draft (task 0169, the maintainer: "save snapshots of each saved draft, maybe save new changes?"). Every save that changes a mark keeps what the mark was
// then, next to the audit row of that save, so the history shows what each save said and what it changed. Pure: no database here, so the rules are tested without one.

export type SnapshotPart = { name: string; max: number; score: number };
export type DraftSnapshot = { parts: SnapshotPart[]; exam: number; examMax: number; total: number; maxScore: number; grade: string };

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/// What is kept of a result: its parts, exam, total and grade. Read from the stored JSON, so a malformed row gives an empty snapshot and never throws.
export function snapshotOf(content: {
  componentScores: unknown;
  examScore: unknown;
  examMax: unknown;
  total: unknown;
  maxScore: unknown;
  gradeLetter: string;
}): DraftSnapshot {
  const raw = Array.isArray(content.componentScores) ? content.componentScores : [];
  return {
    parts: raw.map((p) => {
      const part = (p ?? {}) as Record<string, unknown>;
      return { name: String(part.name ?? ""), max: num(part.max), score: num(part.score) };
    }),
    exam: num(content.examScore),
    examMax: num(content.examMax),
    total: num(content.total),
    maxScore: num(content.maxScore),
    grade: content.gradeLetter,
  };
}

/// Reads a snapshot back from the audit row's JSON; anything that is not one gives null.
export function readSnapshot(value: unknown): DraftSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.parts) || typeof v.total !== "number") return null;
  return snapshotOf({
    componentScores: v.parts,
    examScore: v.exam,
    examMax: v.examMax,
    total: v.total,
    maxScore: v.maxScore,
    gradeLetter: typeof v.grade === "string" ? v.grade : "",
  });
}

const show = (n: number): string => String(Math.round(n * 100) / 100);

/// The lines for one save: each part and the exam as "Name 8 of 10", and for a change "Name 8 → 9 of 10"; the total last. A part that did not change is not repeated in a change, so
/// "what this save changed" is short.
export function snapshotLines(after: DraftSnapshot, before: DraftSnapshot | null): string[] {
  const lines: string[] = [];
  const entries: { name: string; max: number; score: number; was: number | null }[] = [
    ...after.parts.map((p) => ({ ...p, was: before?.parts.find((b) => b.name === p.name)?.score ?? null })),
    { name: "Exam", max: after.examMax, score: after.exam, was: before ? before.exam : null },
  ];
  for (const e of entries) {
    if (before && e.was !== null && e.was === e.score) continue;
    lines.push(
      e.was !== null && before
        ? `${e.name} ${show(e.was)} → ${show(e.score)} of ${show(e.max)}`
        : `${e.name} ${show(e.score)} of ${show(e.max)}`,
    );
  }
  lines.push(
    before && before.total !== after.total
      ? `Total ${show(before.total)} → ${show(after.total)} of ${show(after.maxScore)}, grade ${after.grade}`
      : `Total ${show(after.total)} of ${show(after.maxScore)}, grade ${after.grade}`,
  );
  return lines;
}
