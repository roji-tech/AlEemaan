import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0187 on screen (the maintainer, 2026-12-14): a new pupil can be given several guardians at registration. A guardian already here (a sibling's) is linked, not made twice, and a
// half-filled guardian stops the save before anything is written.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("a new pupil is registered with three guardians, one of them a sibling's", async ({ page }) => {
  const branch = await seedInstance();
  const sibling = await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Amina", lastName: "Bello", gender: "FEMALE", admissionNo: "SEV/001" },
  });
  const mother = await db.guardian.create({ data: { name: "Mrs Bello", phone: "08030005555", phoneKey: "8030005555" } });
  await db.studentGuardian.create({ data: { studentId: sibling.id, branchId: branch.id, guardianId: mother.id, isMain: true } });
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, name: "Guardian Admin" }));

  await page.goto(`/students?branch=${branch.id}`);
  await page.getByRole("button", { name: "New student" }).click();
  const dialog = page.getByRole("dialog", { name: "New student" });
  await dialog.getByLabel("First name", { exact: true }).fill("Musa");
  await dialog.getByLabel("Last name").fill("Bello");
  await dialog.getByLabel("Gender").selectOption("MALE");
  await dialog.getByLabel("Guardian name (optional)").fill("Mr Bello");
  await dialog.getByLabel("Guardian phone (optional)").fill("08030006666");

  await dialog.getByRole("button", { name: "Add another guardian" }).click();
  const second = dialog.getByRole("group", { name: "Guardian 2" });
  await second.getByLabel("Name").fill("Mrs Bello");
  // No phone or email yet: nothing is saved.
  await dialog.getByRole("button", { name: "Register student" }).click();
  await expect(second).toContainText("Give the guardian's phone number or e-mail address.");
  expect(await db.studentRecord.count({ where: { firstName: "Musa" } })).toBe(0);
  await second.getByLabel("Phone").fill("08030005555");
  await second.getByLabel("Relationship (optional)").selectOption("MOTHER");

  await dialog.getByRole("button", { name: "Add another guardian" }).click();
  const third = dialog.getByRole("group", { name: "Guardian 3" });
  await third.getByLabel("Name").fill("Uncle Sani");
  await third.getByLabel("Email").fill("sani@example.com");

  await page.setViewportSize({ width: 320, height: 640 }); // the narrowest common phone
  const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await dialog.getByRole("button", { name: "Register student" }).click();
  await expect(dialog).toBeHidden();
  const links = await db.studentGuardian.findMany({
    where: { student: { firstName: "Musa" } },
    select: { isMain: true, relationship: true, guardian: { select: { id: true, name: true } } },
  });
  expect(links.map((l) => l.guardian.name).sort()).toEqual(["Mr Bello", "Mrs Bello", "Uncle Sani"]);
  expect(links.filter((l) => l.isMain).map((l) => l.guardian.name)).toEqual(["Mr Bello"]);
  expect(links.find((l) => l.guardian.name === "Mrs Bello")).toMatchObject({ relationship: "MOTHER", guardian: { id: mother.id } });
  expect(await db.guardian.count()).toBe(3); // the sibling's mother is not made a second time
});

test("on New student, guardians already here are chosen from the dropdown, each only once", async ({ page }) => {
  const branch = await seedInstance();
  const sibling = await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Amina", lastName: "Bello", gender: "FEMALE", admissionNo: "SEV/001" },
  });
  const guardian = (name: string, phone: string) => db.guardian.create({ data: { name, phone, phoneKey: phone.slice(1) } });
  const mother = await guardian("Mrs Bello", "08030005555");
  const father = await guardian("Mr Bello", "08030006666");
  for (const g of [mother, father])
    await db.studentGuardian.create({
      data: { studentId: sibling.id, branchId: branch.id, guardianId: g.id, isMain: g.id === mother.id },
    });
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, name: "Guardian Admin" }));

  await page.goto(`/students?branch=${branch.id}`);
  await page.getByRole("button", { name: "New student" }).click();
  const dialog = page.getByRole("dialog", { name: "New student" });
  await dialog.getByLabel("First name", { exact: true }).fill("Musa");
  await dialog.getByLabel("Last name").fill("Bello");
  await dialog.getByLabel("Gender").selectOption("MALE");

  const main = dialog.getByRole("group", { name: "Main guardian" });
  await main.getByRole("button", { name: "Choose an existing guardian" }).click();
  await expect(main.getByRole("list", { name: "Existing guardians" }).getByRole("listitem")).toHaveCount(2);
  await main.getByRole("button", { name: "Mrs Bello" }).click();
  await expect(main).toContainText("08030005555");

  await dialog.getByRole("button", { name: "Add another guardian" }).click();
  const second = dialog.getByRole("group", { name: "Guardian 2" });
  await second.getByRole("button", { name: "Choose an existing guardian" }).click();
  const found = second.getByRole("list", { name: "Existing guardians" });
  // The main guardian is not offered a second time.
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 640 });
  const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await found.getByRole("button", { name: "Mr Bello" }).click();
  await expect(second).toContainText("Mr Bello");

  await dialog.getByRole("button", { name: "Register student" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => db.studentGuardian.count({ where: { student: { firstName: "Musa" } } })).toBe(2);
  const links = await db.studentGuardian.findMany({
    where: { student: { firstName: "Musa" } },
    select: { isMain: true, guardianId: true },
  });
  expect(links.filter((l) => l.isMain).map((l) => l.guardianId)).toEqual([mother.id]);
  expect(links.map((l) => l.guardianId).sort()).toEqual([mother.id, father.id].sort());
  expect(await db.guardian.count()).toBe(2);
});
