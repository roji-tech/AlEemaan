import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi, toasts } from "./helpers";
import { resultsWorld } from "../support/results-world";

// Task 0144 in a real browser, desktop and phone, with axe: choosing, positioning and saving a photograph with a real file, changing and removing it, and adding one while registering.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const face = async () => ({
  name: "face.png",
  mimeType: "image/png",
  buffer: await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#3366aa" } })
    .png()
    .toBuffer(),
});
/// The picture an avatar shows has arrived and been decoded.
const loaded = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator('main img[src*="/api/v1/photos/"]')
        .first()
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(0);

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("an administrator adds, positions, changes and removes a pupil's photograph", async ({ page }) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "photo");
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" }));
  await page.goto(`/students/${w.student.id}`);

  await page.getByRole("button", { name: /^Add the photo of/ }).click();
  const dialog = page.getByRole("dialog");
  await expectAccessible(page, "choosing a photo");
  // too small a picture is refused before anything is sent
  await dialog
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "tiny.png",
      mimeType: "image/png",
      buffer: await sharp({ create: { width: 40, height: 40, channels: 3, background: "#000000" } })
        .png()
        .toBuffer(),
    });
  await expect(dialog.getByRole("alert")).toContainText("too small");
  await dialog
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await face());
  const crop = dialog.getByRole("application", { name: /Position the photo/ });
  await expect(crop).toBeVisible();
  await crop.press("+");
  await crop.press("ArrowDown");
  await dialog.getByRole("slider", { name: "Zoom" }).fill("2");
  await expectAccessible(page, "positioning a photo");
  expect(await noSideScroll(page)).toBe(true);
  await dialog.getByRole("button", { name: "Save photo" }).click();
  await expect(toasts(page)).toContainText("Photo saved.");
  await expect(page.getByRole("button", { name: /^Change the photo of/ })).toBeVisible();
  await loaded(page);
  expect(await db.profilePhoto.count({ where: { studentId: w.student.id } })).toBe(1);

  // it shows in the list
  await page.goto(`/students?branch=${branch.id}`);
  await loaded(page);

  await page.goto(`/students/${w.student.id}`);
  await page.getByRole("button", { name: /^Change the photo of/ }).click();
  await dialog.getByRole("button", { name: "Remove photo" }).click();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(toasts(page)).toContainText("Photo removed.");
  await expect(page.getByRole("button", { name: /^Add the photo of/ })).toBeVisible();
  expect(await db.profilePhoto.count()).toBe(0);
});

test("a photograph chosen while registering is saved with the new pupil", async ({ page }) => {
  const branch = await seedInstance();
  await signInThroughUi(page, await createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" }));
  await page.goto(`/students?branch=${branch.id}`);
  await page.getByRole("button", { name: "New student" }).click();
  const form = page.getByRole("dialog").first();
  await form.getByRole("button", { name: "Add photo" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a photo" });
  await chooser
    .locator('input[type="file"]')
    .first()
    .setInputFiles(await face());
  await chooser.getByRole("button", { name: "Use this photo" }).click();
  await expect(form.getByRole("button", { name: "Change photo" })).toBeVisible();
  await form.getByLabel("First name").fill("Photo");
  await form.getByLabel("Last name").fill("Pupil");
  await form.getByLabel("Gender").selectOption("FEMALE");
  await form.getByRole("button", { name: "Register student" }).click();
  await expect(toasts(page)).toContainText("Photo Pupil registered");
  await expect.poll(() => db.profilePhoto.count()).toBe(1);
});
