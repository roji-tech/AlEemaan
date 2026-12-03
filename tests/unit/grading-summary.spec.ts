import { test, expect } from "@playwright/test";
import { scaleSummary, schemeSummary } from "@/lib/academics/grading-summary";
import type { Grading } from "@/lib/academics/staff-overview";

// Task 0140: the words on the two grading cards of the Results page.

const scheme = {
  name: "School",
  total: 100,
  exam: 70,
  parts: [
    { name: "CA 1", max: 15 },
    { name: "CA 2", max: 15 },
  ],
};
const bands = [
  { min: 0, max: 40, letter: "F", remark: "Fail" },
  { min: 70, max: 100, letter: "A", remark: "Excellent" },
];
const item = (over: Partial<Grading> = {}): Grading => ({
  key: "k",
  branchName: "B",
  classes: [],
  isDefault: true,
  subject: null,
  pending: false,
  scheme,
  bands,
  problem: null,
  ...over,
});

test("one scheme and one scale: what it is out of, its parts, and the first to the last grade", () => {
  const items = [item(), item({ isDefault: false, classes: ["JSS 1"] })]; // the same two, used twice: one of each
  expect(schemeSummary(items)).toEqual({ value: "Out of 100", note: "CA 1 15 · CA 2 15 · Exam 70" });
  expect(scaleSummary(items)).toEqual({ value: "A to F", note: "2 grades" });
});

test("several different ones are counted, and none says so", () => {
  const items = [item(), item({ scheme: { ...scheme, name: "Practical" }, bands: [bands[0]] })];
  expect(schemeSummary(items).value).toBe("2 in use");
  expect(scaleSummary(items).value).toBe("2 in use");
  expect(scaleSummary([item({ bands: [bands[0]] })])).toEqual({ value: "F", note: "1 grade" });
  const empty = [item({ scheme: null, bands: null })];
  expect(schemeSummary(empty).value).toBe("Not set up");
  expect(scaleSummary(empty).value).toBe("Not set up");
});
