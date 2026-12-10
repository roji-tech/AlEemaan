import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, seedInstance } from "../support/db";
import { signInThroughUi, clickAction } from "./helpers";

// The Academics page in a real browser (Slice P1): a branch administrator builds classes, arms and subjects and chooses what each class studies; a teacher only
// looks; a branch administrator sees no other branch's controls. Axe (WCAG 2.2 A/AA) runs on the page and each dialog in BOTH themes (the app is dark by default;
// the light theme is the `theme=light` cookie). Screenshots of the finished screens go to out/screenshots for the maintainer to look at.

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

let tag = "";
test.beforeAll(async () => {
  await seedInstance();
});
test.beforeEach(async () => {
  tag = `E2E${Date.now().toString(36).toUpperCase()}`;
});
test.afterEach(async () => {
  const where = { name: { startsWith: tag } };
  await db.subjectOffering.deleteMany({ where: { OR: [{ classGroup: where }, { subject: where }] } });
  await db.classArm.deleteMany({ where: { OR: [where, { classGroup: where }] } });
  await db.classGroup.deleteMany({ where });
  await db.subject.deleteMany({ where });
});

const dialog = (page: Page) => page.getByRole("dialog");

async function openAcademics(page: Page, role: Role = Role.ADMIN, superAdmin = false) {
  const user = await createUser({ role, superAdmin });
  await signInThroughUi(page, user);
  await page.goto("/academics");
  await expect(page.getByRole("heading", { level: 1, name: "Academics" })).toBeVisible();
  return user;
}

for (const theme of ["dark", "light"] as const) {
  test(`a branch administrator builds a class with arms and subjects (${theme} theme)`, async ({ page, baseURL }) => {
    if (theme === "light") await page.context().addCookies([{ name: "theme", value: "light", url: baseURL! }]);
    await openAcademics(page);
    await expect(page.getByRole("heading", { level: 2, name: "Classes and arms" })).toBeVisible();
    await expect(page.getByText("No classes yet.")).toBeVisible();
    await expectAccessible(page, `academics page (${theme})`);

    await page.getByRole("tab", { name: "Subjects", exact: true }).click();
    await page.getByRole("button", { name: "New subject" }).click();
    await expectAccessible(page, `new subject dialog (${theme})`);
    await dialog(page).getByLabel("Subject name").fill(`${tag} Mathematics`);
    await dialog(page).getByRole("button", { name: "Create subject" }).click();
    await expect(page.getByText(`${tag} Mathematics`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "New subject" }).click();
    await dialog(page).getByLabel("Subject name").fill(`${tag} Mathematics`);
    await dialog(page).getByRole("button", { name: "Create subject" }).click();
    await expect(dialog(page).getByText("This branch already has a subject with that name or code.")).toBeVisible(); // the server's own words, at the field
    await dialog(page).getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("tab", { name: "Classes", exact: true }).click();
    await page.getByRole("button", { name: "New class" }).click();
    await dialog(page).getByLabel("Class name").fill(`${tag} JSS 1`);
    await dialog(page).getByRole("button", { name: "Create class" }).click();
    const card = page
      .getByRole("listitem")
      .filter({ hasText: `${tag} JSS 1` })
      .first();
    await expect(card).toContainText("No subjects set");

    await clickAction(card, `Add an arm to ${tag} JSS 1`);
    await dialog(page).getByLabel("Arm name").fill("A");
    await dialog(page).getByRole("button", { name: "Add arm" }).click();
    await expect(card).toContainText("A · 0");

    await clickAction(card, `Subjects of ${tag} JSS 1`);
    await expectAccessible(page, `subjects of a class dialog (${theme})`);
    await dialog(page).getByLabel(`${tag} Mathematics`).check();
    await dialog(page).getByRole("button", { name: "Save subjects" }).click();
    await expect(card).toContainText(`${tag} Mathematics`);
    await page.screenshot({ path: `${SHOTS}/aleemaan-academics-${theme}.png`, fullPage: true });

    await clickAction(card, `Archive ${tag} JSS 1`);
    await expect(page.getByText(`${tag} JSS 1 archived.`)).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: `${tag} JSS 1` })).toHaveCount(0);
    expect(await db.classGroup.count({ where: { name: `${tag} JSS 1`, archivedAt: { not: null } } })).toBe(1); // archived, not deleted
  });
}

test("the subjects window: search, Close stays in reach, outside closes only while untouched; a subject no class studies can be deleted", async ({
  page,
}) => {
  const branch = await seedInstance();
  const names = Array.from({ length: 20 }, (_, i) => `${tag} S${String(i + 1).padStart(2, "0")}`);
  const made = [];
  for (const name of names) made.push(await db.subject.create({ data: { branchId: branch.id, name } }));
  const group = await db.classGroup.create({ data: { branchId: branch.id, name: `${tag} Basic 1` } });
  await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: group.id, subjectId: made[0].id } });
  await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: group.id, subjectId: made[5].id } });
  const arm = await db.classArm.create({ data: { branchId: branch.id, classGroupId: group.id, name: "A" } });
  await openAcademics(page, Role.ADMIN, false);

  const open = () => clickAction(page, `Subjects of ${tag} Basic 1`);
  const box = page.getByRole("dialog", { name: `Subjects of ${tag} Basic 1` });
  await open();
  await expectAccessible(page, "the subjects window with its search");
  // the class's own come first, so they are easy to untick; the rest follow
  const own = box.getByRole("group", { name: "This class studies" }).getByRole("checkbox");
  await expect(own).toHaveCount(2);
  await expect(own.first()).toHaveAccessibleName(names[0]);
  await expect(own.nth(1)).toHaveAccessibleName(names[5]);
  await expect(box.getByRole("group", { name: "Other subjects" }).getByRole("checkbox")).toHaveCount(18);
  // the header stays while the list scrolls
  await box.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(box.getByRole("button", { name: "Close" })).toBeInViewport();
  await expect(box.getByRole("heading")).toBeInViewport();
  const find = box.getByRole("searchbox", { name: "Find a subject" });
  await expect(find).toBeInViewport();
  await find.fill("s07");
  await expect(box.getByRole("checkbox")).toHaveCount(1);
  await find.fill("nothing like it");
  await expect(box).toContainText("No subject matches");
  await find.fill("");
  await expect(box.getByRole("checkbox", { name: names[0] })).toBeChecked();
  // untouched: a press outside closes it
  await page.mouse.click(3, 3);
  await expect(box).toBeHidden();
  // changed: it stays, and Close still closes
  await open();
  await box.getByRole("checkbox", { name: names[1] }).check();
  await page.mouse.click(3, 3);
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "Close" }).click();
  await expect(box).toBeHidden();

  // delete: not offered for the one a class studies; asked first for one on no class, live or archived
  await page.getByRole("tab", { name: "Subjects", exact: true }).click();
  // pressing a subject shows its classes; "Subject teachers" on the same row still opens its own window
  const classesOf = (name: string) => page.getByRole("dialog", { name: `Classes studying ${name}` });
  await page.getByRole("button", { name: `Classes studying ${names[0]}` }).click();
  await expect(classesOf(names[0])).toContainText(`${tag} Basic 1`);
  await expect(classesOf(names[0]).getByRole("link", { name: /class page of/ })).toHaveAttribute("href", `/my-classes/${arm.id}`);
  await expectAccessible(page, "the classes of a subject");
  await page.mouse.click(3, 3);
  await expect(classesOf(names[0])).toBeHidden();
  await page.getByRole("button", { name: `Classes studying ${names[3]}` }).click();
  await expect(classesOf(names[3])).toContainText("No class studies it.");
  await classesOf(names[3]).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: `Subject teachers of ${names[0]}` }).click();
  await expect(page.getByRole("dialog", { name: "Subject teachers" })).toContainText(names[0]);
  await expect(classesOf(names[0])).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: `Actions for ${names[0]}` }).click();
  await expect(page.getByRole("button", { name: `Archive ${names[0]}` })).toBeVisible();
  await expect(page.getByRole("button", { name: `Delete ${names[0]}` })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await clickAction(page, `Delete ${names[1]}`);
  const ask = page.getByRole("dialog", { name: `Delete ${names[1]}?` });
  await expectAccessible(page, "asking before a subject is deleted");
  await ask.getByRole("button", { name: `Delete ${names[1]} for good` }).click();
  await expect(page.getByText(`${names[1]} deleted.`)).toBeVisible();
  await clickAction(page, `Archive ${names[2]}`);
  await expect(page.getByText(`${names[2]} archived.`)).toBeVisible();
  await page.getByRole("button", { name: /^Archived \(/ }).click();
  await page.getByRole("button", { name: `Delete ${names[2]}` }).click();
  await page.getByRole("button", { name: `Delete ${names[2]} for good` }).click();
  await expect(page.getByText(`${names[2]} deleted.`)).toBeVisible();
  expect(await db.subject.count({ where: { id: { in: [made[1].id, made[2].id] } } })).toBe(0);

  // an archived subject a class still holds: the list says which, and offers no Delete
  await clickAction(page, `Archive ${names[0]}`);
  await expect(page.getByText(`${names[0]} archived.`)).toBeVisible();
  const archived = page.getByRole("list", { name: "Archived subjects" });
  // The list is read again after the notice and keeps whether it was open: wait for its button before deciding to press it, or the press can shut it.
  const fold = page.getByRole("button", { name: /^Archived \(/ });
  await expect(fold).toBeVisible();
  if ((await fold.getAttribute("aria-expanded")) === "false") await fold.click();
  await expect(archived).toContainText(`On 1 class: ${tag} Basic 1`);
  await expect(archived.getByRole("button", { name: `Restore ${names[0]}` })).toBeVisible();
  await expect(archived.getByRole("button", { name: `Delete ${names[0]}` })).toHaveCount(0);
  await expectAccessible(page, "the archived subjects naming their classes");
  await archived.getByRole("button", { name: `Classes studying ${names[0]}` }).click();
  await expect(classesOf(names[0])).toContainText(`${tag} Basic 1`);
  await expect(classesOf(names[0])).toContainText("The subject is archived");
});

test("a teacher sees the structure but none of the controls", async ({ page }) => {
  const branch = await seedInstance();
  await db.classGroup.create({ data: { branchId: branch.id, name: `${tag} Primary 4` } });
  const teacher = await createUser({ role: Role.TEACHING_STAFF });
  await signInThroughUi(page, teacher);
  await page.goto("/academics");
  await expect(page.getByRole("heading", { level: 1, name: "Academics" })).toBeVisible();
  await expect(page.getByText(`${tag} Primary 4`)).toBeVisible();
  await expect(page.getByRole("button", { name: /^(New|Add|Edit|Archive|Subjects)/ })).toHaveCount(0);
});

test("a branch administrator sees only their own branch, and can change it", async ({ page }) => {
  const user = await openAcademics(page, Role.ADMIN, false);
  expect(user.branchId).not.toBeNull();
  await expect(page.getByLabel("Branch")).toHaveCount(0); // one branch: nothing to choose
  await expect(page.getByRole("button", { name: "New class" })).toBeVisible();
});

test("a student or parent has no branch with staff access here", async ({ page }) => {
  const parent = await createUser({ role: Role.PARENT });
  await signInThroughUi(page, parent);
  await page.goto("/academics");
  await expect(page.getByText("You don't belong to a branch with staff access yet.")).toBeVisible();
});
