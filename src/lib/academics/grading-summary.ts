import type { Grading } from "@/lib/academics/staff-overview";

// The words on the two grading cards of the Results page (task 0140). Client-safe: it only reads what the grading route already returned.

export type GradingSummary = { value: string; note: string };

const fmt = (n: number) => String(Math.round(n * 100) / 100);
/// The different ones among these: the same scheme or scale used by several classes counts once.
const distinct = <T>(list: T[]) => [...new Map(list.map((x) => [JSON.stringify(x), x])).values()];

export function schemeSummary(items: readonly Grading[]): GradingSummary {
  const schemes = distinct(items.flatMap((g) => (g.scheme ? [g.scheme] : [])));
  if (schemes.length === 0) return { value: "Not set up", note: "No assessment scheme yet" };
  if (schemes.length > 1) return { value: `${schemes.length} in use`, note: "They differ by class or subject" };
  const [s] = schemes;
  return {
    value: `Out of ${fmt(s.total)}`,
    note: [...s.parts, { name: "Exam", max: s.exam }].map((p) => `${p.name} ${fmt(p.max)}`).join(" · "),
  };
}

export function scaleSummary(items: readonly Grading[]): GradingSummary {
  const scales = distinct(items.flatMap((g) => (g.bands && g.bands.length > 0 ? [g.bands] : [])));
  if (scales.length === 0) return { value: "Not set up", note: "No grade scale yet" };
  if (scales.length > 1) return { value: `${scales.length} in use`, note: "They differ by class" };
  const bands = [...scales[0]].sort((a, b) => b.min - a.min);
  return {
    value: bands.length === 1 ? bands[0].letter : `${bands[0].letter} to ${bands[bands.length - 1].letter}`,
    note: `${bands.length} ${bands.length === 1 ? "grade" : "grades"}`,
  };
}
