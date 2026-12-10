import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { currentTheme, setTheme } from "../support/theme";
import { clickAction, signInThroughUi } from "./helpers";

// Task 0162 release 2 in a real browser: make categories, put an arm in one, set a subject by category, and copy it to another class.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});

async function sound(page: Page, where: string) {
  const own = await currentTheme(page);
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
      results.violations.map((v) => `${v.id} [${v.impact}] ${v.help}`),
      `${where}, ${theme}`,
    ).toEqual([]);
  }
  await setTheme(page, own);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(
    0,
  );
}

test("an administrator makes categories, puts an arm in one, sets a subject by category and copies it to another class", async ({
  page,
}) => {
  const branch = await seedInstance();
  const physics = await db.subject.create({ data: { branchId: branch.id, name: "Physics E2E" } });
  const groups = [];
  for (const [i, name] of ["SSS E2E 1", "SSS E2E 2"].entries()) {
    const group = await db.classGroup.create({ data: { branchId: branch.id, name, sortOrder: i } });
    await db.classArm.create({ data: { branchId: branch.id, classGroupId: group.id, name: "A" } });
    await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: group.id, subjectId: physics.id } });
    groups.push(group);
  }
  const user = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, user);
  await page.goto(`/academics?tab=classes&branch=${branch.id}`);

  await page.getByRole("button", { name: "Categories", exact: true }).click();
  const categories = page.getByRole("dialog", { name: "Categories" });
  for (const name of ["Science", "Art"]) {
    await categories.getByRole("button", { name: "New category" }).click();
    await categories.getByLabel("Name").fill(name);
    await categories.getByRole("button", { name: "Add category" }).click();
    await expect(categories.getByText(`${name} added.`)).toBeVisible();
  }
  await sound(page, "the categories window");
  await categories.getByRole("button", { name: "Close", exact: true }).last().click();

  await page.getByRole("button", { name: "Edit arm A of SSS E2E 1" }).click();
  const arm = page.getByRole("dialog", { name: "Edit arm A" });
  await arm.getByLabel("Category").selectOption({ label: "Science" });
  await arm.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Edit arm A of SSS E2E 1" })).toContainText("Science");

  await clickAction(page, "Subjects by category for SSS E2E 1");
  const first = page.getByRole("dialog", { name: "Subjects by category: SSS E2E 1" });
  // opening the boxes saves nothing
  await first.getByRole("button", { name: "Physics E2E: choose categories" }).click();
  await expect(first.getByText("Every arm still studies it until you pick a category.")).toBeVisible();
  expect(await db.subjectOfferingCategory.count()).toBe(0);
  await first.getByLabel("Science").selectOption("required");
  await expect(first.getByText("Physics E2E is set by category.")).toBeVisible();
  await sound(page, "the subjects by category window");
  await first.getByRole("button", { name: "Close", exact: true }).last().click();

  await clickAction(page, "Subjects by category for SSS E2E 2");
  const second = page.getByRole("dialog", { name: "Subjects by category: SSS E2E 2" });
  await second.getByLabel("Copy from another class").selectOption({ label: "SSS E2E 1" });
  await second.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(second.getByText("1 subject copied from SSS E2E 1.")).toBeVisible();
  await expect(second.getByLabel("Science")).toHaveValue("required");
  expect(await db.subjectOfferingCategory.count()).toBe(2);
});
