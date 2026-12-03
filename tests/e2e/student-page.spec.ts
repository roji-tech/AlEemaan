import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";
import { makeClassTeacher, resultsWorld } from "../support/results-world";

// Task 0141: a pupil's file at /students/[id], desktop and phone, with axe: what a class teacher and an administrator are shown, that a pupil who is not theirs is not found, and the two
// ways in (the Students list and the Student Lookup tool).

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
  const mine = await resultsWorld(branch.id, "file");
  const theirs = await resultsWorld(branch.id, "else", true);
  await db.studentRecord.update({ where: { id: mine.student.id }, data: { guardianName: "Mama Amina", guardianPhone: "+2348030000000" } });
  await db.attendanceRecord.create({
    data: { branchId: branch.id, studentId: mine.student.id, date: new Date("2026-09-14"), status: "LATE", remarks: "Bus broke down" },
  });
  const teacher = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: teacher.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
  await makeClassTeacher(teacher.id, branch.id, mine.arm.id);
  return { branch, mine, theirs, teacher };
}

test("a class teacher reads their pupil's file, from the list and from the lookup tool, and no one else's", async ({ page }) => {
  const { branch, mine, theirs, teacher } = await world();
  await signInThroughUi(page, teacher);
  const name = `${mine.student.firstName} ${mine.student.lastName}`;

  await page.goto(`/students?branch=${branch.id}`);
  await page.getByRole("link", { name }).click();
  await expect(page).toHaveURL(new RegExp(`/students/${mine.student.id}$`));
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("region", { name: "Details" })).toContainText(mine.student.admissionNo);
  await expect(page.getByRole("region", { name: "Guardian contact" })).toContainText("Mama Amina");
  await expect(page.getByRole("region", { name: "Guardian contact" }).getByRole("link", { name: "+2348030000000" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Attendance" })).toContainText("Bus broke down");
  await expect(page.getByRole("region", { name: "Class history" })).toContainText(`${mine.group.name} A`);
  await expect(page.getByRole("link", { name: "Manage in Students list" })).toHaveCount(0);
  await expectAccessible(page, "a pupil's file");
  expect(await noSideScroll(page)).toBe(true);

  // the report card button opens the card page on this pupil
  await page.getByRole("link", { name: "Report card" }).click();
  await expect(page.getByLabel("Student")).toHaveValue(mine.student.id);

  // the lookup tool's button reaches the same page, and the tool window goes away
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /^Open Quick Tools/ }).click();
  const tools = page.getByRole("dialog");
  await tools.getByRole("button", { name: "Student Lookup" }).click();
  await tools.getByRole("searchbox").fill(mine.student.lastName);
  await tools.getByRole("button", { name: new RegExp(mine.student.lastName) }).click();
  await tools.getByRole("link", { name: /Open Full Student File/ }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // a pupil of a class that is not theirs is not found
  await page.goto(`/students/${theirs.student.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(theirs.student.lastName) })).toHaveCount(0);
  await expect(page.getByText(theirs.student.admissionNo)).toHaveCount(0);
});

test("an administrator opens any pupil's file and is offered the list for changes", async ({ page }) => {
  const { theirs } = await world();
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" }));
  await page.goto(`/students/${theirs.student.id}`);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(theirs.student.lastName) })).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage in Students list" })).toBeVisible();
  await expect(page.getByText("No guardian contact is recorded.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Attendance" })).toContainText("No attendance has been recorded yet.");
  await expectAccessible(page, "a pupil's file as an administrator");
  expect(await noSideScroll(page)).toBe(true);
});
