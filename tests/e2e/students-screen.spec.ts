import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, seedInstance } from "../support/db";
import { letStaffSeeEveryPupil } from "../support/results-world";
import { signInThroughUi, clickAction } from "./helpers";

// The Students screen in a real browser (Slice UI1): a branch administrator registers a pupil (with the server's namesake refusal and the audited "register
// anyway"), edits, archives and restores, and imports a small spreadsheet; a teacher only looks. Axe (WCAG 2.2 A/AA) runs on the list and each dialog in BOTH themes.
// Runs on desktop and phone viewports (the e2e-mobile project). Screenshots go to out/screenshots for the maintainer.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id} [${v.impact}] ${v.help}`),
    `accessibility violations on ${what}`,
  ).toEqual([]);
}
const SHOTS = path.resolve(__dirname, "../../out/screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const dialog = (page: Page) => page.getByRole("dialog");
// The "Show" choice lives behind the toolbar's Filters button (task 0089, like every other list); opening it twice would close it, so this opens it only when it is closed.
async function showFilter(page: Page) {
  const button = page.getByRole("button", { name: /^Filters/ });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  return page.getByLabel("Show");
}

let tag = "";
test.beforeAll(async () => {
  await seedInstance();
});
test.beforeEach(async () => {
  tag = `S${Date.now().toString(36).toUpperCase()}`;
});
test.afterEach(async () => {
  const starts = { startsWith: tag };
  await db.studentEnrollment.deleteMany({ where: { student: { firstName: starts } } });
  await db.studentRecord.deleteMany({ where: { firstName: starts } });
  await db.classArm.deleteMany({ where: { classGroup: { name: starts } } });
  await db.classGroup.deleteMany({ where: { name: starts } });
  await db.academicSession.deleteMany({ where: { label: `${tag} session` } });
});

for (const theme of ["dark", "light"] as const) {
  test(`students: register, namesake confirm, edit, archive, restore, add many (${theme} theme)`, async ({ page, baseURL }, info) => {
    if (theme === "light") await page.context().addCookies([{ name: "theme", value: "light", url: baseURL! }]);
    const branch = await seedInstance();
    await db.academicSession.create({
      data: {
        branchId: branch.id,
        label: `${tag} session`,
        startDate: new Date("2026-09-01"),
        endDate: new Date("2027-07-20"),
        status: "ACTIVE",
      },
    });
    const group = await db.classGroup.create({ data: { branchId: branch.id, name: `${tag} JSS 1` } });
    await db.classArm.create({ data: { branchId: branch.id, classGroupId: group.id, name: "A" } });
    const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: `${tag} Admin` });
    await signInThroughUi(page, admin);
    await page.goto("/students");
    await expect(page.getByRole("heading", { level: 1, name: "Students" })).toBeVisible();
    await expectAccessible(page, `students list (${theme})`);

    // Register one, in a class.
    await page.getByRole("button", { name: "New student" }).click();
    await dialog(page).getByLabel("First name", { exact: true }).fill(`${tag}Amina`);
    await dialog(page).getByLabel("Last name").fill("Yusuf");
    await dialog(page).getByLabel("Gender").selectOption("FEMALE");
    await dialog(page).getByLabel("Date of birth").fill("2014-03-21");
    await dialog(page).getByLabel("Class (optional)").selectOption(`${tag} JSS 1`);
    await dialog(page).getByLabel("Arm").selectOption("A");
    await dialog(page).getByLabel("Guardian name (optional)").fill("Mr Yusuf");
    await expectAccessible(page, `new student dialog (${theme})`);
    await dialog(page).getByRole("button", { name: "Register student" }).click();
    const row = page.getByRole("listitem").filter({ hasText: `${tag}Amina` });
    await expect(row).toContainText(`${tag} JSS 1 A`);
    await expect(row).toContainText(/Guardian\s*Mr Yusuf/); // the guardian is a labelled fact of the row
    await page.screenshot({ path: path.join(SHOTS, `students-list-${theme}-${info.project.name}.png`) });

    // The same name and birth date again: refused until the administrator confirms; the confirmation is audited.
    await page.getByRole("button", { name: "New student" }).click();
    await dialog(page).getByLabel("First name", { exact: true }).fill(`${tag}Amina`);
    await dialog(page).getByLabel("Last name").fill("Yusuf");
    await dialog(page).getByLabel("Gender").selectOption("FEMALE");
    await dialog(page).getByLabel("Date of birth").fill("2014-03-21");
    await dialog(page).getByRole("button", { name: "Register student" }).click();
    await expect(dialog(page).getByText(/already exists/)).toBeVisible();
    await expectAccessible(page, `namesake refusal (${theme})`);
    await dialog(page).getByRole("button", { name: "Register anyway" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: `${tag}Amina` })).toHaveCount(2);
    expect(
      await db.auditLog.count({ where: { action: "STUDENT_CREATED", afterValue: { path: ["duplicateOverridden"], equals: true } } }),
    ).toBeGreaterThanOrEqual(1);

    // Edit the first, archive it, find it under Archived, restore it.
    await clickAction(page, `Edit ${tag}Amina Yusuf`);
    await dialog(page).getByLabel("Guardian phone (optional)").fill("08030000000");
    await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
    // Two pupils share the name and birth date, but changing a guardian's phone is not a new identity: it saves without asking again (task 0090: the namesake check runs only when the name or the date of birth changes).
    await expect(page.getByText(`${tag}Amina Yusuf saved.`)).toBeVisible();
    await clickAction(page, `Archive ${tag}Amina Yusuf`);
    await expect(page.getByText(`${tag}Amina Yusuf archived.`)).toBeVisible();
    await (await showFilter(page)).selectOption("archived");
    await expect(page.getByRole("button", { name: `Actions for ${tag}Amina Yusuf`, exact: true })).toBeVisible(); // the archived pupil's row; Restore is in its list
    await clickAction(page, `Restore ${tag}Amina Yusuf`);
    // A current namesake exists, so restoring asks before it goes through.
    await expect(page.getByText(/An active student with this name/)).toBeVisible();
    await page.getByRole("button", { name: "Restore anyway" }).click();
    await expect(page.getByText(`${tag}Amina Yusuf restored.`)).toBeVisible();
    await (await showFilter(page)).selectOption("live");

    // Add many: one good line, one bad line (found in the browser, shown row by row, before anything is saved).
    await page.getByRole("button", { name: "Add many" }).click();
    await dialog(page)
      .getByLabel("CSV or Excel file")
      .setInputFiles({
        name: "pupils.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          `firstName,lastName,gender,dateOfBirth,className,arm\n${tag}Musa,Bello,M,2013-12-01,${tag} JSS 1,A\n${tag}X,Y,Q,2013-02-31,,\n`,
        ),
      });
    await expect(
      dialog(page)
        .getByRole("status")
        .filter({ hasText: /rows?:/ }),
    ).toContainText("2 rows: 1 ready, 1 with problems");
    await expect(dialog(page).getByText("Use a real date, like 2014-03-21 or 21/03/2014.")).toBeVisible();
    await expectAccessible(page, `bulk review (${theme})`);
    await dialog(page).getByRole("button", { name: "Save the 1 good row now" }).click();
    await expect(page.getByText(/1 pupil added to/)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("dialog", { name: "Leave without saving?" }).getByRole("button", { name: "Leave without saving" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: `${tag}Musa` })).toContainText(`${tag} JSS 1 A`);
  });
}

test("students: a teacher can look but has no buttons that change anything", async ({ page }) => {
  const branch = await seedInstance();
  await db.studentRecord.create({
    data: {
      branchId: branch.id,
      firstName: `${tag}Look`,
      lastName: "Only",
      gender: "MALE",
      dateOfBirth: new Date("2013-05-05"),
      admissionNo: `${tag}/1`,
    },
  });
  const teacher = await createUser({ role: Role.TEACHING_STAFF, superAdmin: false, name: `${tag} Teacher` });
  await letStaffSeeEveryPupil(branch.id); // otherwise a teacher with no class sees no pupil (task 0139)
  await signInThroughUi(page, teacher);
  await page.goto("/students");
  await expect(page.getByRole("listitem").filter({ hasText: `${tag}Look` })).toBeVisible();
  await expect(page.getByRole("button", { name: "New student" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit |^Archive / })).toHaveCount(0);
  await expectAccessible(page, "students list as a teacher");
  await db.studentRecord.deleteMany({ where: { firstName: { startsWith: tag } } });
});

test("students: asking for a class when the branch has no active session says the pupil was not placed", async ({ page }) => {
  const branch = await seedInstance();
  const group = await db.classGroup.create({ data: { branchId: branch.id, name: `${tag} JSS 2` } });
  await db.classArm.create({ data: { branchId: branch.id, classGroupId: group.id, name: "B" } });
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: `${tag} Admin` });
  await signInThroughUi(page, admin);
  await page.goto("/students");
  await page.getByRole("button", { name: "New student" }).click();
  await dialog(page).getByLabel("First name", { exact: true }).fill(`${tag}Musa`);
  await dialog(page).getByLabel("Last name").fill("Bello");
  await dialog(page).getByLabel("Gender").selectOption("MALE");
  await dialog(page).getByLabel("Date of birth").fill("2013-12-01");
  await dialog(page).getByLabel("Class (optional)").selectOption(`${tag} JSS 2`);
  await dialog(page).getByLabel("Arm").selectOption("B");
  await dialog(page).getByRole("button", { name: "Register student" }).click();
  await expect(page.getByText(/not put in a class: this branch has no active academic session/)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: `${tag}Musa` })).toContainText("No class yet");
});
