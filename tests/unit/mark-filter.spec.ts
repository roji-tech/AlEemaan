import { test, expect } from "@playwright/test";
import { markGroup, showsPupil } from "../../src/lib/academics/mark-filter";

const amina = { name: "Amina Yusuf Bello", admissionNo: "2026/0042", status: null as string | null };

test("a pupil is found by words of the name in any order and case, or by the admission number", () => {
  for (const query of ["", "  ", "amina", "BELLO ami", "2026/0042", "0042", "yus 004"])
    expect(showsPupil(amina, query, "all"), query).toBe(true);
  for (const query of ["amira", "amina 0043"]) expect(showsPupil(amina, query, "all"), query).toBe(false);
});

test("the status filter goes by the saved result", () => {
  expect([null, "DRAFT", "SUBMITTED", "APPROVED", "PUBLISHED", "LOCKED"].map(markGroup)).toEqual([
    "none",
    "draft",
    "submitted",
    "approved",
    "approved",
    "approved",
  ]);
  expect(showsPupil(amina, "", "none")).toBe(true);
  expect(showsPupil(amina, "", "draft")).toBe(false);
  expect(showsPupil({ ...amina, status: "PUBLISHED" }, "amina", "approved")).toBe(true);
});
