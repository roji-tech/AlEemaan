import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi, toasts } from "./helpers";
import { makeClassTeacher, resultsWorld } from "../support/results-world";

// People's own pages, desktop and phone, with axe: a class teacher corrects a pupil's details (task 0142), a member of staff's file (task 0143) and the A4 printout of a pupil's
// profile (task 0145).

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
  const mine = await resultsWorld(branch.id, "people");
  const teacher = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: teacher.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
  await makeClassTeacher(teacher.id, branch.id, mine.arm.id);
  return { branch, mine, teacher };
}
const admin = () => createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" });

test("a class teacher corrects their pupil's details, is asked before losing changes, and loses the button when it is switched off", async ({
  page,
}) => {
  const { branch, mine, teacher } = await world();
  await signInThroughUi(page, teacher);
  await page.goto(`/students/${mine.student.id}`);

  await page.getByRole("button", { name: "Edit details" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await form.getByLabel("Middle name (optional)").fill("Aishah");
  await expectAccessible(page, "the edit details form");
  expect(await noSideScroll(page)).toBe(true);
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(toasts(page)).toContainText("Details saved.");
  await expect(page.getByRole("heading", { level: 1, name: new RegExp("Aishah") })).toBeVisible();
  expect((await db.studentRecord.findUniqueOrThrow({ where: { id: mine.student.id } })).middleName).toBe("Aishah");

  await page.getByRole("button", { name: "Edit details" }).click();
  await form.getByLabel("First name").fill("Unsaved");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form.getByText("Discard your changes?")).toBeVisible();
  await form.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: branch.id, key: "classTeacher.editPupils", value: false, status: "APPROVED" },
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp("Aishah") })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit details" })).toHaveCount(0);
});

test("a class teacher edits from the Students list: Edit on their own pupils opens a window, and the list shows what was saved", async ({
  page,
}) => {
  const { branch, mine, teacher } = await world();
  const other = await resultsWorld(branch.id, "elsewhere", true);
  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: branch.id, key: "staff.viewAllPupils", value: true, status: "APPROVED" },
  });
  await signInThroughUi(page, teacher);
  await page.goto(`/students?branch=${branch.id}`);

  const name = `${mine.student.firstName} ${mine.student.lastName}`;
  const edit = page.getByRole("button", { name: `Edit ${name}` });
  await expect(edit).toBeVisible();
  await expect(page.getByRole("button", { name: `Edit ${other.student.firstName} ${other.student.lastName}` })).toHaveCount(0);
  await edit.click();

  const form = page.getByRole("dialog");
  await expect(form).toContainText(mine.student.admissionNo);
  await expect(form.getByText("No changes yet")).toBeVisible();
  await form.getByRole("group", { name: "Day or boarding" }).getByText("Boarding", { exact: true }).click();
  await form.getByLabel("Middle name (optional)").fill("Aishah");
  await expect(form.getByText("2 changes")).toBeVisible();
  await expectAccessible(page, "the edit window on the list");
  expect(await noSideScroll(page)).toBe(true);
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(toasts(page)).toContainText("Details saved.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(`${mine.student.firstName} Aishah`) })).toBeVisible();
  expect(await db.studentRecord.findUniqueOrThrow({ where: { id: mine.student.id } })).toMatchObject({
    middleName: "Aishah",
    residence: "BOARDING",
  });
});

test("a staff file: reached from the staff list by an administrator and from Account by the person; a colleague's is not found", async ({
  page,
  context,
}) => {
  const { branch, mine, teacher } = await world();
  const record = await db.staffRecord.findFirstOrThrow({ where: { userId: teacher.id } });
  await db.staffRecord.update({ where: { id: record.id }, data: { phone: "08031112222", address: "12 Ring Road, Ibadan" } });
  const colleague = await db.staffRecord.create({
    data: { branchId: branch.id, category: "TEACHING", firstName: "Bola", lastName: "Colleague", address: "Secret Street" },
  });
  const full = `${record.firstName} ${record.lastName}`;

  await signInThroughUi(page, await admin());
  await page.goto(`/academics?tab=staff&branch=${branch.id}`);
  await page.getByRole("button", { name: `Details of ${full}` }).click();
  await page.getByRole("link", { name: "Open full file" }).click();
  await expect(page).toHaveURL(new RegExp(`/staff/${record.id}$`));
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(record.lastName) })).toBeVisible();
  await expect(page.getByRole("region", { name: "Contact" })).toContainText("12 Ring Road");
  await expect(page.getByRole("region", { name: "Classes and subjects" })).toContainText("Class teacher");
  await expect(page.getByRole("link", { name: "Manage in staff list" })).toBeVisible();
  await expectAccessible(page, "a staff file");
  expect(await noSideScroll(page)).toBe(true);

  await context.clearCookies();
  await signInThroughUi(page, teacher);
  await page.goto("/account");
  await page.getByRole("link", { name: "Open my file" }).click();
  await expect(page.getByRole("region", { name: "Contact" })).toContainText("12 Ring Road");
  await expect(page.getByRole("link", { name: "Manage in staff list" })).toHaveCount(0);
  await page.getByRole("link", { name: new RegExp(mine.group.name) }).click();
  await expect(page).toHaveURL(new RegExp(`/my-classes/${mine.arm.id}$`));

  // the app's own "not found" page (the built-in one is refused by the content-security policy), and nothing of the colleague
  await page.goto(`/staff/${colleague.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: /Colleague/ })).toHaveCount(0);
  await expect(page.getByText("Secret Street")).toHaveCount(0);
  await expectAccessible(page, "the not found page");
  expect(await noSideScroll(page)).toBe(true);
});

test("a pupil's profile prints as one A4 sheet with only the sheet on it", async ({ page }) => {
  const { mine } = await world();
  await db.studentRecord.update({ where: { id: mine.student.id }, data: { guardianName: "Mama Amina", guardianPhone: "+2348030000000" } });
  await signInThroughUi(page, await admin());
  await page.goto(`/students/${mine.student.id}`);
  await page.getByRole("link", { name: "Print profile" }).click();

  const sheet = page.getByRole("article", { name: new RegExp(`Profile of ${mine.student.firstName}`) });
  await expect(sheet).toContainText(mine.student.admissionNo);
  await expect(sheet).toContainText("Mama Amina");
  await expect(sheet).toContainText("Head teacher / Principal");
  await expectAccessible(page, "the profile sheet");
  expect(await noSideScroll(page)).toBe(true);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  await expect(page.getByRole("banner").first()).toBeHidden();
  await expect(sheet).toBeVisible();
  if (test.info().project.name === "e2e-desktop") {
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page(?!s)/g)).toHaveLength(1);
  }
});
