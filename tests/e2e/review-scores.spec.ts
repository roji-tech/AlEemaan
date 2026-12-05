import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { resultsWorld } from "../support/results-world";
import { signInThroughUi } from "./helpers";

// Task 0161 on screen: Results > Review says who entered a sheet and when, and View scores opens the saved marks. Branch and Term share a row where there is room. Desktop and phone, axe.

async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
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

for (const theme of ["dark", "light"] as const) {
  test(`a reviewer sees who entered a sheet and opens its scores (${theme} theme)`, async ({ page, baseURL }) => {
    if (theme === "light") await page.context().addCookies([{ name: "theme", value: "light", url: baseURL! }]);
    const branch = await seedInstance();
    const w = await resultsWorld(branch.id, "RV");
    const teacher = await createUser({ role: Role.TEACHING_STAFF, name: "Tola Teacher" });
    await db.result.create({
      data: {
        branchId: branch.id,
        studentId: w.student.id,
        subjectId: w.subject.id,
        periodId: w.period.id,
        classArmId: w.arm.id,
        schemeId: w.scheme.id,
        scaleId: w.scale.id,
        componentScores: [
          { name: "Test 1", max: 20, score: 15 },
          { name: "Test 2", max: 20, score: 10 },
        ],
        examScore: 40,
        examMax: 60,
        caTotal: 25,
        total: 65,
        maxScore: 100,
        gradeLetter: "C",
        gradeRemark: "Credit",
        enteredByUserId: teacher.id,
      },
    });
    const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Ada Admin" });
    await signInThroughUi(page, admin);
    await page.goto("/results?tab=review");

    const pair = `${w.group.name} A · ${w.subject.name}`;
    await expect(page.getByText(/^Marks entered by Tola Teacher · last changed /)).toBeVisible();
    await expect(page.getByLabel("Term")).toBeVisible();
    await expectAccessible(page, `the review queue (${theme})`);

    await page.getByRole("button", { name: `View scores for ${w.group.name} A ${w.subject.name}` }).click();
    const dialog = page.getByRole("dialog", { name: `Scores: ${pair}` });
    await expect(dialog.getByRole("columnheader", { name: "Test 1 /20" })).toBeVisible();
    const row = dialog.getByRole("row").filter({ hasText: w.student.lastName });
    await expect(row.getByRole("cell")).toHaveText(["15", "10", "40", "65", "C", "Draft"]);
    await expect(dialog).toContainText("Marks entered by Tola Teacher");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expectAccessible(page, `the scores of a sheet (${theme})`);
    await page.screenshot({ path: `test-results/review-scores-${theme}-${page.viewportSize()!.width}.png` });
    await dialog.getByRole("button", { name: "Close" }).last().click();
    await expect(dialog).toBeHidden();
  });
}
