import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { currentTheme, setTheme } from "../support/theme";
import { resultsWorld } from "../support/results-world";
import { clickAction, signInThroughUi } from "./helpers";

// Task 0162 in a real browser: make categories, put an arm in one, set a subject by category and copy it to another class; then choose pupils' subjects by pupil and in the grid.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});

async function sound(page: Page, where: string) {
  const own = await currentTheme(page);
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
      results.violations.map((v) => `${v.id} [${v.impact}] ${v.help}`),
      `${where}, ${theme}`,
    ).toEqual([]);
  }
  await setTheme(page, own);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(
    0,
  );
}

test("an administrator makes categories, puts an arm in one, sets a subject by category and copies it to another class", async ({
  page,
}) => {
  const branch = await seedInstance();
  const physics = await db.subject.create({ data: { branchId: branch.id, name: "Physics E2E" } });
  const groups = [];
  for (const [i, name] of ["SSS E2E 1", "SSS E2E 2"].entries()) {
    const group = await db.classGroup.create({ data: { branchId: branch.id, name, sortOrder: i } });
    await db.classArm.create({ data: { branchId: branch.id, classGroupId: group.id, name: "A" } });
    await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: group.id, subjectId: physics.id } });
    groups.push(group);
  }
  const user = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, user);
  await page.goto(`/academics?tab=classes&branch=${branch.id}`);

  await page.getByRole("button", { name: "Categories", exact: true }).click();
  const categories = page.getByRole("dialog", { name: "Categories" });
  for (const name of ["Science", "Art"]) {
    await categories.getByRole("button", { name: "New category" }).click();
    await categories.getByLabel("Name").fill(name);
    await categories.getByRole("button", { name: "Add category" }).click();
    await expect(categories.getByText(`${name} added.`)).toBeVisible();
  }
  await sound(page, "the categories window");
  await categories.getByRole("button", { name: "Close", exact: true }).last().click();

  await page.getByRole("button", { name: "Edit arm A of SSS E2E 1" }).click();
  const arm = page.getByRole("dialog", { name: "Edit arm A" });
  await arm.getByLabel("Category").selectOption({ label: "Science" });
  await arm.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Edit arm A of SSS E2E 1" })).toContainText("Science");

  await clickAction(page, "Subjects by category for SSS E2E 1");
  const first = page.getByRole("dialog", { name: "Subjects by category: SSS E2E 1" });
  // opening the boxes saves nothing
  await first.getByRole("button", { name: "Physics E2E: choose categories" }).click();
  await expect(first.getByText("Every arm still studies it until you pick a category.")).toBeVisible();
  expect(await db.subjectOfferingCategory.count()).toBe(0);
  await first.getByLabel("Science").selectOption("required");
  await expect(first.getByText("Physics E2E is set by category.")).toBeVisible();
  await sound(page, "the subjects by category window");
  await first.getByRole("button", { name: "Close", exact: true }).last().click();

  await clickAction(page, "Subjects by category for SSS E2E 2");
  const second = page.getByRole("dialog", { name: "Subjects by category: SSS E2E 2" });
  await second.getByLabel("Copy from another class").selectOption({ label: "SSS E2E 1" });
  await second.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(second.getByText("1 subject copied from SSS E2E 1.")).toBeVisible();
  await expect(second.getByLabel("Science")).toHaveValue("required");
  expect(await db.subjectOfferingCategory.count()).toBe(2);
});

test("choosing for a class by pupil and as a grid: counts and warnings, last session's choices, copying to others, whole columns", async ({
  page,
}) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "views");
  const science = await db.classCategory.create({ data: { branchId: branch.id, name: "Science", minSubjects: 2, maxSubjects: 2 } });
  await db.classArm.update({ where: { id: w.arm.id }, data: { categoryId: science.id } });
  const second = await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Bola", lastName: "Zubair", gender: "MALE", admissionNo: "VIEWS/2" },
  });
  await db.studentEnrollment.create({
    data: { branchId: branch.id, studentId: second.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  const optional = [];
  for (const name of ["French", "Arabic"]) {
    const subject = await db.subject.create({ data: { branchId: branch.id, name } });
    await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: w.group.id, subjectId: subject.id, isOptional: true } });
    optional.push(subject);
  }
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false });
  const before = await db.academicSession.create({
    data: { branchId: branch.id, label: "2025/2026", startDate: new Date("2025-09-01"), endDate: new Date("2026-07-31"), status: "CLOSED" },
  });
  const old = await db.studentEnrollment.create({
    data: { branchId: branch.id, studentId: w.student.id, sessionId: before.id, className: "Before" },
  });
  await db.enrollmentOptionalSubject.create({
    data: { branchId: branch.id, enrollmentId: old.id, subjectId: optional[0].id, byUserId: admin.id },
  });
  const amina = `Amina ${w.student.lastName}`;

  await signInThroughUi(page, admin);
  await page.goto(`/my-classes/${w.arm.id}`);
  await page.getByRole("button", { name: "Choose pupils" }).click();
  const chooser = page.getByRole("dialog", { name: "Optional subjects" });
  const fits = () => chooser.evaluate((d) => d.scrollWidth - d.clientWidth);

  await chooser.getByText("By pupil").click();
  const card = chooser.getByRole("group", { name: amina });
  await expect(card).toContainText("1 subject · fewer than 2 for Science");
  await chooser.getByRole("button", { name: "Add last session's choices" }).click();
  await expect(card).toContainText("2 subjects");
  await expect(card).not.toContainText("for Science");
  await expect(card.getByRole("switch", { name: "French" })).toBeChecked();
  await card.getByRole("button", { name: new RegExp(`Copy to others ?: ${amina}`) }).click(); // the hidden name adds a space before the colon
  await chooser.getByRole("button", { name: "Everyone shown" }).click();
  await chooser.getByRole("button", { name: "Copy to 1 pupil" }).click();
  await expect(chooser.getByRole("group", { name: "Bola Zubair" }).getByRole("switch", { name: "French" })).toBeChecked();
  await expect(chooser).toContainText("2 changes");
  await sound(page, "the chooser by pupil");
  expect(await fits()).toBeLessThanOrEqual(0);

  await chooser.getByText("Grid", { exact: true }).click();
  await chooser.getByRole("checkbox", { name: "Everyone shown takes Arabic" }).check();
  await expect(chooser.getByRole("checkbox", { name: "Bola Zubair takes Arabic" })).toBeChecked();
  await expect(chooser.getByRole("region", { name: "Choices grid" })).toContainText("more than 2 for Science");
  await chooser.getByRole("checkbox", { name: "Bola Zubair takes every subject here" }).uncheck();
  await expect(chooser).toContainText("2 changes");
  await sound(page, "the chooser as a grid");
  expect(await fits()).toBeLessThanOrEqual(0);

  await chooser.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Optional subjects saved.")).toBeVisible();
  expect(await db.enrollmentOptionalSubject.count({ where: { enrollment: { sessionId: w.session.id, studentId: w.student.id } } })).toBe(2);
  expect(await db.enrollmentOptionalSubject.count({ where: { enrollment: { sessionId: w.session.id, studentId: second.id } } })).toBe(0);
});
