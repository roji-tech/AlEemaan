import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { setTheme } from "../support/theme";
import { signInThroughUi, clickAction } from "./helpers";

// A branch chooses its school days (task 0200): on Academics, Sessions; the break announcement and the timetable follow. Desktop and phone, both themes.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const accessibleInBothThemes = async (page: Page, what: string) => {
  for (const theme of ["dark", "light"]) {
    await setTheme(page, theme);
    const found = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
      found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `${what} (${theme} theme)`,
    ).toEqual([]);
  }
};
const noSidewaysScroll = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);

test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase();
});

async function admin(page: Page) {
  const user = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Branch Admin" });
  await signInThroughUi(page, user);
  return user.branchId!;
}
const storedDays = async (branchId: string) =>
  (await db.settingValue.findFirst({ where: { branchId, key: "calendar.schoolDays" } }))?.value;

test("an administrator chooses the school days, and the break announcement says classes resume on the next of them", async ({ page }) => {
  const branchId = await admin(page);
  await db.academicSession.create({
    data: {
      branchId,
      label: "2026/2027",
      startDate: new Date("2026-09-01"),
      endDate: new Date("2027-07-31"),
      status: "ACTIVE",
      periods: {
        create: [
          {
            branchId,
            kind: "TERM",
            ordinal: 1,
            label: "1st Term",
            startDate: new Date("2026-09-01"),
            endDate: new Date("2026-12-15"),
            isCurrent: true,
          },
        ],
      },
    },
  });
  await page.goto("/academics?tab=sessions");
  await expect(page.getByText("Classes are held Monday to Friday.")).toBeVisible();

  await page.getByRole("button", { name: "Change school days" }).click();
  const dialog = page.getByRole("dialog", { name: "School days" });
  for (const day of ["Monday", "Friday"]) await expect(dialog.getByLabel(day)).toBeChecked();
  for (const day of ["Saturday", "Sunday"]) await expect(dialog.getByLabel(day)).not.toBeChecked();
  await accessibleInBothThemes(page, "the school days form");

  // no day at all cannot be saved
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await dialog.getByLabel(day).uncheck();
  await expect(dialog.getByRole("button", { name: "Save days" })).toBeDisabled();
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) await dialog.getByLabel(day).check();
  await dialog.getByRole("button", { name: "Save days" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Classes are held Monday to Saturday.")).toBeVisible();
  expect(await storedDays(branchId)).toEqual([1, 2, 3, 4, 5, 6]);
  await noSidewaysScroll(page);
  await accessibleInBothThemes(page, "the sessions tab with the school days");

  await clickAction(page, "Add a break to the 1st Term of 2026/2027");
  const form = page.getByRole("dialog").first();
  await form.getByLabel("First day of the break").fill("2026-10-26");
  await form.getByLabel("Last day of the break").fill("2026-10-30");
  await form.getByRole("button", { name: "Add the break" }).click();
  await expect(page.getByRole("dialog").first().getByLabel("Announcement", { exact: true })).toHaveValue(
    /Classes resume on Saturday 31 October 2026\./,
  );
});

test("the timetable shows the branch's school days, and keeps a day that already has a lesson", async ({ page }) => {
  const branchId = await admin(page);
  await page.goto("/timetable");
  await expect(page.getByRole("button", { name: "Add slot on Friday" })).toBeVisible();
  for (const day of ["Saturday", "Sunday"]) await expect(page.getByRole("button", { name: `Add slot on ${day}` })).toHaveCount(0);

  await db.settingValue.create({ data: { scope: "BRANCH", branchId, key: "calendar.schoolDays", value: [6, 7] } });
  await page.reload();
  await expect(page.getByRole("button", { name: "Add slot on Saturday" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add slot on Sunday" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add slot on Monday" })).toHaveCount(0);
  await page.getByRole("button", { name: "Same period, several days" }).click();
  const batch = page.getByRole("dialog");
  await expect(batch.getByRole("checkbox")).toHaveCount(2);
  await expect(batch.getByLabel("Saturday")).toBeVisible();
  await batch.getByRole("button", { name: "Cancel" }).click();

  // a lesson on a day that is not a school day is still shown
  const group = await db.classGroup.create({ data: { branchId, name: "JSS 1" } });
  const arm = await db.classArm.create({ data: { branchId, classGroupId: group.id, name: "A" } });
  const subject = await db.subject.create({ data: { branchId, name: "Mathematics" } });
  const teacher = await db.staffRecord.create({ data: { branchId, firstName: "Amina", lastName: "Bello", category: "TEACHING" } });
  await db.timetableSlot.create({
    data: {
      branchId,
      classArmId: arm.id,
      subjectId: subject.id,
      staffRecordId: teacher.id,
      dayOfWeek: 1,
      startTime: "08:00",
      endTime: "09:00",
    },
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Add slot on Monday" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add slot on Tuesday" })).toHaveCount(0);
  await noSidewaysScroll(page);
});

test("a class keeps its own days, set on the Classes tab, and its timetable follows", async ({ page }) => {
  const branchId = await admin(page);
  for (const name of ["JSS 1", "Weekend Class"]) {
    const group = await db.classGroup.create({ data: { branchId, name } });
    await db.classArm.create({ data: { branchId, classGroupId: group.id, name: "A" } });
  }
  await db.subject.create({ data: { branchId, name: "Mathematics" } }); // the scheduling form needs a subject and a teacher
  await db.staffRecord.create({ data: { branchId, firstName: "Amina", lastName: "Bello", category: "TEACHING" } });
  await page.goto("/academics?tab=classes");
  await clickAction(page, "School days of Weekend Class");
  const dialog = page.getByRole("dialog", { name: "School days of Weekend Class" });
  await expect(dialog.getByLabel("Same as the branch (Monday to Friday)")).toBeChecked(); // until told otherwise
  await dialog.getByLabel("Its own days").check();
  // exact: "Same as the branch (Monday to Friday)" names days too
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await dialog.getByLabel(day, { exact: true }).uncheck();
  await expect(dialog.getByRole("button", { name: "Save days" })).toBeDisabled();
  for (const day of ["Saturday", "Sunday"]) await dialog.getByLabel(day, { exact: true }).check();
  await accessibleInBothThemes(page, "a class's school days form");
  await dialog.getByRole("button", { name: "Save days" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Held on Saturday and Sunday")).toBeVisible();
  expect((await db.classGroup.findFirstOrThrow({ where: { branchId, name: "Weekend Class" } })).schoolDays).toEqual([6, 7]);
  await page.mouse.move(0, 0); // the "saved" message floats over the list's controls for a few seconds, longer while the pointer is on it
  await expect(page.getByText("School days of Weekend Class saved.")).toBeHidden({ timeout: 20_000 });
  await page.evaluate(() => window.scrollTo(0, 0)); // buttons half under the fixed header count as too small to tap
  await noSidewaysScroll(page);
  await accessibleInBothThemes(page, "the classes with a class on its own days");

  // every class: every day any class is held
  await page.goto("/timetable");
  for (const day of ["Monday", "Saturday", "Sunday"]) await expect(page.getByRole("button", { name: `Add slot on ${day}` })).toBeVisible();
  // one class: its days only
  await page.getByLabel("Filter by Class Arm").selectOption({ label: "Weekend Class A" });
  await expect(page.getByRole("button", { name: "Add slot on Saturday" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add slot on Monday" })).toHaveCount(0);
  await page.getByRole("button", { name: "Same period, several days" }).click();
  const batch = page.getByRole("dialog");
  await expect(batch.getByRole("checkbox")).toHaveCount(2); // opens on the class being looked at
  await batch.getByLabel("Class arm").selectOption({ label: "JSS 1 A" });
  await expect(batch.getByRole("checkbox")).toHaveCount(5);
});
