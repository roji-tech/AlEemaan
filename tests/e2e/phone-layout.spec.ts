import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { PUPIL_SECRET, publishedWorld } from "../support/published-result";
import { resultsWorld } from "../support/results-world";
import { setTheme } from "../support/theme";
import { signInThroughUi } from "./helpers";

// What a person on a small phone can see and reach (task 0197): no page slides sideways, what does not fit says so, and marks are entered without swiping a table.

const PHONE = { width: 360, height: 760 };
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/// How far the page is wider than the screen. Measured against the screen's own width: Chrome widens `innerWidth` to fit what overflows.
const spill = (page: Page) => page.evaluate((width) => document.documentElement.scrollWidth - width, PHONE.width);

test.afterAll(async () => {
  await resetDatabase();
});

async function openPortal(page: Page, admissionNo: string) {
  await page.goto("/portal");
  await page.fill("#admissionNo", admissionNo);
  await page.fill("#secret", PUPIL_SECRET);
  await page.click("button:has-text('Access Student Portal')");
  await expect(page.getByRole("tablist", { name: "Student Portal Sections" })).toBeVisible();
}

test("choosing the section that is already open leaves it open, not loading for ever", async ({ page }) => {
  const { w } = await publishedWorld();
  await openPortal(page, w.student.admissionNo);
  const results = page.getByRole("tab", { name: "Academic Results" });
  const card = page.getByRole("article", { name: /^Report card for/ });
  await results.click();
  await expect(card).toBeVisible();
  await results.click();
  await expect(card).toBeVisible();
  await expect(page.getByText("Loading student records...")).toHaveCount(0);
});

test("where the report card table fits, nothing is said about swiping", async ({ page, isMobile }) => {
  test.skip(isMobile, "a wide screen");
  const { w } = await publishedWorld();
  await openPortal(page, w.student.admissionNo);
  await page.getByRole("tab", { name: "Academic Results" }).click();
  await expect(page.getByRole("article", { name: /^Report card for/ })).toBeVisible();
  await expect(page.getByText("Swipe sideways to see the whole table.")).toHaveCount(0);
});

test.describe("on a 360 px phone", () => {
  test.use({ viewport: PHONE });
  test.beforeEach(async ({ isMobile }) => {
    test.skip(!isMobile, "a phone's layout");
  });

  test("the overview is no wider than the screen when a branch has a long name", async ({ page }) => {
    await resetDatabase();
    await seedInstance();
    await db.branch.create({ data: { name: "Secondary (English) Annex at the Ring Road Campus, Ibadan North West" } });
    const admin = await createUser({ role: Role.ADMIN });
    await signInThroughUi(page, admin);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect.poll(() => spill(page)).toBeLessThanOrEqual(0);
  });

  test("the portal says there are more sections, every one can be reached, and arrow keys move between them", async ({ page }) => {
    const { w } = await publishedWorld();
    await openPortal(page, w.student.admissionNo);
    const strip = page.getByRole("tablist", { name: "Student Portal Sections" });
    await expect.poll(() => spill(page)).toBeLessThanOrEqual(0);
    // the shared strip fades the edge that has more
    await expect(strip.locator("xpath=following-sibling::span[last()]")).toHaveCSS("opacity", "1");
    await strip.getByRole("tab", { name: "Overview" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(strip.getByRole("tab", { name: "Academic Results" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    const last = strip.getByRole("tab").last();
    await expect(last).toHaveAttribute("aria-selected", "true");
    await expect(last).toBeInViewport({ ratio: 1 });
  });

  test("a long class name does not push the results page sideways, and the report card says it can be swiped", async ({ page }) => {
    const { w } = await publishedWorld();
    await db.classGroup.update({ where: { id: w.group.id }, data: { name: "Senior Secondary Science Class Three" } });
    await openPortal(page, w.student.admissionNo);
    await page.getByRole("tab", { name: "Academic Results" }).click();
    await expect(page.getByLabel("Select Academic Term:")).toBeVisible();
    await expect(page.getByRole("article", { name: /^Report card for/ })).toBeVisible();
    await expect.poll(() => spill(page)).toBeLessThanOrEqual(0);
    await expect(page.getByText("Swipe sideways to see the whole table.")).toBeVisible();
    for (const theme of ["dark", "light"]) {
      await setTheme(page, theme);
      const found = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(
        found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
        `${theme} theme`,
      ).toEqual([]);
    }
  });

  for (const theme of ["dark", "light"] as const)
    test(`marks are entered one pupil at a time, with nothing to swipe, and saved (${theme} theme)`, async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "theme", value: theme, url: baseURL! }]);
      await resetDatabase();
      const branch = await seedInstance();
      const w = await resultsWorld(branch.id, "Phone");
      const teacher = await createUser({ role: Role.TEACHING_STAFF, name: "Tola Teacher" });
      const staff = await db.staffRecord.create({
        data: { branchId: branch.id, userId: teacher.id, category: "TEACHING", firstName: "Tola", lastName: "Teacher" },
      });
      await db.staffSubjectAssignment.create({
        data: { branchId: branch.id, staffRecordId: staff.id, subjectId: w.subject.id, classArmId: w.arm.id },
      });
      await signInThroughUi(page, teacher);
      await page.goto("/results");
      await page.getByLabel("Class and subject").selectOption({ label: `${w.group.name} A · ${w.subject.name}` });
      const region = page.getByRole("region", { name: "Marks entry" });
      await expect(region).toBeVisible();
      expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await expect.poll(() => spill(page)).toBeLessThanOrEqual(0);

      const row = page.getByRole("row").filter({ hasText: w.student.lastName });
      for (const [name, mark] of [
        [/Test 1$/, "15"],
        [/Test 2$/, "10"],
        [/Exam$/, "40"],
      ] as const) {
        const box = row.getByLabel(name);
        const where = (await box.boundingBox())!;
        expect(where.x).toBeGreaterThanOrEqual(0);
        expect(where.x + where.width).toBeLessThanOrEqual(PHONE.width);
        expect(where.height).toBeGreaterThanOrEqual(44);
        await box.fill(mark);
      }
      await expect(row.getByRole("cell").nth(3)).toHaveText("65");
      await expect(row.getByRole("cell").nth(4)).toHaveText("C");
      const found = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      await page.getByRole("button", { name: "Save drafts" }).click();
      await expect(page.getByText("Saved: 1 added, 0 changed, 0 removed.")).toBeVisible();
    });
});
