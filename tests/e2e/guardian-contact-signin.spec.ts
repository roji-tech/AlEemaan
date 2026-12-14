import { Gender } from "@prisma/client";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { seedCurrentTerms } from "../support/terms";

// Task 0188 in a real browser, desktop and phone: a parent types their phone number and their code, and reaches both children. The narrowest phones must not scroll sideways.

test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
});

test("a parent signs in with their phone number and code and can switch between their children", async ({ page }) => {
  const branch = await seedInstance();
  await seedCurrentTerms();
  const guardian = await db.guardian.create({ data: { name: "Mrs Yusuf", phone: "08030001111", phoneKey: "8030001111" } });
  for (const [firstName, admissionNo] of [
    ["Amina", "CONTACT/1"],
    ["Bilal", "CONTACT/2"],
  ] as const) {
    const child = await db.studentRecord.create({
      data: { branchId: branch.id, firstName, lastName: "Yusuf", gender: Gender.FEMALE, admissionNo },
    });
    await db.studentGuardian.create({ data: { studentId: child.id, branchId: branch.id, guardianId: guardian.id, isMain: true } });
  }
  const admin = await loginAs(await createUser({ role: Role.ADMIN }));
  const made = await api(`/api/v1/guardians/${guardian.id}/access-code`, {
    method: "POST",
    cookie: cookieHeader(admin.token!),
    body: {},
  });
  expect(made.status, made.text).toBe(200);
  const { code } = made.json.data as { code: string };

  await page.goto("/portal");
  const noSideways = async (what: string) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
      `${what} scrolls sideways`,
    ).toBe(true);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  await noSideways("the sign-in card");
  await page.fill("#admissionNo", "0803 000 1111");
  await page.fill("#secret", code);
  await page.click("button:has-text('Access Student Portal')");
  await expect(page.getByRole("tablist", { name: "Student Portal Sections" })).toBeVisible();
  await page.setViewportSize(size);

  const siblings = page.locator("#siblingSelect");
  await expect(siblings).toContainText("Amina Yusuf");
  await expect(siblings).toContainText("Bilal Yusuf");
  await noSideways("the parent's portal");
});
