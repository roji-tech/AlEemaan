import { test, expect } from "@playwright/test";
import { offeredTo, studiedByArm, type SubjectRule } from "../../src/lib/academics/arm-subjects-rules";

// Task 0162: the one rule of which class subjects an arm studies.

const everyArm = (subjectId: string, isOptional = false): SubjectRule => ({ subjectId, isOptional, categories: [] });
const forCategories = (subjectId: string, ...categories: [string, boolean][]): SubjectRule => ({
  subjectId,
  isOptional: false,
  categories: categories.map(([categoryId, isOptional]) => ({ categoryId, isOptional })),
});

test("a subject with no categories is for every arm, with or without a category, required or optional as the class has it", () => {
  for (const category of [null, "science"]) {
    expect(offeredTo(everyArm("maths"), category)).toEqual({ optional: false });
    expect(offeredTo(everyArm("french", true), category)).toEqual({ optional: true });
  }
});

test("a subject set by category is for those arms only, each category saying required or optional; the class's own switch no longer applies", () => {
  const rule = { ...forCategories("economics", ["commercial", false], ["art", true]), isOptional: true };
  expect(offeredTo(rule, "commercial")).toEqual({ optional: false });
  expect(offeredTo(rule, "art")).toEqual({ optional: true });
  expect(offeredTo(rule, "science")).toBeNull();
  expect(offeredTo(rule, null)).toBeNull();
});

test("filtering a class's subjects for an arm keeps their order, and keeps a subject nothing is known about", () => {
  const rules = [everyArm("maths"), forCategories("physics", ["science", false]), forCategories("literature", ["art", false])];
  const ids = ["literature", "maths", "physics", "unknown"];
  expect(studiedByArm(ids, rules, "science")).toEqual(["maths", "physics", "unknown"]);
  expect(studiedByArm(ids, rules, null)).toEqual(["maths", "unknown"]);
  expect(studiedByArm(ids, undefined, null)).toEqual(ids);
});
