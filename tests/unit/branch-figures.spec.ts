import { test, expect } from "@playwright/test";
import { attendanceDays, byClassOrder, percent } from "@/lib/branches/figures-rules";
import { defaultTermCount } from "@/lib/academics/session-suggest";

const roll = (date: string, status: "PRESENT" | "LATE" | "ABSENT" | "EXCUSED", count: number) => ({
  date: new Date(`${date}T00:00:00Z`),
  status,
  count,
});

test("attendance is present and late over all marked, by day, oldest first", () => {
  expect(
    attendanceDays([
      roll("2026-03-02", "PRESENT", 8),
      roll("2026-03-01", "ABSENT", 1),
      roll("2026-03-02", "LATE", 1),
      roll("2026-03-02", "EXCUSED", 1),
    ]),
  ).toEqual([
    { date: "2026-03-01", present: 0, marked: 1 },
    { date: "2026-03-02", present: 9, marked: 10 },
  ]);
});

test("only the last days with a roll are kept", () => {
  const rows = Array.from({ length: 20 }, (_, i) => roll(`2026-03-${String(i + 1).padStart(2, "0")}`, "PRESENT", 1));
  const days = attendanceDays(rows);
  expect(days).toHaveLength(14);
  expect(days[0].date).toBe("2026-03-07");
});

test("a share of nothing is nothing", () => {
  expect([percent(0, 0), percent(1, 3), percent(3, 3)]).toEqual([0, 33, 100]);
});

test("classes keep the school's order; one it no longer lists goes last", () => {
  const rows = ["Gone", "JSS 2", "JSS 1"].map((label) => ({ label, value: 1 }));
  expect(byClassOrder(rows, ["JSS 1", "JSS 2"]).map((row) => row.label)).toEqual(["JSS 1", "JSS 2", "Gone"]);
});

test("an Arabic branch is offered two terms, whether it is named Arabic or Arabiyyah", () => {
  expect(["Arabiyyah Primary", "Secondary (Arabic)", "General Secondary"].map(defaultTermCount)).toEqual([2, 2, 3]);
});
