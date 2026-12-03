import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { clickAction, signInThroughUi } from "./helpers";
import { resultsWorld } from "../support/results-world";

// Task 0139 on screen, desktop and phone, with axe: a class teacher's overview and class page (add subjects, whose pupils they see, Results opening on the right class), and the
// administrator's side (subject teachers from the Classes and Subjects tabs, what is archived coming back, the search kept in the address, the staff access switches).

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
  const w = await resultsWorld(branch.id, "tools");
  const user = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: user.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
  const record = await db.staffRecord.create({
    data: { branchId: branch.id, userId: user.id, category: "TEACHING", firstName: "Tola", lastName: "Ade" },
  });
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: record.id } });
  await db.subject.create({ data: { branchId: branch.id, name: "Civic Studies" } });
  const label = `${w.group.name} A`;
  return { branch, w, user, record, label };
}

test("a class teacher: overview, class page, adding a subject, own pupils only, and Results opening on the class", async ({ page }) => {
  const { branch, w, user, label } = await world();
  const stranger = await resultsWorld(branch.id, "other", true);
  await signInThroughUi(page, user);

  const mine = page.getByRole("region", { name: "My classes" });
  await expect(mine.getByRole("link", { name: label })).toBeVisible();
  await expect(mine.getByRole("listitem").filter({ hasText: "Class teacher" }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Your branch" })).toContainText("1st Term");
  await expect(page.getByRole("region", { name: "Assessment and grading" })).toContainText("Test 1");
  await expectAccessible(page, "a class teacher's overview");
  expect(await noSideScroll(page)).toBe(true);

  await mine.getByRole("link", { name: label }).click();
  await expect(page.getByRole("heading", { level: 1, name: label })).toBeVisible();
  await expect(page.getByRole("region", { name: "Pupils (1)" })).toContainText(w.student.lastName);
  await expect(page.getByRole("button", { name: /^Assign a teacher/ })).toHaveCount(0); // an administrator's action

  await page.getByRole("button", { name: "Add subjects" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Civic Studies").check();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("region", { name: "Subjects" })).toContainText("Civic Studies");
  await expectAccessible(page, "the class page");
  expect(await noSideScroll(page)).toBe(true);

  // every section folds away and stays folded on the next visit
  const folds = ["Subjects", "Pupils (1)", "Assessment and grading"].map((name) => page.getByRole("button", { name, exact: true }));
  for (const fold of folds) {
    await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "false");
  }
  await expect(page.getByRole("link", { name: new RegExp(w.student.lastName) })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add subjects" })).toHaveCount(0);
  await page.reload();
  for (const fold of folds) await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expectAccessible(page, "the class page folded");
  expect(await noSideScroll(page)).toBe(true);
  for (const fold of folds) await fold.click();
  await expect(page.getByRole("link", { name: new RegExp(w.student.lastName) })).toBeVisible();

  await page.goto(`/students?branch=${branch.id}`);
  await expect(page.getByText("You see the pupils of the classes you are class teacher of")).toBeVisible();
  const students = page.getByRole("list", { name: "Students" });
  await expect(students).toContainText(w.student.lastName);
  await expect(students).not.toContainText(stranger.student.lastName);

  // the setting off: nothing to enter, and the page says why; on: the class page's link opens on the class and subject
  await page.goto(`/results?branch=${branch.id}`);
  await expect(page.getByText("Marks are entered by each subject's teacher")).toBeVisible();
  // the figures above the tabs; the scheme and the grades each open a window
  const figures = page.getByRole("region", { name: "Results at a glance" });
  await expect(figures).toContainText("1st Term");
  await expect(figures.getByRole("button", { name: /^Assessment scheme/ })).toContainText("Out of 100");
  await figures.getByRole("button", { name: /^Assessment scheme/ }).click();
  const schemeWindow = page.getByRole("dialog", { name: "Assessment scheme" });
  await expect(schemeWindow).toContainText("Branch default");
  await expect(schemeWindow).toContainText("Test 1");
  await expect(schemeWindow.getByRole("table")).toHaveCount(0);
  await expectAccessible(page, "the assessment scheme window");
  await schemeWindow.getByRole("button", { name: "Close" }).click();
  await figures.getByRole("button", { name: /^Grading scale/ }).click();
  const gradeWindow = page.getByRole("dialog", { name: "Grading scale" });
  await expect(gradeWindow.getByRole("table")).toBeVisible();
  await expectAccessible(page, "the grading scale window");
  await gradeWindow.getByRole("button", { name: "Close" }).click();
  expect(await noSideScroll(page)).toBe(true);
  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: branch.id, key: "classTeacher.enterMarks", value: true, status: "APPROVED" },
  });
  await page.goto(`/my-classes/${w.arm.id}`);
  await page.getByRole("link", { name: `Enter marks for ${w.subject.name}` }).click();
  await expect(page.getByRole("heading", { name: `${label} · ${w.subject.name}` })).toBeVisible();
  await expect(figures.getByRole("listitem").filter({ hasText: "Marks entered" })).toContainText("0 of 2");
  await expectAccessible(page, "Results opened from the class page");

  // somebody else's class is not found
  await page.goto(`/my-classes/${stranger.arm.id}`);
  await expect(page.getByRole("heading", { level: 1, name: `${stranger.group.name} A` })).toHaveCount(0);
});

test("an administrator: subject teachers from Classes and Subjects, archive and restore, the search in the address, staff access", async ({
  page,
}) => {
  const { branch, w, record, label } = await world();
  const boss = await createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" });
  await signInThroughUi(page, boss);

  await page.goto(`/academics?tab=classes&branch=${branch.id}`);
  await page.getByRole("button", { name: `Subject teachers of ${label}` }).click();
  let dialog = page.getByRole("dialog", { name: "Subject teachers" });
  await dialog.getByLabel(`Teacher for ${w.subject.name}`).selectOption(record.id);
  await dialog.getByRole("button", { name: `Assign the teacher of ${w.subject.name} in ${label}` }).click();
  await expect(dialog.getByRole("button", { name: `Remove Tola Ade from ${w.subject.name} in ${label}` })).toBeVisible();
  await expectAccessible(page, "subject teachers of a class");
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  expect(await db.staffSubjectAssignment.count({ where: { staffRecordId: record.id } })).toBe(1);

  await page.goto(`/academics?tab=subjects&branch=${branch.id}`);
  await page.getByRole("button", { name: `Subject teachers of ${w.subject.name}` }).click();
  dialog = page.getByRole("dialog", { name: "Subject teachers" });
  await dialog.getByRole("button", { name: `Remove Tola Ade from ${w.subject.name} in ${label}` }).click();
  await expect(dialog.getByText("No subject teacher yet")).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  // the search is kept in the address, and a reload keeps it
  await page.getByRole("searchbox").fill("Civic");
  await expect(page).toHaveURL(/[?&]q=Civic/);
  await page.reload();
  await expect(page.getByRole("searchbox")).toHaveValue("Civic");

  // archived, then back
  const row = page.getByRole("list", { name: "Subjects" }).getByRole("listitem").filter({ hasText: "Civic Studies" });
  await clickAction(row, "Archive Civic Studies");
  await expect(page.getByText("Civic Studies archived.")).toBeVisible();
  await page.getByRole("button", { name: "Archived (1)" }).click();
  await expectAccessible(page, "the archived subjects");
  await page.getByRole("button", { name: "Restore Civic Studies" }).click();
  await expect(page.getByText("Civic Studies restored.")).toBeVisible();
  expect((await db.subject.findFirstOrThrow({ where: { name: "Civic Studies" } })).archivedAt).toBeNull();

  await page.goto(`/settings?tab=staff`);
  const everyPupil = page.getByRole("switch", {
    name: new RegExp(`Staff see every pupil of the branch.*${branch.name.replace(/[()]/g, "\\$&")}`),
  });
  await expect(everyPupil).not.toBeChecked();
  await everyPupil.click();
  await expect(everyPupil).toBeChecked();
  // each school's switches fold away under its name, and come back
  const school = page
    .getByRole("region", { name: "What staff and class teachers may do" })
    .getByRole("button", { name: branch.name, exact: true });
  await school.click();
  await expect(school).toHaveAttribute("aria-expanded", "false");
  await expect(everyPupil).toBeHidden();
  await school.click();
  await expect(everyPupil).toBeVisible();
  await expectAccessible(page, "the staff access settings");
  expect(await noSideScroll(page)).toBe(true);
  await expect
    .poll(() => db.settingValue.count({ where: { branchId: branch.id, key: "staff.viewAllPupils", value: { equals: true } } }))
    .toBe(1);
});

test("Users: the Staff and Guardians tabs keep their own search in the address, without the page's People search fighting them", async ({
  page,
}) => {
  await seedInstance();
  const boss = await createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" });
  await signInThroughUi(page, boss);

  for (const tab of ["staff", "guardians"]) {
    await page.goto(`/users?tab=${tab}`);
    await page.getByRole("searchbox").fill("zainab");
    await expect(page).toHaveURL(/[?&]q=zainab/);
    // it stays: two owners of `q` would rewrite the address against each other every quarter of a second
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(150);
      seen.add(new URL(page.url()).searchParams.get("q") ?? "");
    }
    expect([...seen], tab).toEqual(["zainab"]);
    await expect(page.getByRole("searchbox")).toHaveValue("zainab");
  }

  // each list has its own search: People starts without the other tab's, keeps what is typed there, and writes it back
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await page.getByRole("searchbox").fill("boss");
  await expect(page).toHaveURL(/[?&]q=boss/);
  await page.getByRole("tab", { name: "Guardians" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("boss");
  await expect(page).toHaveURL(/[?&]q=boss/);
});
