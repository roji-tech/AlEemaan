import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// Task 0190 on screen (the maintainer, 2026-12-15: "is it possible to use excel or csv to load in?"): Users > Guardians > Add many. A file of guardians and their children is reviewed row by row,
// a wrong admission number is said on its row and fixed in the grid, and the whole list is saved. Desktop and phone, with axe and a 320px check.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
});

const dialog = (page: Page) => page.getByRole("dialog").first();
const summary = (page: Page) =>
  dialog(page)
    .getByRole("status")
    .filter({ hasText: /rows?:/ });

test("a file of guardians and children: reviewed, a wrong admission number fixed in the grid, then saved", async ({ page }) => {
  const branch = await seedInstance();
  const kids = new Map<string, string>();
  for (const [firstName, admissionNo] of [
    ["Amir", "BLK/1"],
    ["Bashir", "BLK/2"],
    ["Chidi", "BLK/3"],
  ])
    kids.set(
      admissionNo,
      (await db.studentRecord.create({ data: { branchId: branch.id, firstName, lastName: "Bello", gender: "MALE", admissionNo } })).id,
    );
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: false }));

  await page.goto("/users?tab=guardians");
  await page.getByRole("button", { name: "Add many" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Add guardians in bulk" })).toBeVisible();

  const csv = [
    "Guardian,Phone,Email,Pupil admission number,Relationship,Main contact",
    "Mrs Bello,08031112222,,BLK/1,Mother,yes",
    "Mrs Bello,08031112222,,BLK/2,Mother,",
    "Uncle Sani,,sani@example.com,BLK/9,Uncle,", // no such pupil
    "",
  ].join("\n");
  await dialog(page)
    .getByLabel("CSV or Excel file")
    .setInputFiles({ name: "guardians.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(summary(page)).toContainText("3 rows: 2 ready, 1 with problems");
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(dialog(page).getByText(/no pupil with admission number BLK\/9/i)).toBeVisible();

  await dialog(page).getByRole("button", { name: "Edit the 1 problem row" }).click();
  await dialog(page).getByLabel("Pupil admission number, row 4").fill("BLK/3");
  await dialog(page).getByRole("button", { name: "Check the rows" }).click();
  await expect(summary(page)).toContainText("3 rows: 3 ready, 0 with problems");
  await dialog(page).getByRole("button", { name: "Save all 3 rows" }).click();
  await expect(page.getByText("3 guardian links added.")).toBeVisible();

  expect(await db.guardian.count()).toBe(2); // Mrs Bello once, with two children
  const bello = await db.guardian.findFirstOrThrow({ where: { name: "Mrs Bello" }, include: { children: true } });
  expect(bello.children.map((c) => c.studentId).sort()).toEqual([kids.get("BLK/1")!, kids.get("BLK/2")!].sort());
  const sani = await db.studentGuardian.findFirstOrThrow({ where: { guardian: { name: "Uncle Sani" } } });
  expect([sani.studentId, sani.relationship, sani.relationshipNote]).toEqual([kids.get("BLK/3")!, "OTHER", "Uncle"]);
  await expect(page.getByRole("list", { name: "Guardians" })).toContainText("Mrs Bello");
});
