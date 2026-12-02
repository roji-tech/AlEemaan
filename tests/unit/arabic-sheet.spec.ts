import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { ARABIC_LAYOUTS, SHEET_SUBJECTS, arabicKey, bandFor, englishKey, isArabicSheet, sheetNames } from "@/lib/results/arabic-sheet";
import { definitionSchema } from "@/lib/results/school-templates-rules";
import { LAYOUT_CODES } from "@/lib/results/templates-rules";

// Task 0137: the three printed Arabic report sheets. The lists are read off the paper; the same English word is printed differently by level.

test("each level lists as many subjects as its paper sheet: 17, 14 and 18, none twice", () => {
  expect(ARABIC_LAYOUTS.map((l) => SHEET_SUBJECTS[l].length)).toEqual([17, 14, 18]);
  for (const layout of ARABIC_LAYOUTS) {
    const keys = SHEET_SUBJECTS[layout].map(([en]) => englishKey(en));
    expect(new Set(keys).size, layout).toBe(keys.length);
  }
});

test("the layout codes are known to the templates", () => {
  for (const layout of ARABIC_LAYOUTS) expect((LAYOUT_CODES as readonly string[]).includes(layout)).toBe(true);
  expect(isArabicSheet("ARABIC_SENIOR")).toBe(true);
  expect(isArabicSheet("SENIOR")).toBe(false);
  expect(isArabicSheet(undefined)).toBe(false);
});

test("the Arabic name depends on the level where the paper's does", () => {
  const ar = (layout: (typeof ARABIC_LAYOUTS)[number], name: string) => sheetNames(layout, name).arabic;
  expect(ar("ARABIC_PRIMARY", "Theology")).toBe("التوحيد");
  expect(ar("ARABIC_JUNIOR", "Theology")).toBe("التوحيد");
  expect(ar("ARABIC_SENIOR", "Theology")).toBe("العقيدة");
  expect(ar("ARABIC_PRIMARY", "Reading")).toBe("القراءة");
  expect(ar("ARABIC_JUNIOR", "Reading")).toBe("المطالعة");
  expect(ar("ARABIC_JUNIOR", "Literature")).toBe("النصوص والأدب");
  expect(ar("ARABIC_SENIOR", "Literature")).toBe("الأدب");
});

test("a subject is matched however its name is punctuated or shortened", () => {
  const ar = (name: string) => sheetNames("ARABIC_SENIOR", name).arabic;
  for (const name of ["Qur'an Reading", "Quran Reading", "QUR’AN  READING", "qur an reading"]) expect(ar(name), name).toBe("القرآن الكريم");
  expect(ar("Prin. of Quran")).toBe("علوم القرآن");
  expect(ar("Princ. of Hadith")).toBe("مصطلح الحديث");
  expect(ar("Principle of Jurisprudence")).toBe("أصول الفقه");
  expect(ar("Doctrines & Sects")).toBe("المذاهب والفرق");
  expect(ar("Law of Inheritance")).toBe("الفرائض");
});

test("a subject named in Arabic gets the paper's English; one not on the sheet keeps its own name and no Arabic", () => {
  expect(sheetNames("ARABIC_PRIMARY", "القران الكريم")).toEqual({ english: "Qur'an Reading", arabic: "القران الكريم" });
  expect(sheetNames("ARABIC_PRIMARY", "الحَديث")).toEqual({ english: "Hadith", arabic: "الحَديث" });
  expect(sheetNames("ARABIC_PRIMARY", "Mathematics")).toEqual({ english: "Mathematics", arabic: "" });
  expect(arabicKey("قَوَاعِدُ الإمْلَاء")).toBe(arabicKey("قواعد الاملاء"));
});

test("the overall grade is the band the average reaches", () => {
  const legend = [
    { min: 0, letter: "F" },
    { min: 50, letter: "C" },
    { min: 70, letter: "A" },
  ];
  expect([bandFor(0, legend)?.letter, bandFor(49.99, legend)?.letter, bandFor(50, legend)?.letter, bandFor(100, legend)?.letter]).toEqual([
    "F",
    "F",
    "C",
    "A",
  ]);
  expect(bandFor(null, legend)).toBeNull();
  expect(bandFor(80, [])).toBeNull();
});

test("the migration makes the three school templates, each with a valid definition that changes the look only", () => {
  const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261202090000_arabic_report_sheets/migration.sql"), "utf8");
  for (const layout of ARABIC_LAYOUTS) expect(sql).toContain(`'${layout}'`);
  const definitions = [...sql.matchAll(/'(\{"scheme".*?\})'::jsonb/g)].map((m) => JSON.parse(m[1]) as unknown);
  expect(definitions).toHaveLength(3);
  for (const d of definitions) expect(definitionSchema.parse(d)).toEqual({ scheme: null, scale: null, groups: [] });
});
