import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0195 on screen (the maintainer, 2026-12-18: "add multiple guardians at once by file uploading, then we start connecting them to students afterwards; the system also displays a warning
// about the number of guardians yet to be connected"): a file of guardians with no admission numbers, the warning and the count on the tab, the filter, and connecting a pupil makes the count
// fall. A branch administrator throughout: the guardians belong to their branch until a pupil is connected. Desktop and phone, with axe and the 320 px width.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

const dialog = (page: Page) => page.getByRole("dialog").first();
const summary = (page: Page) =>
  dialog(page)
    .getByRole("status")
    .filter({ hasText: /rows?:/ });

test("a file of guardians with no pupils: the warning counts them, the filter lists them, connecting a pupil makes the count fall", async ({
  page,
}) => {
  const branch = await seedInstance();
  await db.studentRecord.create({
    data: { branchId: branch.id, firstName: "Amina", lastName: "Sani", gender: "FEMALE", admissionNo: "UNC/1" },
  });
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: false }));

  await page.goto("/users?tab=guardians");
  await expect(page.getByText("No guardians yet.")).toBeVisible();
  await expect(page.getByText(/not connected to any pupil yet/)).toHaveCount(0); // nothing to warn about

  // A file with no pupil column at all.
  await page.getByRole("button", { name: "Add many" }).click();
  const csv = ["Guardian,Phone", "Mrs Sani,08031112222", "Mr Okoro,08033334444", "Mrs Bello,08035556666", ""].join("\n");
  await dialog(page)
    .getByLabel("CSV or Excel file")
    .setInputFiles({ name: "guardians.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(summary(page)).toContainText("3 rows: 3 ready, 0 with problems");
  await dialog(page).getByRole("button", { name: "Save all 3 rows" }).click();
  await expect(page.getByText("3 guardian rows added.")).toBeVisible();

  // The warning, and the count on the tab.
  await expect(page.getByText("3 guardians are not connected to any pupil yet.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Guardians (3 to connect)" })).toBeVisible();
  await expectAccessible(page, "the warning on the Guardians tab");
  await page.setViewportSize({ width: 320, height: 640 });
  await fits(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  // The filter lists only them, each saying so.
  await page.getByRole("button", { name: "Show them" }).click();
  await expect(page.getByLabel("1 set")).toBeVisible(); // the Filters button says one filter is on
  await expect(page.getByText("No pupil yet")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Show them" })).toHaveCount(0); // already showing them

  // One of them, opened: it says there is no pupil, offers no code, and connecting a pupil changes that.
  await page.getByRole("button", { name: "Open Mrs Sani" }).click();
  const guardian = page.getByRole("dialog", { name: "Guardian Mrs Sani" });
  await expect(guardian.getByText(/No pupil is connected to this guardian yet/).first()).toBeVisible();
  await expect(guardian.getByRole("button", { name: "Make code" })).toHaveCount(0);
  await expect(guardian.getByRole("button", { name: "Edit details" })).toBeVisible();
  await expectAccessible(page, "a guardian with no pupil yet");
  await guardian.getByRole("button", { name: "Add children" }).click();
  const panel = guardian.getByRole("group", { name: "Add children" });
  await panel.getByRole("searchbox", { name: "Find a pupil" }).fill("Amina");
  await panel.getByRole("button", { name: "Add Amina Sani" }).click();
  await panel.getByRole("button", { name: "Add pupil", exact: true }).click();
  await expect(guardian.getByRole("list", { name: "Children of Mrs Sani" }).locator(":scope > li")).toHaveCount(1);
  await expect(guardian.getByRole("button", { name: "Make code" })).toBeVisible(); // there is a pupil to open now

  // Back on the list: one fewer to connect.
  await page.keyboard.press("Escape");
  await expect(page.getByText("2 guardians are not connected to any pupil yet.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Guardians (2 to connect)" })).toBeVisible();
  await expect(page.getByText("No pupil yet")).toHaveCount(2);
  await expectAccessible(page, "the list after connecting one");
  await fits(page);

  const rows = await db.guardian.findMany({
    select: { name: true, registeredBranchId: true, _count: { select: { children: true } } },
    orderBy: { name: "asc" },
  });
  expect(rows.map((g) => [g.name, g.registeredBranchId, g._count.children])).toEqual([
    ["Mr Okoro", branch.id, 0],
    ["Mrs Bello", branch.id, 0],
    ["Mrs Sani", branch.id, 1],
  ]);
});
