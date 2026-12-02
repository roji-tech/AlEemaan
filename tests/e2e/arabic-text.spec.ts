import "../support/env";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0138 on screen: the optional "Arabic name" box on the subject and pupil forms (typed right to left), the text beside the name on the list, and a blank box being fine. Desktop and
// phone, axe.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

const dialog = (page: Page) => page.getByRole("dialog");

test("a subject and a pupil take an optional Arabic name, shown beside the English one", async ({ page }) => {
  const branch = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Arabic Admin" });
  await signInThroughUi(page, admin);

  await page.goto(`/academics?tab=subjects&branch=${branch.id}`);
  await page.getByRole("button", { name: "New subject" }).click();
  await dialog(page).getByLabel("Subject name").fill("Hadith");
  const box = dialog(page).getByLabel("Arabic name (optional)");
  await expect(box).toHaveAttribute("dir", "rtl");
  await box.fill("الحديث");
  await expectAccessible(page, "the new subject dialog");
  await dialog(page).getByRole("button", { name: "Create subject" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Hadith" }).getByText("الحديث")).toBeVisible();
  // left blank: saved all the same
  await page.getByRole("button", { name: "New subject" }).click();
  await dialog(page).getByLabel("Subject name").fill("English");
  await dialog(page).getByRole("button", { name: "Create subject" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "English" })).toBeVisible();
  expect((await db.subject.findFirstOrThrow({ where: { name: "English" } })).arabicText).toBeNull();

  await page.goto("/students");
  await page.getByRole("button", { name: "New student" }).click();
  await dialog(page).getByLabel("First name", { exact: true }).fill("Amina");
  await dialog(page).getByLabel("Last name").fill("Yusuf");
  await dialog(page).getByLabel("Gender").selectOption("FEMALE");
  await dialog(page).getByLabel("Arabic name (optional)").fill("أمينة يوسف");
  await dialog(page).getByRole("button", { name: "Register student" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "Amina Yusuf" });
  await expect(row.getByText("أمينة يوسف")).toBeVisible();
  await expectAccessible(page, "the pupil list with an Arabic name");
  expect((await db.studentRecord.findFirstOrThrow({ where: { firstName: "Amina" } })).arabicText).toBe("أمينة يوسف");
});
