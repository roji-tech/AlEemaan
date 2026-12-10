// What the class-category screens share (task 0162). Presentation only: the API decides who may change what.

export type Category = {
  id: string;
  name: string;
  arabicText: string | null;
  colour: string;
  minSubjects: number | null;
  maxSubjects: number | null;
  archivedAt: string | null;
  arms: number;
  subjects: number;
};

/// The colours a category may have: keys of the interface palette (components/ui/tone.ts), with plain names for the person choosing.
export const CATEGORY_COLOURS = [
  { value: "brand", label: "Green" },
  { value: "info", label: "Blue" },
  { value: "ok", label: "Teal" },
  { value: "warn", label: "Amber" },
  { value: "danger", label: "Red" },
  { value: "neutral", label: "Grey" },
] as const;

export type CategoryTone = (typeof CATEGORY_COLOURS)[number]["value"];
export const toneOf = (colour: string): CategoryTone =>
  CATEGORY_COLOURS.some((c) => c.value === colour) ? (colour as CategoryTone) : "brand";

/// "3 to 5 subjects", "at least 3", "at most 5", or "" for no limit.
export function limitsText(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return min === max ? `exactly ${min} subjects` : `${min} to ${max} subjects`;
  if (min !== null) return `at least ${min} subjects`;
  if (max !== null) return `at most ${max} subjects`;
  return "";
}
