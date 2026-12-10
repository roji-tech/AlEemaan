import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { clickAction, fillCredentials, signInButton, signInThroughUi } from "./helpers";
import { resultsWorld } from "../support/results-world";

// Tasks 0148, 0152 and 0153 on screen, desktop and phone, with axe: marking a subject optional, choosing who takes it, the mark sheet, "Not offered" on a preview card, two class
// teachers chosen, and the administrator's notifications bell.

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
  const w = await resultsWorld(branch.id, "opt");
  const second = await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Bola", lastName: "Zubair", gender: "MALE", admissionNo: "OPT/2" },
  });
  await db.studentEnrollment.create({
    data: { branchId: branch.id, studentId: second.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  const french = await db.subject.create({ data: { branchId: branch.id, name: "French" } });
  await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: w.group.id, subjectId: french.id } });
  const admin = await createUser({ name: "Ada Admin", role: Role.ADMIN, superAdmin: false });
  return { branch, w, second, french, admin, label: `${w.group.name} A` };
}

test("an administrator makes a subject optional, chooses its pupils, and the mark sheet and card follow", async ({ page }) => {
  const { branch, w, french, admin, label } = await world();
  await signInThroughUi(page, admin);

  await page.goto(`/academics?tab=classes&branch=${branch.id}`);
  await clickAction(page, `Optional subjects for ${w.group.name}`);
  const dialog = page.getByRole("dialog", { name: `Optional subjects for ${w.group.name}` });
  await dialog.getByRole("switch", { name: "French is optional" }).click();
  await dialog.getByRole("button", { name: "Every pupil" }).click();
  await expect(dialog).toContainText("French is optional now. 2 pupils were ticked.");
  await expect(dialog).toContainText("Optional · 2 pupils chosen");
  await expectAccessible(page, "the optional subjects window");
  expect(await noSideScroll(page)).toBe(true);

  await page.goto(`/my-classes/${w.arm.id}`);
  await page.getByRole("button", { name: "Choose pupils" }).click();
  const chooser = page.getByRole("dialog", { name: "Optional subjects" });
  await expect(chooser).toContainText("2 of 2 take French");
  await chooser.getByRole("checkbox", { name: /Bola Zubair/ }).uncheck();
  await expect(chooser).toContainText("1 of 2 take French");
  await expectAccessible(page, "the pupil chooser");
  expect(await noSideScroll(page)).toBe(true);
  await chooser.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Optional subjects" })).toContainText("1 of 2 pupils");
  await expect(page.getByRole("region", { name: "Subjects", exact: true })).toContainText("Optional · 1 of 2 pupils");

  await page.goto(`/results?branch=${branch.id}&tab=enter&arm=${w.arm.id}&subject=${french.id}`);
  await expect(page.getByText("1 of 2 pupils do not take it and are not listed.")).toBeVisible();
  const grid = page.getByRole("region", { name: "Marks entry" });
  await expect(grid).toContainText(w.student.lastName);
  await expect(grid).not.toContainText("Zubair");
  await expectAccessible(page, "an optional subject's mark sheet");
  expect(await noSideScroll(page)).toBe(true);

  // a French mark for the one who takes it, then the other's card (a preview) names it as not offered, once the branch asks
  await grid.getByLabel(/Test 1$/).fill("15");
  await grid.getByLabel(/Test 2$/).fill("10");
  await grid.getByLabel(/Exam$/).fill("40");
  await page.getByRole("button", { name: "Save drafts" }).click();
  await expect(page.getByText("Saved: 1 added, 0 changed, 0 removed.")).toBeVisible();
  await page.goto(`/results?branch=${branch.id}&tab=templates`);
  const option = page.getByRole("switch", { name: /Print "Not offered"/ });
  await expect(option).not.toBeChecked();
  await option.click();
  await expect(option).toBeChecked();

  await page.goto(`/results?branch=${branch.id}&tab=cards`);
  await page.getByLabel("Class", { exact: true }).selectOption({ label });
  await page.getByLabel("Student").selectOption({ label: "Bola Zubair" });
  await page.getByLabel("Preview with results that are not published yet").check();
  const card = page.getByRole("article");
  await expect(card).toContainText("French");
  await expect(card).toContainText("Not offered");
  await expectAccessible(page, "a card naming a subject not offered");

  // the pupil's own page lists what they take
  await page.goto(`/students/${w.student.id}`);
  await expect(page.getByRole("region", { name: "Subjects", exact: true })).toContainText("French · optional");
  await expectAccessible(page, "a pupil's page with subjects");
  expect(await noSideScroll(page)).toBe(true);
});

test("two class teachers are chosen; a class teacher's new pupil rings the administrator's bell", async ({ page }) => {
  const { branch, w, admin, label } = await world();
  const people = await Promise.all(
    ["Tola", "Sade"].map(async (firstName) => {
      const user = await createUser({ name: `${firstName} Ade` });
      await db.membership.create({ data: { userId: user.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
      await db.staffRecord.create({ data: { branchId: branch.id, userId: user.id, category: "TEACHING", firstName, lastName: "Ade" } });
      return user;
    }),
  );
  await signInThroughUi(page, admin);
  await page.goto(`/academics?tab=classes&branch=${branch.id}`);
  await page.getByRole("button", { name: `Class teacher of ${label}: none yet. Change` }).click();
  const dialog = page.getByRole("dialog", { name: `Class teachers of ${label}` });
  await dialog.getByRole("checkbox", { name: "Tola Ade" }).check();
  await dialog.getByRole("checkbox", { name: "Sade Ade" }).check();
  await dialog.getByLabel("Signs the report cards").selectOption({ label: "Sade Ade" });
  await expectAccessible(page, "choosing two class teachers");
  expect(await noSideScroll(page)).toBe(true);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`${label} has 2 class teachers.`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Class teachers of ${label}: Sade Ade, Tola Ade. Change` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications" })).toBeVisible();

  // the one who does not sign adds a pupil
  await page.context().clearCookies();
  await signInThroughUi(page, people[0]);
  await expect(page.getByRole("button", { name: /^Notifications/ })).toHaveCount(0);
  await page.goto(`/my-classes/${w.arm.id}`);
  await page.getByRole("button", { name: "Add pupil" }).click();
  const add = page.getByRole("dialog", { name: "Add pupil" });
  await add.getByLabel("First name").fill("Zeenah");
  await add.getByLabel("Last name").fill("Yusuf");
  await add.getByText("Female", { exact: true }).click();
  await add.getByRole("button", { name: "Add pupil" }).click();
  await expect(add).toBeHidden();

  // the link in the e-mail, followed while signed out: sign in, and the notifications are already open
  await page.context().clearCookies();
  await page.goto("/dashboard?notices=1");
  await expect(page).toHaveURL(/\/login\?next=/);
  await fillCredentials(page, admin.email, admin.password);
  await signInButton(page).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
  const panel = page.getByRole("region", { name: "Your notifications" });
  await expect(panel).toContainText(`Tola Ade added Zeenah Yusuf to ${label}`);
  await expectAccessible(page, "the notifications panel");
  expect(await noSideScroll(page)).toBe(true);
  await panel.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

  // the narrowest phone: the top bar still fits
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Notifications/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Account menu for/ })).toBeInViewport({ ratio: 1 });
  expect(await noSideScroll(page)).toBe(true);
});
