import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { resultsWorld } from "../support/results-world";
import { setTheme } from "../support/theme";
import { signInThroughUi } from "./helpers";

// "Needs attention" on the overview (task 0199): what is waiting, each line opening the screen that clears it. Desktop and phone, both themes. The registers line depends on the day
// of the week (the screens cannot be told another day), so the branch is given all seven as school days (task 0200).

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

test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase();
});

const attention = (page: Page) => page.getByRole("region", { name: "Needs attention" });

/// A submitted result sheet, a guardian suggestion and an overdue invoice in the home branch.
async function somethingWaiting() {
  const home = await seedInstance();
  const teacher = await createUser({ role: Role.TEACHING_STAFF, name: "Tunde Teacher" });
  const w = await resultsWorld(home.id);
  await db.settingValue.create({ data: { scope: "BRANCH", branchId: home.id, key: "calendar.schoolDays", value: [1, 2, 3, 4, 5, 6, 7] } });
  await db.result.create({
    data: {
      branchId: home.id,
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
      status: "SUBMITTED",
      submittedAt: new Date(),
      submittedByUserId: teacher.id,
    },
  });
  await db.guardianSuggestion.create({
    data: { branchId: home.id, requestedById: teacher.id, name: "Maryam Bello", phone: "08030000001" },
  });
  await db.invoice.create({
    data: {
      branchId: home.id,
      studentId: w.student.id,
      periodId: w.period.id,
      invoiceNo: "INV-1",
      totalAmount: 2500,
      status: "UNPAID",
      dueDate: new Date("2026-09-15"),
    },
  });
  return { home, w, teacher };
}

test("an administrator sees what is waiting, and each line opens the screen that clears it", async ({ page }) => {
  const { home } = await somethingWaiting();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Branch Admin" });
  await signInThroughUi(page, admin);
  await page.goto("/dashboard");
  const list = attention(page);
  await expect(list.getByText("1 result sheet waiting for approval")).toBeVisible();
  await expect(list.getByText("1 guardian suggestion waiting")).toBeVisible();
  await expect(list.getByText("1 invoice overdue")).toBeVisible();
  await expect(list.getByText("1 class without a register today")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);
  await accessibleInBothThemes(page, "the overview with things waiting");

  await list.getByRole("link", { name: "Review" }).click();
  await expect(page).toHaveURL(new RegExp(`/results\\?tab=review&branch=${home.id}$`));
  await expect(page.getByRole("tab", { name: "Review" })).toHaveAttribute("aria-selected", "true");

  await page.goto("/dashboard");
  await attention(page).getByRole("link", { name: "Decide" }).click();
  await expect(page).toHaveURL(/\/approvals\?tab=suggestions$/);
  await expect(page.getByText("Maryam Bello")).toBeVisible();

  await page.goto("/dashboard");
  await attention(page).getByRole("link", { name: "See fees" }).click();
  await expect(page).toHaveURL(new RegExp(`/finance\\?branch=${home.id}`));
});

test("a teacher is shown the marks of their own subject, and the line opens mark entry", async ({ page }) => {
  const home = await seedInstance();
  const teacher = await createUser({ role: Role.TEACHING_STAFF, name: "Tunde Teacher" });
  const w = await resultsWorld(home.id);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: teacher.id, category: "TEACHING", firstName: "Tunde", lastName: "Teacher" },
  });
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: record.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  await signInThroughUi(page, teacher);
  await page.goto("/dashboard");
  await expect(attention(page).getByText("1 mark still to enter")).toBeVisible();
  await expect(attention(page).getByText(/waiting|overdue/)).toHaveCount(0);
  await accessibleInBothThemes(page, "a teacher's overview");
  await attention(page).getByRole("link", { name: "Enter marks" }).click();
  await expect(page).toHaveURL(new RegExp(`/results\\?tab=enter&branch=${home.id}$`));
});

test("with nothing waiting an administrator is told so, and a member of staff with nothing to do is shown no section", async ({
  page,
  browser,
  baseURL,
}) => {
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, admin);
  await page.goto("/dashboard");
  await expect(attention(page).getByText("Nothing is waiting for you.")).toBeVisible();

  const context = await browser.newContext({ baseURL });
  const theirs = await context.newPage();
  await signInThroughUi(theirs, await createUser({ role: Role.NON_TEACHING_STAFF, name: "Nura Staff" }));
  await theirs.goto("/dashboard");
  await expect(theirs.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(theirs.getByText("Checking what needs your attention…")).toHaveCount(0);
  await expect(theirs.getByRole("heading", { name: "Needs attention" })).toHaveCount(0);
  await context.close();
});

test("beyond six lines the rest are folded away and can be opened", async ({ page }) => {
  const { home, w, teacher } = await somethingWaiting();
  const boss = await createUser({ role: Role.ADMIN, superAdmin: true });
  await db.emailChangeRequest.create({ data: { userId: teacher.id, newEmail: "new.address@test.example", requiredLevel: "ADMIN" } });
  // a second class with no marks, and an approved sheet of the first, make more than six lines
  await resultsWorld(home.id, "second", true);
  await db.result.create({
    data: {
      branchId: home.id,
      studentId: w.student.id,
      subjectId: (await db.subject.create({ data: { branchId: home.id, name: "Arabic" } })).id,
      periodId: w.period.id,
      classArmId: w.arm.id,
      schemeId: w.scheme.id,
      scaleId: w.scale.id,
      componentScores: [{ name: "Test 1", max: 20, score: 15 }],
      examScore: 40,
      examMax: 60,
      caTotal: 15,
      total: 55,
      maxScore: 100,
      gradeLetter: "C",
      gradeRemark: "Credit",
      enteredByUserId: teacher.id,
      status: "APPROVED",
      submittedAt: new Date(),
      submittedByUserId: teacher.id,
      approvedAt: new Date(),
      approvedByUserId: teacher.id,
    },
  });
  await signInThroughUi(page, boss);
  await page.goto("/dashboard");
  const list = attention(page);
  const more = list.getByText(/^Show \d+ more$/);
  await expect(more).toBeVisible();
  const overdue = list.getByText("1 invoice overdue");
  await expect(overdue).toBeHidden(); // money is last, so it is among the folded
  await more.click();
  await expect(overdue).toBeVisible();
});
