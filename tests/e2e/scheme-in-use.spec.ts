import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0158 on screen: a school whose result templates name an ARCHIVED scheme (and grade scale) is told so on Results > Templates and on Academics > Assessment and grading, and Restore there
// brings the scheme back beside the current default. Desktop and phone, axe.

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

test("an archived scheme a result template still uses is warned about on both screens, and Restore fixes it", async ({ page }) => {
  const branch = await seedInstance();
  // An administrator of this branch only, so Results opens on it (a superadmin lands on the first branch by name).
  const sup = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Scheme Boss" });
  const old = await db.assessmentScheme.create({
    data: { branchId: branch.id, name: "Old scheme", totalMax: 100, examMax: 60, archivedAt: new Date() },
  });
  await db.assessmentScheme.create({ data: { branchId: branch.id, name: "Primary scheme", totalMax: 100, examMax: 60 } });
  const scale = await db.gradeScale.create({ data: { branchId: branch.id, name: "Old scale", archivedAt: new Date() } });
  await db.resultTemplate.create({ data: { branchId: branch.id, name: "Basic card", schemeId: old.id, gradeScaleId: scale.id } });
  await signInThroughUi(page, sup);

  await page.goto("/results");
  const tab = page.getByRole("tab", { name: "Templates", exact: true });
  await expect(async () => {
    await tab.click(); // a tap that lands before the page's scripts run is lost
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  const card = page.getByRole("list", { name: "Templates" }).getByRole("listitem").filter({ hasText: "Basic card" });
  await expect(card).toContainText("Old scheme (archived)");
  await expect(card).toContainText("Old scale (archived)");
  await expect(card).toContainText("Marks cannot be entered for classes that rely on the archived marks scheme.");
  await expectAccessible(page, "a result template naming an archived scheme");

  await page.goto(`/academics?tab=grading&branch=${branch.id}`);
  await expect(page.getByRole("button", { name: "New scheme" })).toBeVisible();
  await page.getByLabel("Show archived schemes and grade scales").check();
  const scheme = page.getByRole("listitem").filter({ hasText: "Old scheme" });
  await expect(scheme).toContainText('Archived, but still used by the result template "Basic card"');
  await expect(scheme).toContainText("For the whole branch");
  await expect(scheme).not.toContainText("Branch default");
  await expect(page.getByRole("button", { name: "Delete Old scheme" })).toHaveCount(0);
  await expectAccessible(page, "the archived scheme still in use");

  await page.getByRole("button", { name: "Restore Old scheme" }).click();
  await expect(page.getByText("Old scheme restored. It is not the default: Primary scheme stays the branch default.")).toBeVisible();
  await expect(scheme).toContainText('Used by the result template "Basic card".');
  await expect(scheme).toContainText("Not the branch default");
  expect(await db.assessmentScheme.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ archivedAt: null, hosted: true });
});
