import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { rowAction, signInThroughUi, openRowActions } from "./helpers";

// Task 0180 in a real browser: a superadmin makes someone an administrator of two branches while they stay a teacher in a third, and that person's screens follow the branch.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function sound(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), what).toBeLessThanOrEqual(
    1,
  );
}

test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("administrator in two branches, teacher in a third: set in one window, and each screen follows the branch", async ({ page }) => {
  const [a, b, c] = await db.branch.findMany({ orderBy: { name: "asc" }, take: 3 });
  const boss = await createUser({ name: "Head Boss", superAdmin: true });
  await db.membership.create({ data: { userId: boss.id, branchId: a.id, role: Role.ADMIN } });
  const person = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: person.id, branchId: c.id, role: Role.TEACHING_STAFF } });

  await signInThroughUi(page, boss);
  await page.goto("/users");
  // The whole list shows without scrolling: it used to stop short and hide History.
  await openRowActions(page, "Tola Ade");
  const menu = page.locator("ul", { has: page.getByRole("button", { name: "Standing history of Tola Ade" }) }).last();
  expect(await menu.evaluate((ul) => ul.scrollHeight - ul.clientHeight)).toBeLessThanOrEqual(0);
  await rowAction(page, "Branches and roles for Tola Ade");
  const dialog = page.getByRole("dialog", { name: "Branches and roles for Tola Ade" });
  await expect(dialog.getByLabel(c.name)).toHaveValue("TEACHING_STAFF");
  await dialog.getByLabel(a.name).selectOption("ADMIN");
  await dialog.getByLabel(b.name).selectOption("ADMIN");
  await expect(dialog).toContainText("2 changes");
  await sound(page, "the branches and roles window");
  await dialog.getByLabel("Your password").fill(boss.password);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved for Tola Ade.", { exact: false })).toBeVisible();
  expect(await db.membership.count({ where: { userId: person.id, role: Role.ADMIN } })).toBe(2);

  await page.context().clearCookies();
  await signInThroughUi(page, person);
  const elsewhere = page.getByRole("region", { name: "Also in" });
  await expect(elsewhere).toContainText(c.name);
  await expect(elsewhere).toContainText("Teaching staff");
  await sound(page, "the overview of a mixed person");

  // the timetable offers editing in a branch they administer and not in the one where they teach
  await page.goto("/timetable");
  const showing = page.getByTestId("current-branch");
  const schedule = page.getByRole("button", { name: "+ Schedule Period" });
  await expect(showing).toHaveText(a.name);
  await expect(schedule).toBeVisible();
  await page.getByRole("button", { name: "Switch branch" }).click();
  await page.getByRole("list", { name: "Branches" }).getByRole("button", { name: c.name }).click();
  await expect(showing).toHaveText(c.name);
  await expect(page.getByText("No periods scheduled").first()).toBeVisible();
  await expect(schedule).toHaveCount(0);

  // finance offers the branches they administer, and only those
  await page.goto("/finance");
  await page.getByRole("button", { name: "Switch branch" }).click();
  const offered = page.getByRole("list", { name: "Branches" }).getByRole("button");
  await expect(offered).toHaveCount(2);
  expect((await offered.allTextContents()).sort()).toEqual([a.name, b.name].sort()); // which branches, in whatever order the screen lists them
});
