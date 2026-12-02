import { expect, test } from "@playwright/test";
import { arabicText } from "@/lib/arabic-text";
import { classEntity } from "@/lib/bulk/classes";
import { splitCsv } from "@/lib/bulk/csv";
import { exportTable, exportValues } from "@/lib/bulk/list-export";
import { pupilEntity } from "@/lib/bulk/pupils";
import { staffEntity } from "@/lib/bulk/staff";
import { subjectCatalogEntity } from "@/lib/bulk/subject-catalog";
import { subjectEntity } from "@/lib/bulk/subjects";
import { mapTable } from "@/lib/bulk/table";
import { validateRows } from "@/lib/bulk/validate";
import { classArabic, sheetNames } from "@/lib/results/arabic-sheet";

// Task 0138: the optional Arabic name. The field rule, the bulk column on every kind that stores one, the export, and what the Arabic report sheet prints.

const read = (entity: Parameters<typeof validateRows>[0], csv: string) => {
  const mapped = mapTable(splitCsv(csv), entity.columns);
  expect(mapped.problems).toEqual([]);
  expect(mapped.warnings).toEqual([]);
  const { verdicts, ok } = validateRows(entity, mapped.rows);
  expect(verdicts.filter((v) => v.problems.length > 0)).toEqual([]);
  return ok.map((r) => r.row as Record<string, unknown>);
};

test("the rule: optional, trimmed, bounded, and no hidden direction characters", () => {
  const parse = (v: unknown) => arabicText.optional().safeParse(v);
  expect(parse(undefined)).toMatchObject({ success: true, data: undefined });
  expect(parse(null)).toMatchObject({ success: true, data: null });
  expect(parse("   ")).toMatchObject({ success: true, data: null });
  expect(parse("  التوحيد  ")).toMatchObject({ success: true, data: "التوحيد" });
  // vowel marks and the joiner are ordinary Arabic
  expect(parse("مُحَمَّد\u200d").success).toBe(true);
  expect(parse("ا".repeat(121)).success).toBe(false);
  for (const hidden of ["\u202e", "\u2067", "\n", "\u0000"]) expect(parse(`ا${hidden}ب`).success, JSON.stringify(hidden)).toBe(false);
});

test("every bulk kind reads the column under 'arabicText' or 'Arabic name', and a file without it imports as before", () => {
  expect(read(subjectCatalogEntity, "Subject,Code,Tags,arabicText\nTheology,,arabic,التوحيد\nSpelling,,,\n")).toEqual([
    { name: "Theology", arabicText: "التوحيد", tags: ["arabic"] },
    { name: "Spelling", tags: [] },
  ]);
  expect(read(subjectEntity, "Subject,Arabic name\nHadith,الحديث\n")[0]).toMatchObject({ arabicText: "الحديث" });
  expect(read(subjectEntity, "Subject\nHadith\n")[0].arabicText).toBeUndefined();
  expect(read(classEntity, "Class,Arabic name\nPrimary 1,الأول الابتدائي\n")[0]).toMatchObject({ arabicText: "الأول الابتدائي" });
  expect(read(classEntity, "Class\nPrimary 1\n")[0].arabicText).toBeUndefined();
  expect(read(pupilEntity, "First name,Last name,Gender,arabicText\nAmina,Yusuf,F,أمينة يوسف\n")[0]).toMatchObject({
    arabicText: "أمينة يوسف",
  });
  expect(read(pupilEntity, "First name,Last name,Gender\nAmina,Yusuf,F\n")[0].arabicText).toBeUndefined();
  expect(read(staffEntity, "Category,First name,Last name,Arabic name\nTeaching,Bala,Musa,بلا موسى\n")[0]).toMatchObject({
    arabicText: "بلا موسى",
  });
  expect(read(staffEntity, "Category,First name,Last name\nTeaching,Bala,Musa\n")[0].arabicText).toBeUndefined();
});

test("an export carries the column, so a file can be corrected and imported again", () => {
  const table = exportTable("subjects", [exportValues.subjects({ name: "Hadith", code: null, arabicText: "الحديث" })]);
  expect(table.headers).toEqual(["Subject", "Code", "Arabic name", "Tags"]);
  expect(table.rows).toEqual([["Hadith", "", "الحديث", ""]]);
  for (const kind of ["pupils", "staff", "classes"] as const) expect(exportTable(kind, []).headers).toContain("Arabic name");
});

test("the sheet prints what the school wrote, and each level's own form where that is the paper's wording", () => {
  // nothing stored: the paper's
  expect(sheetNames("ARABIC_SENIOR", "Theology")).toEqual({ english: "Theology", arabic: "العقيدة" });
  // the primary wording stored once: senior still prints its own, and so for Reading and Literature
  expect(sheetNames("ARABIC_SENIOR", "Theology", "التوحيد").arabic).toBe("العقيدة");
  expect(sheetNames("ARABIC_PRIMARY", "Theology", "التوحيد").arabic).toBe("التوحيد");
  expect(sheetNames("ARABIC_JUNIOR", "Reading", "القراءة").arabic).toBe("المطالعة");
  expect(sheetNames("ARABIC_SENIOR", "Literature", "النصوص والأدب").arabic).toBe("الأدب");
  // the school's own words win
  expect(sheetNames("ARABIC_SENIOR", "Theology", "علم الكلام").arabic).toBe("علم الكلام");
  // a subject the paper does not have, and one whose level does not list it
  expect(sheetNames("ARABIC_PRIMARY", "Mathematics", "الرياضيات")).toEqual({ english: "Mathematics", arabic: "الرياضيات" });
  expect(sheetNames("ARABIC_PRIMARY", "Prosody", "العروض").arabic).toBe("العروض");
  // an English-named subject with nothing stored and not on the sheet: no Arabic
  expect(sheetNames("ARABIC_PRIMARY", "Mathematics", null).arabic).toBe("");
});

test("the class line in Arabic: the class, then the arm when the card shows arms; nothing without a class name in Arabic", () => {
  const cls = { arabicText: "الأول", armArabicText: "أ", arm: "A" };
  expect(classArabic(cls, true)).toBe("الأول أ");
  expect(classArabic(cls, false)).toBe("الأول");
  expect(classArabic({ ...cls, armArabicText: null }, true)).toBe("الأول A");
  // a class used without arms keeps its hidden arm out
  expect(classArabic({ arabicText: "الأول", armArabicText: null, arm: "_" }, true)).toBe("الأول");
  expect(classArabic({ arabicText: null, armArabicText: "أ", arm: "A" }, true)).toBe("");
});
