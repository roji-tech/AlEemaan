import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi, signOut, toasts } from "./helpers";
import { resultsWorld } from "../support/results-world";

// Task 0194 on screen, desktop and phone, with axe: a class teacher suggests a guardian (found by name, seen with the last 4 digits of the phone) for several pupils at once, and an
// administrator approves or declines it; the teacher sees where it stands and may withdraw it; an administrator turns the switch on.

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

async function world(switchOn = true) {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "sg");
  const bola = await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Bola", lastName: "Yusuf", gender: "MALE", admissionNo: "SG/002" },
  });
  await db.studentEnrollment.create({
    data: { branchId: branch.id, studentId: bola.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  const teacher = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: teacher.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
  const record = await db.staffRecord.create({
    data: { branchId: branch.id, userId: teacher.id, category: "TEACHING", firstName: "Tola", lastName: "Ade" },
  });
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: record.id } });
  const admin = await createUser({ role: Role.ADMIN, name: "Adaeze Admin" });
  if (switchOn)
    await db.settingValue.create({
      data: { scope: "BRANCH", branchId: branch.id, key: "classTeacher.suggestGuardians", value: true, status: "APPROVED" },
    });
  // A guardian already here: a sibling's.
  const sibling = await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Sibling", lastName: "Okafor", gender: "MALE", admissionNo: "SG/900" },
  });
  const okafor = await db.guardian.create({
    data: { name: "Mrs Okafor", phone: "08031112222", phoneKey: "8031112222", email: "okafor.private@example.com" },
  });
  await db.studentGuardian.create({ data: { studentId: sibling.id, branchId: branch.id, guardianId: okafor.id, isMain: true } });
  return { branch, w, amina: w.student, bola, teacher, record, admin, okafor };
}

test("a class teacher suggests a guardian for two pupils, an administrator approves, and the guardian is linked to both", async ({
  page,
}) => {
  const { w, amina, bola, teacher, admin, okafor } = await world();
  await signInThroughUi(page, teacher);
  await page.goto(`/my-classes/${w.arm.id}`);
  const section = page.getByRole("region", { name: "Guardian suggestions" });
  await expect(section).toContainText("You have not suggested a guardian yet.");
  await section.getByRole("button", { name: "Suggest a guardian" }).click();
  const dialog = page.getByRole("dialog", { name: "Suggest a guardian" });

  // An existing guardian is found by name, and shown with the last 4 digits of the phone only.
  await dialog.getByLabel("Find a guardian already here").fill("okaf");
  const found = dialog.getByRole("list", { name: "Guardians found" });
  await expect(found).toContainText("Mrs Okafor");
  await expect(found).toContainText("••• 2222");
  await expect(dialog).not.toContainText("08031112222");
  await expect(dialog).not.toContainText("okafor.private");
  await found.getByRole("button", { name: /Mrs Okafor/ }).click();
  await expect(dialog).toContainText("Phone ••• 2222");

  // Both pupils of the class at once, with one relationship for all.
  await dialog.getByRole("button", { name: "Select all shown (2)" }).click();
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await dialog.getByLabel("Relationship to every pupil chosen").selectOption("MOTHER");
  await expect(dialog.getByLabel(`Relationship to ${amina.firstName} ${amina.lastName}`)).toHaveValue("MOTHER");
  await expect(dialog.getByLabel("Relationship to Bola Yusuf")).toHaveValue("MOTHER");
  await dialog.getByLabel("Relationship to Bola Yusuf").selectOption("OTHER");
  await dialog.getByLabel("Relationship to Bola Yusuf: in words (optional)").fill("Aunt");
  await dialog.getByLabel("A note for the administrator (optional)").fill("Met at the gate");
  await expect(dialog).toContainText("2 chosen.");
  await expectAccessible(page, "the suggest dialog");
  await page.setViewportSize({ width: 320, height: 640 }); // the narrowest common phone
  expect(await noSideScroll(page)).toBe(true);
  await expectAccessible(page, "the suggest dialog at 320px");

  await dialog.getByRole("button", { name: "Send for approval" }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText("Sent to the administrators: Mrs Okafor for 2 pupils.");
  const mine = page.getByRole("list", { name: "Your guardian suggestions" });
  await expect(mine).toContainText("Mrs Okafor");
  await expect(mine).toContainText("Waiting");
  await expect(mine).toContainText("••• 2222");
  await expect(mine).not.toContainText("08031112222");
  await expect(mine.getByRole("button", { name: "Withdraw the suggestion of Mrs Okafor" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0)); // the phone's bottom bar covers whatever is scrolled under it, which is not what is being checked
  await expectAccessible(page, "the class page with a waiting suggestion");
  expect(await noSideScroll(page)).toBe(true);
  expect(await db.guardianSuggestion.count({ where: { status: "PENDING" } })).toBe(1);
  expect(await db.studentGuardian.count({ where: { studentId: { in: [amina.id, bola.id] } } })).toBe(0); // nothing is linked yet

  // The administrator is told, and decides.
  await signOut(page);
  await signInThroughUi(page, admin);
  await page.getByRole("button", { name: /^Notifications, 1 unread/ }).click();
  const bell = page.getByRole("region", { name: "Your notifications" });
  await expect(bell).toContainText("Tola Ade suggested a guardian for 2 pupils");
  await bell.getByRole("link", { name: /suggested a guardian for 2 pupils/ }).click();
  await expect(page).toHaveURL(/\/approvals\?tab=suggestions/);
  await expect(page.getByRole("tab", { name: "Guardian suggestions (1)" })).toBeVisible();
  const queue = page.getByRole("list", { name: "Suggestions waiting" });
  await expect(queue).toContainText("Mrs Okafor");
  await expect(queue).toContainText("Already a guardian here");
  await expect(queue).toContainText("08031112222");
  await expect(queue).toContainText("okafor.private@example.com");
  await expect(queue).toContainText("Guardian of Sibling Okafor already");
  await expect(queue).toContainText("Suggested by Tola Ade");
  await expect(queue).toContainText("Mother");
  await expect(queue).toContainText("Aunt");
  await expect(queue).toContainText("Note: Met at the gate");
  await expectAccessible(page, "the guardian suggestions tab");
  expect(await noSideScroll(page)).toBe(true);

  await queue.getByRole("button", { name: "Approve Mrs Okafor for 2 pupils" }).click();
  await expect(toasts(page)).toContainText("Approved: Mrs Okafor is now the guardian of 2 pupils.");
  await expect(page.getByText("No guardian suggestions are waiting for you.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Guardian suggestions", exact: true })).toBeVisible();
  expect(await db.studentGuardian.count({ where: { guardianId: okafor.id } })).toBe(3);
  const link = await db.studentGuardian.findFirstOrThrow({ where: { guardianId: okafor.id, studentId: bola.id } });
  expect([link.relationship, link.relationshipNote]).toEqual(["OTHER", "Aunt"]);
  await page.getByRole("button", { name: "Decided" }).click();
  await expect(page.getByRole("list", { name: "Suggestions decided" })).toContainText("Approved");

  // The teacher sees it approved.
  await signOut(page);
  await signInThroughUi(page, teacher);
  await page.goto(`/my-classes/${w.arm.id}`);
  await expect(page.getByRole("list", { name: "Your guardian suggestions" })).toContainText("Approved");
  await expect(page.getByRole("button", { name: "Withdraw the suggestion of Mrs Okafor" })).toHaveCount(0);
});

test("an administrator declines with a reason the teacher reads; a teacher withdraws a waiting suggestion", async ({ page }) => {
  const { branch, w, amina, bola, teacher, admin } = await world();
  const made = async (name: string, phone: string, studentId: string) =>
    db.guardianSuggestion.create({
      data: { branchId: branch.id, requestedById: teacher.id, name, phone, pupils: { create: [{ studentId, relationship: "FATHER" }] } },
    });
  await made("Mr Declined Bello", "08040000001", amina.id);
  await made("Mr Withdrawn Bello", "08040000002", bola.id);

  await signInThroughUi(page, admin);
  await page.goto("/approvals?tab=suggestions");
  const queue = page.getByRole("list", { name: "Suggestions waiting" });
  await expect(queue).toContainText("New guardian");
  await queue.getByRole("button", { name: "Decline Mr Declined Bello" }).click();
  // A reason is needed.
  await queue.getByRole("button", { name: "Decline suggestion" }).click();
  await expect(queue).toContainText("Say why you are declining");
  await queue.getByLabel("Why are you declining Mr Declined Bello?").fill("We already have a number for the family");
  await queue.getByRole("button", { name: "Decline suggestion" }).click();
  await expect(toasts(page)).toContainText("Declined: Mr Declined Bello");
  expect(await db.studentGuardian.count()).toBe(1); // only the sibling's link from the setup
  await expect(queue).not.toContainText("Mr Declined Bello");

  await signOut(page);
  await signInThroughUi(page, teacher);
  await page.goto(`/my-classes/${w.arm.id}`);
  const mine = page.getByRole("list", { name: "Your guardian suggestions" });
  const declined = mine.getByRole("listitem").filter({ hasText: "Mr Declined Bello" });
  await expect(declined).toContainText("Declined");
  await expect(declined).toContainText("Reason: We already have a number for the family");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectAccessible(page, "the class page with a declined suggestion");
  expect(await noSideScroll(page)).toBe(true);
  await mine.getByRole("button", { name: "Withdraw the suggestion of Mr Withdrawn Bello" }).click();
  await expect(toasts(page)).toContainText("Withdrawn: Mr Withdrawn Bello.");
  await expect(mine.getByRole("listitem").filter({ hasText: "Mr Withdrawn Bello" })).toContainText("Withdrawn");
  expect((await db.guardianSuggestion.findFirstOrThrow({ where: { name: "Mr Withdrawn Bello" } })).status).toBe("WITHDRAWN");
});

test("the section and its button only show while the branch allows it; an administrator turns the switch on in branch settings", async ({
  page,
}) => {
  const { branch, w, teacher } = await world(false);
  await signInThroughUi(page, teacher);
  await page.goto(`/my-classes/${w.arm.id}`);
  await expect(page.getByRole("region", { name: "Pupils (2)" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Guardian suggestions" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Suggest a guardian" })).toHaveCount(0);

  await signOut(page);
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: false }));
  await page.goto("/branch-settings");
  const on = page.getByRole("switch", { name: "Class teachers suggest guardians for their pupils" });
  await expect(on).not.toBeChecked();
  await expectAccessible(page, "branch settings with the guardian switch");
  expect(await noSideScroll(page)).toBe(true);
  await on.click();
  await expect(on).toBeChecked();
  await expect
    .poll(async () => (await db.settingValue.findFirst({ where: { branchId: branch.id, key: "classTeacher.suggestGuardians" } }))?.value)
    .toBe(true);

  await signOut(page);
  await signInThroughUi(page, teacher);
  await page.goto(`/my-classes/${w.arm.id}`);
  await expect(page.getByRole("button", { name: "Suggest a guardian" })).toBeVisible();
});
