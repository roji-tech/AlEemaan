import "../support/env";
import { test, expect } from "@playwright/test";
import { addChildrenBody } from "@/lib/guardians/link-input";
import { noteFor, relationshipNoteField } from "@/lib/guardians/relationship-note";
import { childrenBody, relationshipLabel, type ChosenPupil } from "@/components/guardians/model";

// Task 0189 D3: what "Other" is, in words. Pure rules.

test("only Other keeps its words; any other relationship, or none, keeps none", () => {
  expect(noteFor("OTHER", "  Uncle ")).toBe("Uncle");
  expect(noteFor("OTHER", "   ")).toBeNull();
  expect(noteFor("OTHER", null)).toBeNull();
  for (const r of ["MOTHER", "FATHER", "GUARDIAN", null, undefined] as const) expect(noteFor(r, "Uncle")).toBeNull();
});

test("the words are 2 to 60 characters, trimmed, or null to clear", () => {
  expect(relationshipNoteField.safeParse("Uncle").success).toBe(true);
  expect(relationshipNoteField.safeParse(null).success).toBe(true);
  expect(relationshipNoteField.safeParse(undefined).success).toBe(true);
  expect(relationshipNoteField.safeParse("U").success).toBe(false);
  expect(relationshipNoteField.safeParse("x".repeat(61)).success).toBe(false);
  expect(relationshipNoteField.parse("  Aunt  ")).toBe("Aunt");
});

test("a pupil's link takes the words, and nothing else new", () => {
  expect(addChildrenBody.safeParse({ children: [{ studentId: "a", relationship: "OTHER", relationshipNote: "Uncle" }] }).success).toBe(
    true,
  );
  expect(addChildrenBody.safeParse({ children: [{ studentId: "a", relationship: "OTHER", relationshipNote: "U" }] }).success).toBe(false);
  expect(addChildrenBody.safeParse({ children: [{ studentId: "a", note: "Uncle" }] }).success).toBe(false);
});

test("the label says Uncle for Other with words, Other without, and the usual word for the rest", () => {
  expect(relationshipLabel("OTHER", "Uncle")).toBe("Uncle");
  expect(relationshipLabel("OTHER", null)).toBe("Other");
  expect(relationshipLabel("MOTHER", "Uncle")).toBe("Mother");
  expect(relationshipLabel(null, null)).toBeNull();
});

test("the screen sends the words only with Other, trimmed", () => {
  const chosen = (relationship: ChosenPupil["relationship"], relationshipNote: string): ChosenPupil => ({
    id: "p",
    name: "p",
    admissionNo: "p",
    className: null,
    branchName: "Main",
    guardians: [],
    linked: false,
    relationship,
    relationshipNote,
    isMain: false,
  });
  expect(childrenBody([chosen("OTHER", " Uncle ")])).toEqual([{ studentId: "p", relationship: "OTHER", relationshipNote: "Uncle" }]);
  expect(childrenBody([chosen("OTHER", "  ")])).toEqual([{ studentId: "p", relationship: "OTHER" }]);
  expect(childrenBody([chosen("MOTHER", "Uncle")])).toEqual([{ studentId: "p", relationship: "MOTHER" }]);
});
