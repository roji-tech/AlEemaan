import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0179 in a real browser: from a subject's row on Academics > Subjects, put it on classes.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const empty = async () => {
  await db.subjectOffering.deleteMany();
  await db.studentEnrollment.updateMany({ data: { classArmId: null } });
  await db.classArm.deleteMany();
  await db.classGroup.deleteMany();
  await db.subject.deleteMany();
};
test.beforeEach(async () => {
  await seedInstance();
  await empty();
});
test.afterAll(empty);

test("a subject no class studies is put on two classes from its row, and the one that has it cannot be unticked", async ({ page }) => {
  const branch = await seedInstance();
  const subject = await db.subject.create({ data: { branchId: branch.id, name: "Arabic E2E" } });
  const groups = [];
  for (const [i, name] of ["JSS E2E 1", "JSS E2E 2", "JSS E2E 3"].entries())
    groups.push(await db.classGroup.create({ data: { branchId: branch.id, name, sortOrder: i } }));
  const user = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, user);
  await page.goto("/academics");
  await page.getByRole("tab", { name: "Subjects", exact: true }).click();

  const add = page.getByRole("button", { name: "Add Arabic E2E to classes" });
  await expect(page.getByText("No class yet")).toBeVisible();
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add to classes" });
  await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id} [${v.impact}] ${v.help}`)).toEqual([]);

  await dialog.getByLabel("Select all").check();
  await expect(dialog.getByRole("button", { name: "Add to 3 classes" })).toBeEnabled();
  await dialog.getByLabel("JSS E2E 3").uncheck();
  await dialog.getByRole("button", { name: "Add to 2 classes" }).click();
  await expect(page.getByText("Arabic E2E added to 2 classes.")).toBeVisible();
  await expect(page.getByText("2 classes", { exact: true })).toBeVisible();
  const placed = await db.subjectOffering.findMany({ where: { subjectId: subject.id }, select: { classGroupId: true } });
  expect(placed.map((o) => o.classGroupId).sort()).toEqual([groups[0].id, groups[1].id].sort());

  await add.click();
  await expect(dialog.getByLabel("JSS E2E 1 (already studies it)")).toBeChecked();
  await expect(dialog.getByLabel("JSS E2E 1 (already studies it)")).toBeDisabled();
  await expect(dialog.getByLabel("JSS E2E 3")).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
