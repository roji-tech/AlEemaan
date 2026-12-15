import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0189 on screen (the maintainer, 2026-12-15): Add guardian lets a superadmin or an administrator of two branches pick a branch (or search them all), add every pupil shown with one
// click, put pupils of different branches under one guardian, and say in words what "Other" is. Desktop and phone, with axe and a 320px check.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("one guardian for pupils of two branches: the filter, Add all shown, and Other in words", async ({ page }) => {
  const home = await seedInstance();
  const other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
  const mk = (branchId: string, firstName: string, no: string) =>
    db.studentRecord.create({ data: { branchId, firstName, lastName: "Karim", gender: "MALE", admissionNo: no } });
  const [a, b] = [await mk(home.id, "Amir", "KAR/1"), await mk(other.id, "Bashir", "KAR/2")];
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, name: "Guardian Admin" }));

  await page.goto("/users?tab=guardians");
  await page.getByRole("button", { name: "Add guardian" }).click();
  const dialog = page.getByRole("dialog", { name: "Add guardian" });
  await dialog.getByLabel("Name").first().fill("Uncle Karim");
  await dialog.getByLabel("Phone").fill("08034445555");

  // The branch filter: every branch by default, one when chosen.
  const branch = dialog.getByLabel("Branch");
  await expect(branch).toBeVisible();
  await expect(dialog).toContainText("Pupils of different branches can be added to the same guardian.");
  await dialog.getByRole("searchbox", { name: "Find a pupil" }).fill("Karim");
  await expect(dialog.getByRole("list", { name: "Pupils found" }).locator(":scope > li")).toHaveCount(2);
  await branch.selectOption(other.id);
  await expect(dialog.getByRole("list", { name: "Pupils found" }).locator(":scope > li")).toHaveCount(1);
  await expect(dialog.getByRole("list", { name: "Pupils found" })).toContainText("Bashir Karim");
  await branch.selectOption("");
  await expect(dialog.getByRole("list", { name: "Pupils found" }).locator(":scope > li")).toHaveCount(2);

  // Both at once.
  await dialog.getByRole("button", { name: "Add all shown (2)" }).click();
  const chosen = dialog.getByRole("list", { name: "Chosen pupils" });
  await expect(chosen.locator(":scope > li")).toHaveCount(2);
  await expect(dialog.getByRole("button", { name: /Add all shown/ })).toHaveCount(0);

  // Other, in words.
  const relationship = chosen.getByLabel("Relationship to Amir Karim", { exact: true });
  await expect(chosen.getByLabel("Relationship to Amir Karim: in words (optional)")).toHaveCount(0);
  await relationship.selectOption("OTHER");
  await chosen.getByLabel("Relationship to Amir Karim: in words (optional)").fill("Uncle");
  await chosen.getByLabel("Relationship to Bashir Karim", { exact: true }).selectOption("MOTHER");
  await chosen.getByLabel("Relationship to Bashir Karim", { exact: true }).selectOption("OTHER");
  await chosen.getByLabel("Relationship to Bashir Karim: in words (optional)").fill("U"); // too short, said at the box
  await expect(chosen).toContainText("Say the relationship in a few words.");
  await chosen.getByLabel("Relationship to Bashir Karim: in words (optional)").fill("Family friend");

  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);

  await dialog.getByRole("button", { name: "Add guardian" }).click();
  await expect(dialog).toBeHidden();
  const links = await db.studentGuardian.findMany({ where: { guardian: { name: "Uncle Karim" } } });
  expect(links.map((l) => [l.studentId, l.branchId, l.relationship, l.relationshipNote]).sort()).toEqual(
    [
      [a.id, home.id, "OTHER", "Uncle"],
      [b.id, other.id, "OTHER", "Family friend"],
    ].sort(),
  );

  // The card shows the words.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/users?tab=guardians");
  await expect(page.getByRole("list", { name: "Guardians" })).toContainText("Uncle");
});

test("a saved relationship: Other asks for the words and saves them; Mother clears them", async ({ page }) => {
  const home = await seedInstance();
  const kid = await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Chidi", lastName: "Eze", gender: "MALE", admissionNo: "EZE/1" },
  });
  const g = await db.guardian.create({ data: { name: "Mr Eze", phone: "08036667777", phoneKey: "8036667777" } });
  await db.studentGuardian.create({ data: { studentId: kid.id, branchId: home.id, guardianId: g.id, isMain: true } });
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, name: "Guardian Admin" }));

  await page.goto("/users?tab=guardians");
  await page.getByRole("button", { name: "Open Mr Eze" }).click();
  const dialog = page.getByRole("dialog", { name: "Guardian Mr Eze" });
  await dialog.getByRole("button", { name: "Change" }).click();
  await dialog.getByLabel("Relationship to Chidi Eze", { exact: true }).selectOption("OTHER");
  await dialog.getByLabel("Relationship to Chidi Eze: in words (optional)").fill("Grandfather");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () => (await db.studentGuardian.findFirstOrThrow({ where: { guardianId: g.id } })).relationshipNote)
    .toBe("Grandfather");
  await expect(dialog).toContainText("Grandfather");

  await dialog.getByLabel("Relationship to Chidi Eze", { exact: true }).selectOption("MOTHER");
  await expect.poll(async () => (await db.studentGuardian.findFirstOrThrow({ where: { guardianId: g.id } })).relationshipNote).toBeNull();
});
