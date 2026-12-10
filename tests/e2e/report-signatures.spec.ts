import "../support/env";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi, toasts } from "./helpers";
import { makeClassTeacher, resultsWorld } from "../support/results-world";
import { ensureReportTemplates } from "@/lib/results/seed-branch";

// Signatures and the stamp on report cards (task 0146), desktop and phone, with axe: an administrator uploads and sizes them in Settings, a class teacher uploads their own on Account,
// and a published card shows them.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
    `accessibility on ${what}`,
  ).toEqual([]);
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const picture = async () => ({
  name: "signature.png",
  mimeType: "image/png",
  buffer: await sharp({ create: { width: 400, height: 160, channels: 3, background: "#ffffff" } })
    .composite([{ input: { create: { width: 180, height: 20, channels: 3, background: "#101060" } }, left: 100, top: 70 }])
    .png()
    .toBuffer(),
});

test.beforeEach(async () => {
  await resetDatabase();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("upload in Settings, size it, add the teacher's own, and see them on a published card", async ({ page, context }) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "signed");
  const teacher = await createUser({ name: "Tola Ade" });
  await db.membership.create({ data: { userId: teacher.id, branchId: branch.id, role: Role.TEACHING_STAFF } });
  await makeClassTeacher(teacher.id, branch.id, w.arm.id);
  const admin = await createUser({ role: Role.ADMIN, superAdmin: true, name: "Head Boss" });

  await signInThroughUi(page, admin);
  await page.goto("/settings?tab=signatures");
  const school = page.getByRole("region", { name: branch.name });
  await school.getByLabel("Picture file: Principal's signature").setInputFiles(await picture());
  await expect(toasts(page)).toContainText("Principal's signature saved.");
  await expect(school.getByAltText("The uploaded principal's signature")).toBeVisible();
  await expect(school.getByAltText("The default school stamp")).toBeVisible(); // what is printed before anything is uploaded
  await school.getByLabel("Picture file: School stamp").setInputFiles(await picture());
  await expect(school.getByAltText("The uploaded school stamp")).toBeVisible();
  await expect(school.getByAltText("The default school stamp")).toHaveCount(0);
  await school.getByRole("slider", { name: /^Principal's signature size/ }).fill("7");
  await expect(school.getByText("7 of 9", { exact: false })).toBeVisible();
  await expect
    .poll(async () => {
      const row = await db.settingValue.findFirst({ where: { branchId: branch.id, key: "report.signatures" } });
      return (row?.value as { principal?: number } | undefined)?.principal;
    })
    .toBe(7);
  // Task 0171: where the stamp lies is the school's choice (automatic until it chooses).
  await expect(school.getByRole("radio", { name: "Automatic", exact: true })).toBeChecked();
  // Six choices: automatic and five equally spaced places (exact names: "Left" is also part of "Mid-left").
  await expect(school.getByRole("radio")).toHaveCount(6);
  // The radios are visually hidden behind their buttons, so click the visible label like a person does.
  await school.locator("label", { hasText: /^Mid-right$/ }).click();
  await expect(school.getByRole("radio", { name: "Mid-right", exact: true })).toBeChecked();
  await expect
    .poll(async () => {
      const row = await db.settingValue.findFirst({ where: { branchId: branch.id, key: "report.signatures" } });
      return (row?.value as { stampPosition?: string } | undefined)?.stampPosition;
    })
    .toBe("RIGHT_MIDDLE");
  await school.locator("label", { hasText: /^Left$/ }).click();
  await expect(school.getByRole("radio", { name: "Left", exact: true })).toBeChecked();
  await expect
    .poll(async () => {
      const row = await db.settingValue.findFirst({ where: { branchId: branch.id, key: "report.signatures" } });
      return (row?.value as { stampPosition?: string } | undefined)?.stampPosition;
    })
    .toBe("LEFT");
  await expectAccessible(page, "the report signatures settings");
  expect(await noSideScroll(page)).toBe(true);

  await context.clearCookies();
  await signInThroughUi(page, teacher);
  await page.goto("/account");
  await page.getByLabel("Picture file: My signature").setInputFiles(await picture());
  await expect(page.getByAltText("The uploaded my signature")).toBeVisible();
  await expectAccessible(page, "account with a signature");

  const result = {
    branchId: branch.id,
    studentId: w.student.id,
    subjectId: w.subject.id,
    periodId: w.period.id,
    classArmId: w.arm.id,
    schemeId: w.scheme.id,
    scaleId: w.scale.id,
    componentScores: [{ name: "Test 1", max: 20, score: 15 }],
    examScore: 40,
    examMax: 60,
    caTotal: 25,
    total: 65,
    maxScore: 100,
    gradeLetter: "C",
    gradeRemark: "Credit",
    enteredByUserId: admin.id,
    submittedByUserId: admin.id,
    submittedAt: new Date(),
    approvedByUserId: admin.id,
    approvedAt: new Date(),
    publishedAt: new Date(),
    status: "PUBLISHED" as const,
    verificationToken: "signed-card",
    verificationHash: "signed-card",
  };
  await db.result.create({ data: result });

  await context.clearCookies();
  await signInThroughUi(page, admin);
  await page.goto(`/results?tab=cards&branch=${branch.id}&arm=${w.arm.id}&student=${w.student.id}`);
  const card = page.getByRole("article", { name: new RegExp(w.student.lastName) });
  await expect(card.getByAltText("Principal's signature")).toBeVisible();
  await expect(card.getByAltText("School stamp")).toBeVisible();
  await expect(card.getByAltText("Class teacher's signature")).toBeVisible();
  expect((await card.getByAltText("Principal's signature").boundingBox())!.height).toBeCloseTo(64, 0); // step 7

  await expectAccessible(page, "a signed report card");
  expect(await noSideScroll(page)).toBe(true);

  // Task 0171: on the school's coloured template card the stamp lies over the foot of the comments, at the school's chosen side, and is never taller than the comments, so it cannot make
  // the card longer. The plain card above keeps the stamp in the principal's signature block.
  await ensureReportTemplates(branch.id);
  const template = await db.resultTemplate.findFirstOrThrow({ where: { branchId: branch.id, layoutCode: "SENIOR" } });
  await db.resultTemplateClass.create({ data: { branchId: branch.id, templateId: template.id, classGroupId: w.group.id } });
  await page.goto(`/results?tab=cards&branch=${branch.id}&arm=${w.arm.id}&student=${w.student.id}`);
  const coloured = page.getByRole("article", { name: new RegExp(w.student.lastName) });
  await expect(coloured).toHaveAttribute("data-report-template", "SENIOR");
  await expect(coloured.getByAltText("School stamp")).toBeVisible();
  const comments = (await coloured.getByRole("region", { name: "Comments" }).boundingBox())!;
  const stamp = (await coloured.getByAltText("School stamp").boundingBox())!;
  expect(stamp.height).toBeLessThanOrEqual(comments.height);
  expect(stamp.y + stamp.height).toBeLessThanOrEqual(comments.y + comments.height + 1);
  // "Left" was chosen: the room on the left is no more than on the right (equal when a wide stamp on a phone fills the whole block), and the stamp never sticks out of the block.
  expect(stamp.x - comments.x, "left").toBeLessThanOrEqual(comments.x + comments.width - (stamp.x + stamp.width));
  expect(stamp.x, "inside, left").toBeGreaterThanOrEqual(comments.x);
  expect(stamp.x + stamp.width, "inside, right").toBeLessThanOrEqual(comments.x + comments.width + 1);
  await expectAccessible(page, "a signed coloured report card");
  expect(await noSideScroll(page)).toBe(true);

  // The stamp's own switch takes only the stamp off the card.
  await page.goto("/settings?tab=signatures");
  await page.getByRole("region", { name: branch.name }).getByRole("switch", { name: "Print the school stamp" }).uncheck();
  await expect
    .poll(async () => {
      const row = await db.settingValue.findFirst({ where: { branchId: branch.id, key: "report.signatures" } });
      return (row?.value as { stampEnabled?: boolean } | undefined)?.stampEnabled;
    })
    .toBe(false);
  await page.goto(`/results?tab=cards&branch=${branch.id}&arm=${w.arm.id}&student=${w.student.id}`);
  const unstamped = page.getByRole("article", { name: new RegExp(w.student.lastName) });
  await expect(unstamped.getByAltText("Principal's signature")).toBeVisible();
  await expect(unstamped.getByAltText("School stamp")).toHaveCount(0);

  // Task 0181: asked for, a preview of unpublished results carries the stamp alone, and says on paper too that it is not published.
  await page.goto("/settings?tab=signatures");
  const again = page.getByRole("region", { name: branch.name });
  await again.getByRole("switch", { name: "Print the school stamp" }).check();
  await again.getByRole("switch", { name: /Print the stamp on previews too/ }).check();
  await expect
    .poll(async () => {
      const row = await db.settingValue.findFirst({ where: { branchId: branch.id, key: "report.signatures" } });
      return (row?.value as { stampOnPreview?: boolean } | undefined)?.stampOnPreview;
    })
    .toBe(true);
  // back to approved: a result that is not published has no check code (the database holds the two together)
  await db.result.updateMany({
    where: { studentId: w.student.id },
    data: { status: "APPROVED", publishedAt: null, verificationToken: null, verificationHash: null },
  });
  await page.goto(`/results?tab=cards&branch=${branch.id}&arm=${w.arm.id}&student=${w.student.id}`);
  await page.getByLabel("Preview with results that are not published yet").check();
  const preview = page.getByRole("article", { name: new RegExp(w.student.lastName) });
  await expect(preview.getByAltText("School stamp")).toBeVisible();
  await expect(preview.getByAltText("Principal's signature")).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(preview.getByRole("note")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
});
