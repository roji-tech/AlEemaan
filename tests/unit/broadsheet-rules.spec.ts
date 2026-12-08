import "../support/env";
import { test, expect } from "@playwright/test";
import {
  ALL_TERMS_PERIOD,
  broadsheetBannerLabel,
  buildBroadsheetRows,
  formatBroadsheetPercent,
  formatBroadsheetScore,
  paginateBroadsheetRows,
} from "@/lib/academics/broadsheet-rules";
import { REMARK_MAX_LENGTH } from "@/lib/academics/report-card-rules";

test.describe("broadsheet rules", () => {
  const subjects = [
    { id: "ar", name: "Arabic", arabicText: "العربية" },
    { id: "fiqh", name: "Fiqh", arabicText: "الفقه" },
    { id: "quran", name: "Qur'an", arabicText: "القرءان الكريم" },
  ];

  const bands = [
    { min: 0, max: 45, letter: "F" },
    { min: 45, max: 60, letter: "C" },
    { min: 60, max: 75, letter: "B" },
    { min: 75, max: 100, letter: "A" },
  ];

  test("ranks pupils by overall percentage descending with competition ties, keeps zero scores distinct from missing, and computes grades", () => {
    const students = [
      { id: "s1", roll: "10", name: "Aisha Sani", arabicText: null },
      { id: "s2", roll: "8", name: "Shukroh Akanji", arabicText: null },
      { id: "s3", roll: "18", name: "Bilal Dilau", arabicText: null },
      { id: "s4", roll: "20", name: "Hanif Sani", arabicText: null },
      { id: "s5", roll: "99", name: "No Marks", arabicText: null },
    ];
    const marks = [
      { studentId: "s1", subjectId: "ar", periodId: "p1", total: 100, max: 100 },
      { studentId: "s1", subjectId: "fiqh", periodId: "p1", total: 95, max: 100 },
      { studentId: "s1", subjectId: "quran", periodId: "p1", total: 90, max: 100 },

      // s2 and s3 tie on average (80%) and total (160) while s3 skipped quran (optional)
      { studentId: "s2", subjectId: "ar", periodId: "p1", total: 100, max: 100 },
      { studentId: "s2", subjectId: "fiqh", periodId: "p1", total: 60, max: 100 },
      { studentId: "s3", subjectId: "ar", periodId: "p1", total: 90, max: 100 },
      { studentId: "s3", subjectId: "fiqh", periodId: "p1", total: 70, max: 100 },

      // s4 has a zero score on quran, which counts in average (200 / 300 = 66.67%)
      { studentId: "s4", subjectId: "ar", periodId: "p1", total: 100, max: 100 },
      { studentId: "s4", subjectId: "fiqh", periodId: "p1", total: 100, max: 100 },
      { studentId: "s4", subjectId: "quran", periodId: "p1", total: 0, max: 100 },
    ];

    const rows = buildBroadsheetRows(students, subjects, marks, bands);
    expect(rows.map((r) => [r.studentId, r.position, r.total, r.average, r.grade])).toEqual([
      ["s1", 1, 285, 95, "A"],
      ["s3", 2, 160, 80, "A"],
      ["s2", 2, 160, 80, "A"],
      ["s4", 4, 200, 66.67, "B"],
      ["s5", null, null, null, null],
    ]);
    expect(rows[1].scores.quran).toBeNull();
    expect(rows[3].scores.quran).toBe(0);
    expect(formatBroadsheetScore(rows[1].scores.quran)).toBe("—");
    expect(formatBroadsheetScore(rows[3].scores.quran)).toBe("0");
    expect(formatBroadsheetPercent(rows[0].average)).toBe("95%");
    expect(formatBroadsheetPercent(rows[3].average)).toBe("66.67%");
    expect(formatBroadsheetPercent(rows[4].average)).toBe("—");
  });

  test("combines marks across multiple terms in ALL mode", () => {
    const students = [{ id: "s1", roll: "1", name: "Haiba Diane", arabicText: null }];
    const marks = [
      { studentId: "s1", subjectId: "ar", periodId: "p1", total: 90, max: 100 },
      { studentId: "s1", subjectId: "ar", periodId: "p2", total: 80, max: 100 },
      { studentId: "s1", subjectId: "fiqh", periodId: "p1", total: 100, max: 100 },
    ];
    const [row] = buildBroadsheetRows(students, subjects.slice(0, 2), marks, bands);
    expect(row.scores).toEqual({ ar: 170, fiqh: 100 });
    expect(row.total).toBe(270);
    // ar = 170/200 (85%), fiqh = 100/100 (100%) -> average = 92.5%
    expect(row.average).toBe(92.5);
    expect(row.grade).toBe("A");
  });

  test("banner labels, pagination, and remark max length", () => {
    expect(ALL_TERMS_PERIOD).toBe("ALL");
    expect(broadsheetBannerLabel({ label: "1st Term" }, 1, 3)).toBe("1st Term");
    expect(broadsheetBannerLabel(null, 1, 3)).toBe("Completed All 1 Term");
    expect(broadsheetBannerLabel(null, 2, 3)).toBe("Completed All 2 Terms");
    expect(broadsheetBannerLabel(null, 0, 1)).toBe("Combined · 1 Term");

    expect(paginateBroadsheetRows([], 16, 20)).toEqual([[]]);
    const pages = paginateBroadsheetRows(
      Array.from({ length: 40 }, (_, i) => i),
      16,
      20,
    );
    expect(pages.map((p) => p.length)).toEqual([16, 20, 4]);
    expect(REMARK_MAX_LENGTH).toBe(200);
  });
});
