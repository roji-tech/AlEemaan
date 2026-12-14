import "../support/env";
import { test, expect } from "@playwright/test";
import { addChildrenBody, newGuardianBody } from "@/lib/guardians/link-input";
import { childrenBody, type ChosenPupil } from "@/components/guardians/model";

// Task 0185: what Users > Guardians sends to connect pupils to a guardian, checked before the database is asked anything.

const kid = (studentId: string) => ({ studentId });

test("between 1 and 20 pupils, none twice", () => {
  expect(addChildrenBody.safeParse({ children: [] }).success).toBe(false);
  expect(addChildrenBody.safeParse({ children: [kid("a"), kid("b")] }).success).toBe(true);
  expect(addChildrenBody.safeParse({ children: [kid("a"), kid("a")] }).success).toBe(false);
  expect(addChildrenBody.safeParse({ children: Array.from({ length: 20 }, (_, i) => kid(`p${i}`)) }).success).toBe(true);
  expect(addChildrenBody.safeParse({ children: Array.from({ length: 21 }, (_, i) => kid(`p${i}`)) }).success).toBe(false);
});

test("the main contact can only be made, never unmade, and nothing else is accepted", () => {
  expect(addChildrenBody.safeParse({ children: [{ studentId: "a", isMain: true }] }).success).toBe(true);
  expect(addChildrenBody.safeParse({ children: [{ studentId: "a", isMain: false }] }).success).toBe(false);
  expect(addChildrenBody.safeParse({ children: [{ studentId: "a", branchId: "b" }] }).success).toBe(false);
  expect(addChildrenBody.safeParse({ children: [kid("a")], guardianId: "g" }).success).toBe(false);
});

test("a new guardian needs a name, a phone or an e-mail, and a pupil", () => {
  const children = [kid("a")];
  expect(newGuardianBody.safeParse({ name: "Mrs Bello", phone: "08030001111", children }).success).toBe(true);
  expect(newGuardianBody.safeParse({ name: "Mrs Bello", email: "b@example.com", children }).success).toBe(true);
  expect(newGuardianBody.safeParse({ name: "Mrs Bello", phone: " ", email: "", children }).success).toBe(false);
  expect(newGuardianBody.safeParse({ name: "M", phone: "08030001111", children }).success).toBe(false);
  expect(newGuardianBody.safeParse({ name: "Mrs Bello", phone: "08030001111", children: [] }).success).toBe(false);
});

test("the screen sends only what was said about each pupil", () => {
  const chosen = (id: string, extra: Partial<ChosenPupil>): ChosenPupil => ({
    id,
    name: id,
    admissionNo: id,
    className: null,
    branchName: "Main",
    guardians: [],
    linked: false,
    relationship: "",
    isMain: false,
    ...extra,
  });
  expect(childrenBody([chosen("a", {}), chosen("b", { relationship: "MOTHER", isMain: true })])).toEqual([
    { studentId: "a" },
    { studentId: "b", relationship: "MOTHER", isMain: true },
  ]);
});
