import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0155 on screen, desktop and phone: the bar appears for staff of a branch whose current term ends within ten days, stays while scrolling, hides for the day, and says nothing otherwise.

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

/// A calendar day from today, on this machine's calendar (the browser's too), stored as the app stores dates: midnight UTC.
const day = (from: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + from));
};

async function currentTerm(branchId: string, endsIn: number) {
  const session = await db.academicSession.create({
    data: { branchId, label: "2026/2027", startDate: day(-90), endDate: day(200), status: "ACTIVE" },
  });
  await db.academicPeriod.create({
    data: { branchId, sessionId: session.id, ordinal: 1, label: "1st Term", startDate: day(-90), endDate: day(endsIn), isCurrent: true },
  });
}

test("five days left: staff see it on every page, it stays at the top, and × hides it for the day", async ({ page }) => {
  const branch = await seedInstance();
  await currentTerm(branch.id, 5);
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, admin);
  const bar = page.getByRole("region", { name: "Term ending soon" });
  await expect(bar).toContainText("1st Term ends in 5 days");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.goto("/academics");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeInViewport();
  await bar.getByRole("button", { name: "Hide until tomorrow" }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Academics" })).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("nothing with more than ten days left, and nothing about another branch", async ({ page }) => {
  const home = await seedInstance();
  const other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } } });
  await currentTerm(home.id, 11);
  await currentTerm(other.id, 3);
  const teacher = await createUser({ role: Role.TEACHING_STAFF });
  await signInThroughUi(page, teacher);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Term ending soon" })).toHaveCount(0);
});
