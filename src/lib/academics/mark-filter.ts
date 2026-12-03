// Finding pupils in a mark sheet (task 0147): by name or admission number, and by where their saved result stands. It only chooses which rows are SHOWN: what is typed in a hidden row
// is still there, and still saved. The status is the SAVED one, so a row never vanishes while someone is typing in it.

export const MARK_FILTERS = [
  { value: "all", label: "All pupils" },
  { value: "none", label: "Not entered" },
  { value: "draft", label: "Draft" },
  { value: "submitted", label: "Submitted" },
  { value: "approved", label: "Approved or published" },
] as const;
export type MarkFilter = (typeof MARK_FILTERS)[number]["value"];

export const markGroup = (status: string | null | undefined): Exclude<MarkFilter, "all"> =>
  !status ? "none" : status === "DRAFT" ? "draft" : status === "SUBMITTED" ? "submitted" : "approved";

type Pupil = { name: string; admissionNo: string; status: string | null | undefined };

/// Every word typed must be somewhere in the name or the admission number, in any order and any case.
export function showsPupil(pupil: Pupil, query: string, only: MarkFilter): boolean {
  if (only !== "all" && markGroup(pupil.status) !== only) return false;
  const text = `${pupil.name} ${pupil.admissionNo}`.toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
