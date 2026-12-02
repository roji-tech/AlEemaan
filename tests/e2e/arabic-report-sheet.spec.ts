import "../support/env";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { resultsWorld } from "../support/results-world";
import { resultFootprint } from "../support/result-footprint";
import { signInThroughUi } from "./helpers";

// Task 0137 on screen: a class placed in an Arabic report sheet template prints the school's bilingual sheet: letterhead, the level line, subjects numbered with their Arabic names read right to
// left, attendance, grand total, percentage, overall grade and the signatures. Desktop and phone, axe; the print view fits one A4 page with the primary sheet's 17 subjects.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

const SUBJECTS = [
  "Qur'an Reading",
  "Theology",
  "Spelling",
  "Arabic Vocabularies",
  "Arabic",
  "Islamic Law",
  "Rhymes",
  "Hadith",
  "Grammar",
  "Prophetic History",
  "Arabic Expression",
  "Reading",
  "Etymology",
  "Dictation",
  "Arabic Conversation",
  "Arabic Writing",
  "Jurisprudence",
];

test("the primary sheet: bilingual, read right to left, with the paper's rows, and it prints on one A4 page", async ({
  page,
}, testInfo) => {
  const branch = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Sheet Admin" });
  const w = await resultsWorld(branch.id);
  const template = await db.resultTemplate.create({ data: { branchId: branch.id, name: "Arabic primary", layoutCode: "ARABIC_PRIMARY" } });
  await db.resultTemplateClass.create({ data: { branchId: branch.id, templateId: template.id, classGroupId: w.group.id } });

  // Task 0138: the school's own Arabic names, printed on their lines.
  await db.studentRecord.update({ where: { id: w.student.id }, data: { arabicText: "أمينة يوسف" } });
  await db.classGroup.update({ where: { id: w.group.id }, data: { arabicText: "الأول الابتدائي" } });
  await db.academicSession.update({ where: { id: w.session.id }, data: { arabicText: "١٤٤٧ - ١٤٤٨" } });
  const by = (await db.user.findFirstOrThrow()).id;
  for (const [i, name] of SUBJECTS.entries()) {
    const subject = await db.subject.create({ data: { branchId: branch.id, name } });
    await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: w.group.id, subjectId: subject.id, sortOrder: i } });
    await db.result.create({
      data: {
        branchId: branch.id,
        studentId: w.student.id,
        subjectId: subject.id,
        periodId: w.period.id,
        classArmId: w.arm.id,
        schemeId: w.scheme.id,
        scaleId: w.scale.id,
        componentScores: [{ name: "Test 1", max: 20, score: 10 }],
        examScore: 50,
        examMax: 60,
        caTotal: 10,
        total: 60,
        maxScore: 100,
        gradeLetter: "C",
        gradeRemark: "Credit",
        enteredByUserId: by,
        ...resultFootprint("DRAFT", by),
      },
    });
  }

  await signInThroughUi(page, admin);
  await page.goto("/results");
  const tab = page.getByRole("tab", { name: "Report cards", exact: true });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await page.getByRole("switch", { name: "Preview with results that are not published yet" }).check();
  await page.getByLabel("Class").selectOption({ label: `${w.group.name} A` });
  await page.getByLabel("Student").selectOption({ label: `${w.student.firstName} ${w.student.lastName}` });
  const card = page.getByRole("article", { name: `Report card for ${w.student.firstName} ${w.student.lastName}` });
  await expect(card).toHaveAttribute("data-report-template", "ARABIC_PRIMARY");

  await expect(card.getByText("School of Science and Arabic Studies")).toBeVisible();
  await expect(card.getByText("مدرسة الإيمان")).toBeVisible();
  await expect(card.getByText("Primary school level")).toBeVisible();
  await expect(card.getByText("المرحلة الابتدائية")).toBeVisible();
  await expect(card.getByText(w.student.admissionNo)).toBeVisible();
  for (const written of ["أمينة يوسف", "الأول الابتدائي", "١٤٤٧ - ١٤٤٨"]) await expect(card.getByText(written)).toBeVisible();

  const table = card.getByRole("table", { name: "Subjects, marks and grades" });
  await expect(table).toHaveAttribute("dir", "rtl");
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(SUBJECTS.length + 3); // attendance, grand total, percentage
  await expect(rows.nth(0)).toContainText("Qur'an Reading");
  await expect(rows.nth(0)).toContainText("القرآن الكريم");
  await expect(rows.nth(1)).toContainText("التوحيد");
  await expect(rows.nth(SUBJECTS.length)).toContainText("المواظبة");
  await expect(rows.nth(SUBJECTS.length + 1)).toContainText("المجموع الكلي");
  await expect(rows.nth(SUBJECTS.length + 1)).toContainText("1020 / 1700");
  await expect(rows.nth(SUBJECTS.length + 2)).toContainText("النسبة المئوية");
  await expect(rows.nth(SUBJECTS.length + 2)).toContainText("60%");
  // read right to left: the number column is to the right of the remark column
  const first = rows.nth(0).locator("td, th");
  const numberBox = (await first.nth(0).boundingBox())!;
  const remarkBox = (await first.nth(4).boundingBox())!;
  expect(numberBox.x).toBeGreaterThan(remarkBox.x);
  await expect(card.getByText("C · Credit")).toBeVisible(); // overall grade
  await expect(card.getByText("توقيع المدير")).toBeVisible();
  // nothing is cut off sideways, on a phone too: the table is no wider than the sheet, and the subject column is on screen
  const overflow = await card.evaluate((el) => {
    const t = el.querySelector("table")!;
    return { table: t.scrollWidth, sheet: el.clientWidth };
  });
  expect(overflow.table).toBeLessThanOrEqual(overflow.sheet);
  const viewport = page.viewportSize()!;
  const subjectBox = (await first.nth(1).boundingBox())!;
  expect(subjectBox.x + subjectBox.width).toBeLessThanOrEqual(viewport.width + 1);
  await expectAccessible(page, "the Arabic report sheet");
  await card.screenshot({ path: testInfo.outputPath("sheet-screen.png") });

  // on paper: one A4 page (794 x 1123 CSS px at 96 dpi)
  if (testInfo.project.name === "e2e-desktop") {
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.emulateMedia({ media: "print" });
    const height = await card.evaluate((el) => el.getBoundingClientRect().height);
    await card.screenshot({ path: testInfo.outputPath("sheet-print.png") });
    expect(height, "the sheet fits one A4 page").toBeLessThanOrEqual(1080);
  }
});
