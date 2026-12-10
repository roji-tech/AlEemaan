import { test, expect } from "../support/fixtures";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { BRANCH_NAMES, Role, createUser, db, resetDatabase, seedInstance, uniqueEmail } from "../support/db";
import { waitForMail, tokenFrom } from "../support/outbox";
import { signInThroughUi, openInvitationsTab } from "./helpers";

// "Classes and subjects" on the Invite someone dialog and the two name boxes of the accept page (task 0172), in a real browser, desktop and phone: only live classes and the subjects each class studies
// are offered; a half-filled line is explained in place; sending stores the preset and the pending list says so; accepting gives the new teacher the class and the subjects and their names.

const dialog = (page: Page) => page.getByRole("dialog");
const STRONG = "a-Strong-passphrase-2026";

let northId: string;
test.beforeEach(async () => {
  await resetDatabase();
  const north = await seedInstance();
  northId = north.id;
  const group = await db.classGroup.create({ data: { branchId: north.id, name: "Primary 4" } });
  await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "A" } });
  await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "Old", archivedAt: new Date() } });
  const maths = await db.subject.create({ data: { branchId: north.id, name: "Mathematics" } });
  const english = await db.subject.create({ data: { branchId: north.id, name: "English Language" } });
  const gone = await db.subject.create({ data: { branchId: north.id, name: "Retired Subject", archivedAt: new Date() } });
  await db.subject.create({ data: { branchId: north.id, name: "Art (not offered)" } });
  for (const s of [maths, english, gone])
    await db.subjectOffering.create({ data: { branchId: north.id, classGroupId: group.id, subjectId: s.id } });
});

async function openDialog(page: Page) {
  const admin = await createUser({ name: "Amina Yusuf", role: Role.ADMIN });
  await signInThroughUi(page, admin);
  await page.goto("/users");
  await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();
  await page.getByRole("button", { name: "Invite someone" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Invite someone" })).toBeVisible();
}

test.describe("Invite someone: classes and subjects", () => {
  test("only live classes and the subjects the class studies are offered; the section is for teaching staff and one branch", async ({
    page,
  }) => {
    await openDialog(page);
    const d = dialog(page);
    await expect(d.getByRole("button", { name: "Preset classes and subjects" })).toHaveCount(0); // no branch chosen yet
    await d.getByLabel("Branch").selectOption({ label: BRANCH_NAMES[0] });
    await d.getByRole("button", { name: "Preset classes and subjects" }).click();

    const classSelect = d.getByLabel("Class 1");
    await expect(classSelect).toBeVisible();
    await expect(classSelect.locator("option", { hasText: "Primary 4 A" })).toHaveCount(1);
    await expect(classSelect.locator("option", { hasText: "Old" })).toHaveCount(0); // an archived arm is not listed
    await classSelect.selectOption({ label: "Primary 4 A" });
    await expect(d.getByRole("checkbox", { name: "Class teacher of this class" })).toBeVisible();
    await expect(d.getByRole("checkbox", { name: "Mathematics" })).toBeVisible();
    await expect(d.getByRole("checkbox", { name: "English Language" })).toBeVisible();
    await expect(d.getByRole("checkbox", { name: "Retired Subject" })).toHaveCount(0); // archived: not listed
    await expect(d.getByRole("checkbox", { name: /Art/ })).toHaveCount(0); // the class does not study it: not listed

    const scan = await new AxeBuilder({ page }).include("dialog[open]").analyze();
    expect(scan.violations).toEqual([]);

    await d.getByLabel("Role").selectOption("PARENT"); // a preset is for teaching staff only
    await expect(d.getByLabel("Class 1")).toHaveCount(0);
    await d.getByLabel("Role").selectOption("TEACHING_STAFF");
    await expect(d.getByRole("button", { name: "Preset classes and subjects" })).toBeVisible(); // (and it starts empty again)
    await d.getByRole("button", { name: "Invite to several branches" }).click();
    await expect(d.getByRole("button", { name: "Preset classes and subjects" })).toHaveCount(0); // classes belong to one branch
  });

  test("a half-filled line is explained in place and nothing is sent", async ({ page }) => {
    await openDialog(page);
    const d = dialog(page);
    await d.getByLabel("Email address").fill(uniqueEmail("half"));
    await d.getByLabel("Branch").selectOption({ label: BRANCH_NAMES[0] });
    await d.getByRole("button", { name: "Preset classes and subjects" }).click();
    await d.getByLabel("Class 1").selectOption({ label: "Primary 4 A" });
    await d.getByRole("button", { name: "Send invitation" }).click();
    await expect(d.getByText("For each class, tick class teacher or at least one subject, or remove the line.")).toBeVisible();
    await expect(dialog(page)).toBeVisible();
    expect(await db.invitation.count()).toBe(0);
    await d.getByRole("button", { name: "Leave the classes out" }).click();
    await expect(d.getByLabel("Class 1")).toHaveCount(0);
  });

  test("sending stores the preset and the pending list says so; accepting gives the class and the subjects, and the names typed, to the new teacher", async ({
    page,
  }) => {
    await openDialog(page);
    const d = dialog(page);
    const to = uniqueEmail("preset");
    await d.getByLabel("Email address").fill(to);
    await d.getByLabel("Branch").selectOption({ label: BRANCH_NAMES[0] });
    await d.getByRole("button", { name: "Preset classes and subjects" }).click();
    await d.getByLabel("Class 1").selectOption({ label: "Primary 4 A" });
    await d.getByRole("checkbox", { name: "Class teacher of this class" }).check();
    await d.getByRole("checkbox", { name: "Mathematics" }).check();
    await d.getByRole("button", { name: "Send invitation" }).click();
    await expect(dialog(page)).toBeHidden();

    await openInvitationsTab(page);
    await expect(page.getByRole("listitem").filter({ hasText: to })).toContainText("Class teacher of 1 class, 1 subject");

    const token = tokenFrom((await waitForMail(to))[0]);
    await page.context().clearCookies(); // the link is opened by the invited person, not by the administrator who sent it
    await page.goto(`/accept-invite#token=${token}`);
    await page.getByLabel("First name").fill("Mary Ann");
    await page.getByLabel("Last name").fill("Okafor");
    await page.getByLabel("Password", { exact: true }).fill(STRONG);
    await page.getByLabel("Confirm password").fill(STRONG);
    await page.getByRole("button", { name: "Create account and join" }).click();
    await expect(page.getByRole("heading", { name: "You're in" })).toBeVisible();

    const user = await db.user.findUniqueOrThrow({ where: { email: to } });
    expect(user.name).toBe("Mary Ann Okafor");
    const record = await db.staffRecord.findFirstOrThrow({ where: { userId: user.id, branchId: northId } });
    expect(record).toMatchObject({ firstName: "Mary Ann", lastName: "Okafor" });
    expect(await db.staffSubjectAssignment.count({ where: { staffRecordId: record.id, subject: { name: "Mathematics" } } })).toBe(1);
    expect(await db.classArm.count({ where: { classTeacherId: record.id } })).toBe(1);
  });
});
