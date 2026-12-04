import { test, expect } from "@playwright/test";
import { dayNumber } from "@/lib/academics/session-progress";
import { NOTICE_DAYS, endingLines } from "@/lib/academics/term-ending-rules";

// Task 0155: when the term-ending notice speaks, and what it says. Today is passed in, so no clock is involved.

const today = dayNumber("2026-12-08");
const term = (endDate: string, branch = "Main", label = "1st Term") => ({ branch, term: label, endDate: `${endDate}T00:00:00.000Z` });

test("from ten days before the end to the last day itself, and not a day earlier or later", () => {
  expect(NOTICE_DAYS).toBe(10);
  expect(endingLines([term("2026-12-19")], today, false)).toEqual([]);
  expect(endingLines([term("2026-12-07")], today, false)).toEqual([]);
  expect(endingLines([term("2026-12-18")], today, false)[0]).toMatch(/^1st Term ends in 10 days \(Friday,? 18 December\)\.$/);
  expect(endingLines([term("2026-12-09")], today, false)[0]).toContain("ends tomorrow");
  expect(endingLines([term("2026-12-08")], today, false)[0]).toContain("ends today");
});

test("branches that share a term and a day are one line, named only for someone with more than one branch; soonest first", () => {
  const lines = endingLines([term("2026-12-18", "Main"), term("2026-12-18", "Annex"), term("2026-12-12", "Girls")], today, true);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^Girls: 1st Term ends in 4 days/);
  expect(lines[1]).toMatch(/^Main, Annex: 1st Term ends in 10 days/);
});
