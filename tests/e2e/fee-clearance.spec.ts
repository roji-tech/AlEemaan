import "../support/env";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { resultsWorld } from "../support/results-world";
import { signInThroughUi } from "./helpers";

// Task 0191 on screen (the maintainer, 2026-12-15: "mark students that have been cleared in terms of payment ... so we can identify them during result generation and parent PIN handout"): Finance >
// Clearance marks pupils; the report-card screen and the access-slip dialog show who is cleared and can pick only them. Desktop and phone, with axe and a 320px check.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

async function setUp(page: Page) {
  const branch = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Clearance Admin" });
  const w = await resultsWorld(branch.id);
  const second = await db.studentRecord.create({
    data: {
      branchId: branch.id,
      firstName: "Bilal",
      lastName: w.student.lastName,
      gender: "MALE",
      admissionNo: `${w.student.admissionNo}-2`,
    },
  });
  await db.studentEnrollment.create({
    data: { branchId: branch.id, studentId: second.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  await signInThroughUi(page, admin);
  return { branch, w, second };
}

test("Finance > Clearance: a paid invoice is a hint, a person marks, the count and the database follow, and it can be undone", async ({
  page,
}) => {
  const { branch, w, second } = await setUp(page);
  await db.invoice.create({
    data: {
      branchId: branch.id,
      studentId: w.student.id,
      periodId: w.period.id,
      invoiceNo: "INV-E2E-1",
      totalAmount: 1000,
      amountPaid: 1000,
      status: "PAID",
    },
  });
  await page.goto(`/finance?branch=${branch.id}&tab=clearance`);
  const tab = page.getByRole("tab", { name: "Clearance", exact: true });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  const list = page.getByRole("list", { name: "Pupils" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("status").filter({ hasText: "cleared for" })).toContainText("0 of 2 pupils cleared for 1st Term");
  await expect(list.getByRole("listitem").filter({ hasText: "Amina" })).toContainText("Invoice paid");
  await expect(list.getByRole("listitem").filter({ hasText: "Bilal" })).toContainText("No invoice");
  await expect(page.getByRole("button", { name: "Mark cleared (0)" })).toBeDisabled();

  // A whole class at 320px: nothing is wider than the screen, and it is accessible.
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits(page)).toBe(true);
  await expectAccessible(page, "the clearance tab at 320px");
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole("button", { name: "Select fully paid" }).click();
  await page.getByRole("button", { name: "Mark cleared (1)" }).click();
  await expect(page.getByText("1 pupil marked as cleared.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "cleared for" })).toContainText("1 of 2 pupils cleared for 1st Term");
  await expect(list.getByRole("listitem").filter({ hasText: "Amina" })).toContainText("Cleared");
  expect((await db.feeClearance.findMany()).map((c) => c.studentId)).toEqual([w.student.id]);

  // A pupil whose fees are settled outside invoices (books, uniform) is marked by hand.
  await list.getByRole("listitem").filter({ hasText: "Bilal" }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Mark cleared (1)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "cleared for" })).toContainText("2 of 2 pupils");
  await list.getByRole("listitem").filter({ hasText: "Bilal" }).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Remove mark (1)" }).click();
  await expect(page.getByRole("status").filter({ hasText: "cleared for" })).toContainText("1 of 2 pupils");
  expect(await db.feeClearance.count({ where: { studentId: second.id } })).toBe(0);
  await expectAccessible(page, "the clearance tab");
});

test("report cards and access slips show who is cleared and can pick only them", async ({ page }) => {
  const { branch, w, second } = await setUp(page);
  await db.feeClearance.create({
    data: { branchId: branch.id, studentId: w.student.id, periodId: w.period.id, clearedByUserId: (await db.user.findFirstOrThrow()).id },
  });

  // Report cards: the class says how many are cleared, and the chosen pupil carries the mark.
  await page.goto("/results");
  const cardsTab = page.getByRole("tab", { name: "Report cards", exact: true });
  await expect(async () => {
    await cardsTab.click();
    await expect(cardsTab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await page.getByLabel("Class").selectOption({ label: `${w.group.name} A` });
  await expect(page.getByText("1 of 2 cleared for fees this term.")).toBeVisible();
  await page.getByLabel("Student").selectOption({ label: `${w.student.firstName} ${w.student.lastName}` });
  await expect(page.getByText("Fees cleared", { exact: true })).toBeVisible();
  await page.getByLabel("Student").selectOption({ label: `${second.firstName} ${second.lastName}` });
  await expect(page.getByText("Fees not cleared", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Download class PDF" }).click();
  const bulk = page.getByRole("dialog", { name: /Download class PDF/ });
  await expect(bulk).toContainText("2 of 2 selected");
  await bulk.getByRole("button", { name: "Select cleared" }).click();
  await expect(bulk).toContainText("1 of 2 selected");
  await expect(bulk.getByLabel(new RegExp(w.student.firstName))).toBeChecked();
  await expect(bulk.getByLabel(new RegExp(second.firstName))).not.toBeChecked();
  await expectAccessible(page, "the report-card bulk dialog");
  await bulk.getByRole("button", { name: "Close", exact: true }).first().click();

  // Access slips: the count says so, and "only cleared" makes slips for those pupils alone.
  await page.goto(`/students?branch=${branch.id}`);
  await page.getByRole("button", { name: "Print access slips" }).click();
  const sheet = page.getByRole("dialog", { name: "Print access slips" });
  await sheet.getByLabel("Class", { exact: true }).selectOption({ label: w.group.name });
  await expect(sheet).toContainText("2 pupils in");
  await expect(sheet).toContainText("1 of 2 cleared for fees this term");
  await sheet.getByLabel("Pupils", { exact: true }).selectOption({ label: "Only pupils cleared for fees (1)" });
  await expect(sheet).toContainText("1 pupil in");
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits(page)).toBe(true);
  await expectAccessible(page, "the slips dialog at 320px");
  await page.setViewportSize({ width: 1280, height: 800 });
  await sheet.getByRole("button", { name: "Make pupil and guardian codes for 1" }).click();
  const slips = sheet.getByRole("list", { name: "Access slips" });
  await expect(slips.getByRole("listitem")).toHaveCount(1);
  await expect(slips).toContainText(w.student.firstName);
  await expect(slips).toContainText("Fees cleared");
  expect((await db.studentRecord.findUniqueOrThrow({ where: { id: second.id } })).pupilCodeAt).toBeNull();
  // The printed sheet is the slip alone: the mark is not drawn there.
  const printed = page.locator("[data-slip-sheet]");
  await expect(printed).not.toContainText("Fees cleared");
  await expect(printed).not.toContainText("not cleared");
});
