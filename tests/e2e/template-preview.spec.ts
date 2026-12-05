import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";
import { resultsWorld } from "../support/results-world";

// Task 0160 on screen, desktop and phone, with axe: Preview on both template tabs draws the report cards with empty scores.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
/// A tap that lands before the page's scripts run is lost, so the tab is chosen until it takes.
async function openTab(page: Page, branchId: string, name: string) {
  // The address names the branch: a superadmin otherwise lands on the first branch by name.
  await page.goto(`/results?branch=${branchId}`);
  const tab = page.getByRole("tab", { name, exact: true });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("preview one template and all of them, from both tabs, in every layout", async ({ page }) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "pre");
  const layouts = ["DEFAULT", "BASIC", "SENIOR", "ARABIC_PRIMARY"];
  const made = [];
  for (const layoutCode of layouts)
    made.push(await db.resultTemplate.create({ data: { branchId: branch.id, name: `Card ${layoutCode}`, layoutCode } }));
  await db.resultTemplateClass.create({ data: { branchId: branch.id, templateId: made[1].id, classGroupId: w.group.id } });
  await db.schoolResultTemplate.create({
    data: { name: "Whole school", layoutCode: "JUNIOR", definition: { scheme: null, scale: null, groups: [] } },
  });
  await signInThroughUi(page, await createUser({ name: "Sade Super", role: Role.ADMIN }));

  await openTab(page, branch.id, "Templates");
  await page.getByRole("link", { name: "Preview Card BASIC" }).click();
  const card = page.getByRole("article", { name: "Report card for Sample Pupil" });
  await expect(card).toHaveCount(1);
  const row = card.getByRole("row").filter({ hasText: w.subject.name });
  await expect(row.getByRole("cell").nth(0)).toHaveText("100"); // what it is marked out of
  for (const i of [1, 2, 3]) await expect(row.getByRole("cell").nth(i)).toHaveText(""); // CA, exam, total
  await expect(card).not.toContainText(w.student.lastName);
  await expect(page.getByRole("button", { name: "Print" })).toBeEnabled();
  await expectAccessible(page, "a school card preview");
  await page.screenshot({ path: `test-results/preview-card-${page.viewportSize()!.width}.png`, fullPage: true });
  expect(await noSideScroll(page)).toBe(true);

  await page.getByRole("link", { name: "Back to Templates" }).click();
  await page.getByRole("link", { name: "Preview all" }).click();
  for (const layoutCode of layouts)
    await expect(page.getByRole("region", { name: `Card ${layoutCode}`, exact: true }).getByRole("article")).toBeVisible();
  await expectAccessible(page, "all templates previewed");
  expect(await noSideScroll(page)).toBe(true);

  // on paper: marked as a sample, and none of the screen's own controls
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("Sample: not a pupil's report card").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  await openTab(page, branch.id, "School templates");
  await page.getByRole("link", { name: "Preview Whole school" }).click();
  await expect(page.getByRole("region", { name: "Whole school" }).getByRole("article")).toContainText("English Language");
  await expect(page.getByRole("list", { name: "Notes about Whole school" })).toContainText("The subjects are samples.");
  await expectAccessible(page, "a school template preview");
});
