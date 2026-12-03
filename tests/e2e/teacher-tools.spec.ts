import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";
import { resultsWorld } from "../support/results-world";

// Tasks 0149 and 0151 on screen, desktop and phone, with axe: a class teacher adds a pupil from the class page, and a branch administrator's own settings page.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

async function world() {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "add");
  const user = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: user.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
  const record = await db.staffRecord.create({
    data: { branchId: branch.id, userId: user.id, category: "TEACHING", firstName: "Tola", lastName: "Ade" },
  });
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: record.id } });
  return { branch, w, user, label: `${w.group.name} A` };
}

test("a class teacher adds a pupil from the class page, with a namesake confirmed; the switch takes the button away", async ({ page }) => {
  const { branch, w, user, label } = await world();
  await signInThroughUi(page, user);
  await page.goto(`/my-classes/${w.arm.id}`);

  await page.getByRole("button", { name: "Add pupil" }).click();
  const dialog = page.getByRole("dialog", { name: "Add pupil" });
  await expect(dialog).toContainText(`A new pupil of ${label}.`);
  await dialog.getByRole("button", { name: "Add pupil" }).click();
  await expect(dialog).toContainText("Check the marked fields.");
  await dialog.getByLabel("First name").fill("Zeenah");
  await dialog.getByLabel("Last name").fill("Yusuf");
  await dialog.getByText("Female", { exact: true }).click();
  await expectAccessible(page, "the add pupil dialog");
  expect(await noSideScroll(page)).toBe(true);
  await dialog.getByRole("button", { name: "Add pupil" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(new RegExp(`Zeenah Yusuf added to ${label}\\. Admission number`))).toBeVisible();
  await expect(page.getByRole("region", { name: "Pupils (2)" })).toContainText("Zeenah Yusuf");

  // the same name again: asked about, then added
  await page.getByRole("button", { name: "Add pupil" }).click();
  await dialog.getByLabel("First name").fill("Zeenah");
  await dialog.getByLabel("Last name").fill("Yusuf");
  await dialog.getByText("Female", { exact: true }).click();
  await dialog.getByRole("button", { name: "Add pupil" }).click();
  await expect(dialog).toContainText("already has the same name");
  await dialog.getByRole("button", { name: "Add anyway" }).click();
  await expect(page.getByRole("region", { name: "Pupils (3)" })).toBeVisible();

  await page.goto(`/students?branch=${branch.id}`);
  await expect(page.getByRole("button", { name: "Add pupil" })).toBeVisible();

  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: branch.id, key: "classTeacher.addPupils", value: false, status: "APPROVED" },
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Add pupil" })).toHaveCount(0);
  await page.goto(`/my-classes/${w.arm.id}`);
  await expect(page.getByRole("region", { name: "Pupils (3)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add pupil" })).toHaveCount(0);
});

test("a branch administrator has their own settings page; a superadmin is sent to Settings and a teacher is refused", async ({ page }) => {
  const { branch, user } = await world();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, admin);
  await page.goto("/branch-settings");
  await expect(page.getByRole("heading", { level: 1, name: "Branch settings" })).toBeVisible();
  const add = page.getByRole("switch", { name: "Class teachers add new pupils to their class" });
  await expect(add).toBeChecked();
  await expectAccessible(page, "branch settings, staff access");
  expect(await noSideScroll(page)).toBe(true);
  await add.click();
  await expect(add).not.toBeChecked();
  await expect
    .poll(async () => (await db.settingValue.findFirst({ where: { branchId: branch.id, key: "classTeacher.addPupils" } }))?.value)
    .toBe(false);

  for (const tab of ["Branch details", "Report signatures", "Sign-in access", "Programs", "Discipline"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tabpanel")).not.toContainText("Loading…");
    await expectAccessible(page, `branch settings, ${tab}`);
    expect(await noSideScroll(page), tab).toBe(true);
  }

  await page.context().clearCookies();
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: true }));
  await page.goto("/branch-settings");
  await expect(page).toHaveURL(/\/settings$/);

  await page.context().clearCookies();
  await signInThroughUi(page, user);
  await page.goto("/branch-settings");
  await expect(page.getByText("Only a branch's administrator can change its settings.")).toBeVisible();
});
