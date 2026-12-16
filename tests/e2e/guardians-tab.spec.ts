import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { clickAction, signInThroughUi } from "./helpers";

// Task 0185 on screen (the maintainer, 2026-12-14: "add guardians for students and be able to connect a guardian to multiple student and display a guardian with multiple student"): add a
// guardian with two pupils from Users > Guardians, see them named on the card, add a third inside the guardian, change a link and remove one. Desktop and phone, with axe.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
/// No sideways scrolling: what a phone shows as a squashed or cut-off screen.
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

let n = 0;
async function setUp(page: Page) {
  const branch = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN, name: "Guardian Admin" });
  for (const firstName of ["Amina", "Bilal", "Hauwa"])
    await db.studentRecord.create({
      data: { branchId: branch.id, firstName, lastName: "Sani", gender: "FEMALE", admissionNo: `TAB/${Date.now() % 100000}/${++n}` },
    });
  await signInThroughUi(page, admin);
  await page.goto("/users?tab=guardians");
  await expect(page.getByText("No guardians yet.")).toBeVisible();
  return { branch, admin };
}

const choose = async (scope: ReturnType<Page["getByRole"]>, name: string) => {
  await scope.getByRole("searchbox", { name: "Find a pupil" }).fill(name);
  await scope.getByRole("button", { name: `Add ${name} Sani` }).click();
};

test("add a guardian with two pupils, then a third, change a link and remove one", async ({ page }) => {
  await setUp(page);
  await page.getByRole("button", { name: "Add guardian" }).click();
  const add = page.getByRole("dialog", { name: "Add guardian" });
  const form = add.getByRole("form", { name: "New guardian" });

  // Nothing filled in: said at the fields.
  await form.getByRole("button", { name: "Add guardian" }).click();
  await expect(form).toContainText("Write the guardian's name.");
  await form.getByLabel("Name").first().fill("Mrs Sani");
  await form.getByLabel("Phone").fill("08034445555");
  await form.getByRole("button", { name: "Add guardian" }).click();
  await expect(form).toContainText("Find and add at least one pupil.");

  await choose(add, "Amina");
  await choose(add, "Bilal");
  const chosen = add.getByRole("list", { name: "Chosen pupils" });
  await expect(chosen.locator(":scope > li")).toHaveCount(2);
  await expect(chosen).toContainText("Will be the main contact");
  await chosen.getByLabel("Relationship to Amina Sani").selectOption("MOTHER");
  await expectAccessible(page, "the Add guardian dialog");
  await fits(page);
  await form.getByRole("button", { name: "Add guardian" }).click();
  await expect(add).toBeHidden();

  // The card names both.
  const list = page.getByRole("list", { name: "Guardians" });
  const card = list.locator(":scope > li").filter({ hasText: "Mrs Sani" });
  await expect(card).toContainText("2 children");
  const kids = card.getByRole("list", { name: "Pupils of Mrs Sani" });
  await expect(kids).toContainText("Amina Sani");
  await expect(kids).toContainText("Mother");
  await expect(kids).toContainText("Bilal Sani");
  await expectAccessible(page, "a guardian's card with children");
  await fits(page);

  // A third, from inside the guardian; those already linked cannot be picked again.
  await page.getByRole("button", { name: "Open Mrs Sani" }).click();
  const dialog = page.getByRole("dialog", { name: "Guardian Mrs Sani" });
  await dialog.getByRole("button", { name: "Add children" }).click();
  const panel = dialog.getByRole("group", { name: "Add children" });
  await panel.getByRole("searchbox", { name: "Find a pupil" }).fill("Amina");
  await expect(panel.getByRole("list", { name: "Pupils found" })).toContainText("Already linked");
  await choose(dialog, "Hauwa");
  await expectAccessible(page, "adding children to a guardian");
  await panel.getByRole("button", { name: "Add pupil", exact: true }).click();
  const children = dialog.getByRole("list", { name: "Children of Mrs Sani" });
  await expect(children.locator(":scope > li")).toHaveCount(3);

  // Change a relationship, then remove a pupil (asked first).
  await dialog.getByRole("button", { name: "Change the link with Bilal Sani" }).click();
  await expect(dialog.getByLabel("Relationship to Bilal Sani")).toBeInViewport(); // opened in sight, on a phone too
  await dialog.getByLabel("Relationship to Bilal Sani").selectOption("FATHER");
  const bilal = children.locator(":scope > li").filter({ hasText: "Bilal Sani" });
  await expect(bilal.getByText("Father", { exact: true }).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Remove from guardian" }).click();
  await expectAccessible(page, "removing a child");
  await fits(page);
  await dialog.getByRole("button", { name: "Yes, remove" }).click();
  await expect(children.locator(":scope > li")).toHaveCount(2);
  expect(await db.studentGuardian.count()).toBe(2);
  expect(await db.studentRecord.count({ where: { firstName: "Bilal" } })).toBe(1); // the pupil stays
});

test("a guardian already here is offered by phone, and a pupil's Guardians finds them by name", async ({ page }) => {
  const { branch } = await setUp(page);
  await db.guardian.create({ data: { name: "Mr Sani", phone: "08036667777", phoneKey: "8036667777" } });
  await page.getByRole("button", { name: "Add guardian" }).click();
  const add = page.getByRole("dialog", { name: "Add guardian" });
  await add.getByLabel("Phone").fill("08036667777");
  await add.getByRole("button", { name: "Use Mr Sani" }).click();
  await choose(add, "Amina");
  await add.getByRole("button", { name: "Add pupils" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole("list", { name: "Pupils of Mr Sani" })).toContainText("Amina Sani");
  expect(await db.guardian.count()).toBe(1);

  await page.goto(`/students?branch=${branch.id}&q=Hauwa`);
  await clickAction(page, "Guardians of Hauwa Sani");
  const dialog = page.getByRole("dialog", { name: "Guardians of Hauwa Sani" });
  await dialog.getByLabel("Name, phone or email").fill("mr sani");
  await dialog.getByRole("button", { name: "Find", exact: true }).click();
  await expect(dialog.getByRole("list", { name: "Guardians found" })).toContainText("Guardian of Amina Sani");
  await dialog.getByRole("button", { name: "Link Mr Sani" }).click();
  await expect(dialog.getByRole("list", { name: "Guardians of Hauwa Sani" })).toContainText("Mr Sani");
  expect(await db.studentGuardian.count()).toBe(2);
});

test("an existing guardian is chosen from the dropdown, by name and phone number", async ({ page }) => {
  await setUp(page);
  await db.guardian.create({ data: { name: "Mr Sani", phone: "08036667777", phoneKey: "8036667777" } });
  await db.guardian.create({ data: { name: "Mrs Bello", phone: "08031112222", phoneKey: "8031112222" } });
  await page.getByRole("button", { name: "Add guardian" }).click();
  const add = page.getByRole("dialog", { name: "Add guardian" });
  const toggle = add.getByRole("button", { name: "Choose an existing guardian" });
  const found = add.getByRole("list", { name: "Existing guardians" });

  // Escape closes the list and leaves the dialog open.
  await toggle.click();
  await expect(found).toContainText("Mr Sani");
  await expect(found).toContainText("08031112222");
  await page.keyboard.press("Escape");
  await expect(found).toBeHidden();
  await expect(add).toBeVisible();

  await toggle.click();
  await add.getByRole("searchbox", { name: "Search guardians" }).fill("6667777");
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await expectAccessible(page, "the guardian dropdown");
  await fits(page);
  await found.getByRole("button", { name: "Mr Sani" }).click();
  await expect(add).toContainText("08036667777");
  await choose(add, "Amina");
  await add.getByRole("button", { name: "Add pupils" }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole("list", { name: "Pupils of Mr Sani" })).toContainText("Amina Sani");
  expect(await db.guardian.count()).toBe(2);
});
