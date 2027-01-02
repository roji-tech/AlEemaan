import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { transitionsDone } from "../support/theme";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { makeClassTeacher, resultsWorld } from "../support/results-world";
import { signInThroughUi } from "./helpers";

// The Results screens in a real browser (Slice P2d): a teacher enters marks (live total and grade, the server's sentences, save, submit), an administrator who did
// not enter them approves and publishes, writes remarks, reads and prints the report card, and the card's verification link opens the public page. Axe (WCAG 2.2 A/AA)
// runs on every section, dialog and the public page in BOTH themes. Screenshots go to out/screenshots for the maintainer.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function expectAccessible(page: Page, what: string) {
  await transitionsDone(page); // a box just enabled again is still fading back in: scanned then, its text reads as too pale
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(
    results.violations.map((v) => `${v.id} [${v.impact}] ${v.help}`),
    `accessibility violations on ${what}`,
  ).toEqual([]);
}
const SHOTS = path.resolve(__dirname, "../../out/screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const dialog = (page: Page) => page.getByRole("dialog");

/// Content-security-policy complaints the browser prints to the console (task 0174: "Applying inline style violates the following Content Security Policy", seen on every PDF download).
/// Start it before the page does the work, read it after; it must stay empty.
function watchCspViolations(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) seen.push(message.text().slice(0, 300));
  });
  return seen;
}

test.afterAll(async () => {
  await resetDatabase(); // published results cannot be deleted row by row, and a later screen spec expects an empty branch
});
test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});

async function teacherWorld() {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "E2E");
  const teacher = await createUser({ role: Role.TEACHING_STAFF, name: "Tola Teacher" });
  const staff = await db.staffRecord.create({
    data: { branchId: branch.id, userId: teacher.id, category: "TEACHING", firstName: "Tola", lastName: "Teacher" },
  });
  await db.staffSubjectAssignment.create({
    data: { branchId: branch.id, staffRecordId: staff.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  return { branch, w, teacher, armLabel: `${w.group.name} A`, pairLabel: `${w.group.name} A · ${w.subject.name}` };
}

for (const theme of ["dark", "light"] as const) {
  test(`a teacher enters marks with a live total and grade, meets the server's sentence, saves and submits (${theme} theme)`, async ({
    page,
    baseURL,
  }) => {
    if (theme === "light") await page.context().addCookies([{ name: "theme", value: "light", url: baseURL! }]);
    const { teacher, w, pairLabel } = await teacherWorld();
    await signInThroughUi(page, teacher);
    await page.goto("/results");
    await expect(page.getByRole("heading", { level: 1, name: "Results" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Review" })).toHaveCount(0); // administrators only
    await expectAccessible(page, `results, enter marks, empty (${theme})`);

    await page.getByLabel("Class and subject").selectOption({ label: pairLabel });
    const row = page.getByRole("row").filter({ hasText: w.student.lastName });
    await expect(row).toContainText("Not entered");
    await row.getByLabel(/Test 1$/).fill("25"); // out of 20
    await expect(row.getByLabel(/Test 1$/)).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("button", { name: "Save drafts" })).toBeDisabled();
    await row.getByLabel(/Test 1$/).fill("15");
    await row.getByLabel(/Test 2$/).fill("10");
    await expect(row).toContainText("Needs attention"); // the exam is missing
    await row.getByLabel(/Exam$/).fill("40");
    await expect(row.getByRole("cell").nth(3)).toHaveText("65"); // live total
    await expect(row.getByRole("cell").nth(4)).toHaveText("C"); // live grade (50-70)
    // finding and filtering only hide rows (task 0147): what was typed is still there afterwards
    const find = page.getByRole("searchbox", { name: "Find a pupil" });
    await find.fill("nobody at all");
    await expect(page.getByText("No pupil matches.")).toBeVisible();
    await find.fill(w.student.lastName.toLowerCase());
    await expect(row.getByLabel(/Test 1$/)).toHaveValue("15");
    await find.fill("");
    await page.getByLabel("Show").selectOption("draft");
    await expect(page.getByText("No pupil matches.")).toBeVisible();
    await page.getByRole("button", { name: "Show all" }).click();
    await expect(row.getByLabel(/Exam$/)).toHaveValue("40");
    await expectAccessible(page, `results, enter marks, filled grid (${theme})`);
    await page.screenshot({ path: `${SHOTS}/aleemaan-results-entry-${theme}.png`, fullPage: true });

    await page.getByRole("button", { name: "Save drafts" }).click();
    await expect(page.getByText("Saved: 1 added, 0 changed, 0 removed.")).toBeVisible();
    await expect(row).toContainText("Draft");
    // a confirmation first (task 0150): cancelling sends nothing
    await page.getByRole("button", { name: /Submit 1 for review/ }).click();
    const confirm = page.getByRole("dialog", { name: "Submit 1 result for review?" });
    await expect(confirm).toContainText(w.subject.name);
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expectAccessible(page, `results, confirm submitting (${theme})`);
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    await expect(row).toContainText("Draft");
    await page.getByRole("button", { name: /Submit 1 for review/ }).click();
    await confirm.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByText("1 result submitted for review.")).toBeVisible();
    await expect(row).toContainText("Submitted");
    await expect(row.getByLabel(/Exam$/)).toHaveJSProperty("readOnly", true); // past DRAFT: read-only
  });

  test(`an administrator approves and publishes, writes remarks, reads and prints the card, and its verification link opens the public page (${theme} theme)`, async ({
    page,
    baseURL,
  }) => {
    if (theme === "light") await page.context().addCookies([{ name: "theme", value: "light", url: baseURL! }]);
    const { branch, w, teacher, armLabel } = await teacherWorld();
    // the verification block is off unless the school turns it on (task 0121), and this test follows its link; set before publishing, which keeps the look of the day
    await db.settingValue.create({
      data: {
        scope: "BRANCH",
        branchId: branch.id,
        key: "report_card_layout",
        status: "APPROVED",
        value: { layoutCode: "DEFAULT", options: { logo: true, signatureLine: true, nextTermDate: true, verifyLinks: true } },
      },
    });
    // the teacher's marks, entered and submitted directly through the database layer's own rules (the entry flow is the previous test's job)
    const author = teacher;
    await db.result.create({
      data: {
        branchId: branch.id,
        studentId: w.student.id,
        subjectId: w.subject.id,
        periodId: w.period.id,
        classArmId: w.arm.id,
        schemeId: w.scheme.id,
        scaleId: w.scale.id,
        componentScores: [
          { name: "Test 1", max: 20, score: 15 },
          { name: "Test 2", max: 20, score: 10 },
        ],
        examScore: 40,
        examMax: 60,
        caTotal: 25,
        total: 65,
        maxScore: 100,
        gradeLetter: "C",
        gradeRemark: "Credit",
        enteredByUserId: author.id,
        status: "SUBMITTED",
        submittedAt: new Date(),
        submittedByUserId: author.id,
      },
    });
    const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Ada Admin" });
    await signInThroughUi(page, admin);
    await page.goto("/results");
    await page.getByRole("tab", { name: "Review" }).click();
    // Task 0175: the queue opens grouped by class; "Submission Order" is the flat list the next lines read.
    const sortBy = page.getByRole("region", { name: "Results waiting for you" }).getByLabel("Group by");
    await expect(sortBy).toHaveValue("class");
    await expect(sortBy.locator("option")).toHaveText(["Class, then subjects", "Submission Order", "Subject, then classes"]);
    await sortBy.selectOption("order");
    await expect(page.getByText(`${armLabel} · ${w.subject.name}`, { exact: true })).toBeVisible(); // the flat list names both
    await sortBy.selectOption("class");
    // The card is found by its own buttons, so it is the same card in every view (Review opens grouped by class again after another tab).
    const group = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: `View scores for ${armLabel} ${w.subject.name}` }) })
      .first();
    await expect(group).toContainText("Submitted · 1");
    await expectAccessible(page, `results, review (${theme})`);
    // Task 0168: search, status filter, grouping.
    const queue = page.getByRole("region", { name: "Results waiting for you" });
    await queue.getByLabel("Search").fill("zzz-nothing");
    await expect(queue.getByText("Nothing matches.")).toBeVisible();
    await queue.getByLabel("Search").fill(w.subject.name);
    await expect(group).toBeVisible();
    await queue.getByLabel("Status").selectOption("PUBLISHED");
    await expect(queue.getByText("Nothing matches.")).toBeVisible();
    await queue.getByLabel("Status").selectOption("");
    await queue.getByLabel("Group by").selectOption("class");
    await expect(queue.getByText(armLabel, { exact: true }).first()).toBeVisible();
    await expect(queue.getByText("1 subject ·")).toBeVisible();
    await queue.getByLabel("Group by").selectOption("subject");
    await expect(queue.getByText("1 class ·")).toBeVisible();
    await queue.getByLabel("Search").fill("");
    await group.getByRole("button", { name: /^Approve 1 submitted/ }).click();
    await expect(group).toContainText("Approved · 1");

    // remarks and a preview while the results are only approved
    await page.getByRole("tab", { name: "Report cards" }).click();
    await page.getByLabel("Class", { exact: true }).selectOption({ label: armLabel });
    await page.getByLabel("Student").selectOption({ label: `Amina ${w.student.lastName}` });
    await expect(page.getByText("No published results for this term yet.")).toBeVisible();
    await page.getByLabel("Preview with results that are not published yet").check();
    await expect(page.getByText("Preview: some of these results are not published yet")).toBeVisible();
    await expect(page.getByRole("article")).toContainText(w.subject.name);
    await page.getByLabel("Teacher's remark").fill("A hard-working pupil.");
    await page.getByLabel("Principal's remark").fill("Keep it up.");
    await page.getByRole("button", { name: "Save remarks" }).click();
    await expect(page.getByText("Remarks saved.")).toBeVisible();

    await page.getByRole("tab", { name: "Review" }).click();
    await group.getByRole("button", { name: /^Publish 1 approved/ }).click();
    await expect(group).toContainText("Published · 1");
    await group.getByRole("button", { name: /^Unlock 1 published/ }).click(); // the reason dialog
    await expectAccessible(page, `unlock dialog (${theme})`);
    await dialog(page).getByLabel("Reason").fill("no");
    await dialog(page).getByRole("button", { name: "Unlock" }).click();
    await expect(dialog(page).getByText("Give a reason of at least 5 characters.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("tab", { name: "Report cards" }).click();
    await page.getByLabel("Class", { exact: true }).selectOption({ label: armLabel });
    await page.getByLabel("Student").selectOption({ label: `Amina ${w.student.lastName}` });
    const card = page.getByRole("article");
    await expect(card).toContainText("65");
    await expect(card).toContainText("Credit");
    await expect(card).toContainText("1st");
    await expect(card).toContainText("A hard-working pupil.");
    // Task 0176: published is not locked: the remarks can still be written; only a locked card closes them.
    await expect(page.getByText(/so the remarks can no longer change/)).toHaveCount(0);
    await expect(page.getByLabel("Teacher's remark")).toBeEnabled();
    await page.getByLabel("Teacher's remark").fill("Keep it up, Amina.");
    await page.getByRole("button", { name: "Save remarks" }).click();
    await expect(page.getByText("Remarks saved.")).toBeVisible();
    await expectAccessible(page, `results, report card (${theme})`);
    await page.screenshot({ path: `${SHOTS}/aleemaan-results-card-${theme}.png`, fullPage: true });
    const cardCsp = watchCspViolations(page);
    const cardPdfDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download report card" }).click();
    const cardPdf = await cardPdfDownload;
    expect(cardPdf.suggestedFilename()).toMatch(/^ReportCard_.+\.pdf$/);
    const cardPdfBytes = fs.readFileSync(await cardPdf.path());
    expect(cardPdfBytes.subarray(0, 4).toString("ascii")).toBe("%PDF");
    expect(cardCsp, "drawing the card's PDF must not make the browser report a content security policy violation").toEqual([]);

    // print: only the card remains
    await page.emulateMedia({ media: "print" });
    await expect(card).toBeVisible();
    await expect(page.getByRole("tablist")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "Results" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Print this report card" })).toBeHidden();
    await page.emulateMedia({ media: "screen" });

    // the card's verification link opens the public page, which says nothing about the marks
    const link = (
      await card
        .getByText(/\/verify\//)
        .first()
        .innerText()
    )
      .split(": ")[1]
      .trim();
    await page.context().clearCookies();
    await page.goto(new URL(link).pathname);
    await expect(page.getByText("This result is genuine.")).toBeVisible();
    await expect(page.getByText("Amina Y.")).toBeVisible();
    await expect(page.getByText(w.student.admissionNo)).toHaveCount(0);
    await expect(page.getByText("Credit")).toHaveCount(0);
    await expectAccessible(page, `public verification page (${theme})`);
  });
}

test("the three dots of a class or a subject heading act on all of its sheets, Lock all locks the term, and a locked card's remarks are closed (task 0177)", async ({
  page,
}) => {
  test.slow(); // five confirmations and the report card, each a round trip
  const { branch, w, teacher, armLabel } = await teacherWorld();
  const english = await db.subject.create({ data: { branchId: branch.id, name: "English E2E" } });
  await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: w.group.id, subjectId: english.id } });
  for (const subjectId of [w.subject.id, english.id]) {
    await db.result.create({
      data: {
        branchId: branch.id,
        studentId: w.student.id,
        subjectId,
        periodId: w.period.id,
        classArmId: w.arm.id,
        schemeId: w.scheme.id,
        scaleId: w.scale.id,
        componentScores: [
          { name: "Test 1", max: 20, score: 15 },
          { name: "Test 2", max: 20, score: 10 },
        ],
        examScore: 40,
        examMax: 60,
        caTotal: 25,
        total: 65,
        maxScore: 100,
        gradeLetter: "C",
        gradeRemark: "Credit",
        enteredByUserId: teacher.id,
        status: "SUBMITTED",
        submittedAt: new Date(),
        submittedByUserId: teacher.id,
      },
    });
  }
  const statuses = async () => (await db.result.findMany({ where: { branchId: branch.id } })).map((r) => r.status).sort();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Ada Admin" });
  await signInThroughUi(page, admin);
  await page.goto("/results");
  await page.getByRole("tab", { name: "Review" }).click();
  const queue = page.getByRole("region", { name: "Results waiting for you" });
  const menu = queue.getByRole("button", { name: `Actions for ${armLabel}` });
  await expect(menu).toBeVisible();
  await expect(queue.getByRole("button", { name: /^Lock all/ })).toHaveCount(0); // nothing is published yet

  // the whole class: approve, then publish, each after a confirmation; cancelling sends nothing
  await menu.click();
  await expectAccessible(page, "review, the class menu");
  await queue.getByRole("button", { name: `Approve 2 submitted results of ${armLabel}` }).click();
  await expect(dialog(page)).toContainText("2 submitted results in 2 sheets");
  await expectAccessible(page, "review, confirm a bulk action");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(await statuses()).toEqual(["SUBMITTED", "SUBMITTED"]);
  await menu.click();
  await queue.getByRole("button", { name: `Approve 2 submitted results of ${armLabel}` }).click();
  await dialog(page).getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(`${armLabel}: 2 results approved.`)).toBeVisible();
  expect(await statuses()).toEqual(["APPROVED", "APPROVED"]);

  await menu.click();
  await queue.getByRole("button", { name: `Publish 2 approved results of ${armLabel}` }).click();
  await dialog(page).getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(`${armLabel}: 2 results published.`)).toBeVisible();
  expect(await statuses()).toEqual(["PUBLISHED", "PUBLISHED"]);

  // a subject heading has its own menu, and it touches that subject only
  await queue.getByLabel("Group by").selectOption("subject");
  await queue.getByRole("button", { name: "Actions for English E2E" }).click();
  await queue.getByRole("button", { name: "Lock 1 published results of English E2E" }).click();
  await dialog(page).getByRole("button", { name: "Lock" }).click();
  await expect(page.getByText("English E2E: 1 result locked.")).toBeVisible();
  expect(await statuses()).toEqual(["LOCKED", "PUBLISHED"]);

  // Lock all takes the rest of the term
  await queue.getByRole("button", { name: "Lock all (1)" }).click();
  await expect(dialog(page)).toContainText("Every class and subject of this term");
  await dialog(page).getByRole("button", { name: "Lock" }).click();
  await expect(page.getByText("Every class and subject of this term: 1 result locked.")).toBeVisible();
  expect(await statuses()).toEqual(["LOCKED", "LOCKED"]);
  await expect(queue.getByRole("button", { name: /^Lock all/ })).toHaveCount(0);

  // a locked card: the remarks are closed (task 0176)
  await page.getByRole("tab", { name: "Report cards" }).click();
  await page.getByLabel("Class", { exact: true }).selectOption({ label: armLabel });
  await page.getByLabel("Student").selectOption({ label: `Amina ${w.student.lastName}` });
  await expect(page.getByText(/so the remarks can no longer change/)).toBeVisible();
  await expect(page.getByLabel("Teacher's remark")).toBeDisabled();

  // unlocking needs a reason, and brings the whole class back to approved
  await page.getByRole("tab", { name: "Review" }).click();
  await menu.click();
  await queue.getByRole("button", { name: `Unlock 2 published or locked results of ${armLabel}` }).click();
  await dialog(page).getByRole("button", { name: "Unlock" }).click();
  await expect(dialog(page).getByText("Give a reason of at least 5 characters.")).toBeVisible();
  await dialog(page).getByLabel("Reason").fill("A mark was typed wrongly");
  await dialog(page).getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText(`${armLabel}: 2 results unlocked.`)).toBeVisible();
  expect(await statuses()).toEqual(["APPROVED", "APPROVED"]);

  // the menu and the headings stay inside the screen
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("a teacher with no assignments is told so, not shown an empty form", async ({ page }) => {
  const branch = await seedInstance();
  await resultsWorld(branch.id, "NOASSIGN");
  const teacher = await createUser({ role: Role.TEACHING_STAFF, name: "Nobody Assigned" });
  await signInThroughUi(page, teacher);
  await page.goto("/results");
  await expect(page.getByText("You are not assigned to any subject in this branch yet.")).toBeVisible();
  await expect(page.getByLabel("Class and subject")).toHaveCount(0);
});

test("a student or parent has no branch with staff access here, and the tabs work from the keyboard", async ({ page }) => {
  const parent = await createUser({ role: Role.PARENT });
  await signInThroughUi(page, parent);
  await page.goto("/results");
  await expect(page.getByText("You don't belong to a branch with staff access yet.")).toBeVisible();
  const { teacher } = await teacherWorld();
  await page.context().clearCookies();
  await signInThroughUi(page, teacher);
  await page.goto("/results");
  await page.getByRole("tab", { name: "Enter marks" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Report cards" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: "Enter marks" })).toHaveAttribute("aria-selected", "true");
});

test("a class teacher sees and saves only Teacher's remark by default, and loses it when an admin turns the setting off", async ({
  page,
}) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "CTREM");
  const armLabel = `${w.group.name} A`;
  const ct = await createUser({ role: Role.TEACHING_STAFF, name: "Class Teacher" });
  await makeClassTeacher(ct.id, branch.id, w.arm.id);

  await signInThroughUi(page, ct);
  await page.goto("/results?tab=cards");
  await page.getByLabel("Class", { exact: true }).selectOption({ label: armLabel });
  await page.getByLabel("Student").selectOption({ label: `Amina ${w.student.lastName}` });
  await expect(page.getByLabel("Teacher's remark")).toBeVisible();
  await expect(page.getByLabel("Principal's remark")).toHaveCount(0);
  await page.getByLabel("Teacher's remark").fill("Respectful and diligent.");
  await page.getByRole("button", { name: "Save remarks" }).click();
  await expect(page.getByText("Remarks saved.")).toBeVisible();
  await expect(page.getByRole("article")).toContainText("Respectful and diligent.");

  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Ada Admin" });
  await page.context().clearCookies();
  await signInThroughUi(page, admin);
  await page.goto("/branch-settings?tab=staff");
  const remarksSwitch = page.getByRole("switch", { name: /Class teachers write their remark on report cards/ });
  await expect(remarksSwitch).toBeChecked();
  await remarksSwitch.click();
  await expect(remarksSwitch).not.toBeChecked();

  await page.context().clearCookies();
  await signInThroughUi(page, ct);
  await page.goto("/results?tab=cards");
  await page.getByLabel("Class", { exact: true }).selectOption({ label: armLabel });
  await page.getByLabel("Student").selectOption({ label: `Amina ${w.student.lastName}` });
  await expect(page.getByRole("article")).toContainText("Respectful and diligent.");
  await expect(page.getByLabel("Teacher's remark")).toHaveCount(0);
});

test("combined broadsheet page renders scores and downloads PDF for admins and class teachers, controlled by settings", async ({
  page,
}) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "BROAD");
  const armLabel = `${w.group.name} A`;
  const a = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Admin One" });
  const b = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Admin Two" });
  const ct = await createUser({ role: Role.TEACHING_STAFF, name: "Class Teacher" });
  await makeClassTeacher(ct.id, branch.id, w.arm.id);

  await db.result.create({
    data: {
      branchId: branch.id,
      studentId: w.student.id,
      subjectId: w.subject.id,
      periodId: w.period.id,
      classArmId: w.arm.id,
      schemeId: w.scheme.id,
      scaleId: w.scale.id,
      componentScores: [
        { name: "Test 1", max: 20, score: 15 },
        { name: "Test 2", max: 20, score: 10 },
      ],
      caTotal: 25,
      examScore: 50,
      examMax: 60,
      total: 75,
      maxScore: 100,
      gradeLetter: "A",
      gradeRemark: "Excellent",
      enteredByUserId: a.id,
      status: "PUBLISHED",
      submittedAt: new Date(),
      submittedByUserId: a.id,
      approvedAt: new Date(),
      approvedByUserId: b.id,
      publishedAt: new Date(),
      verificationToken: "t".repeat(43),
      verificationHash: "h".repeat(64),
    },
  });

  await signInThroughUi(page, ct);
  await page.goto(`/results/broadsheet?branch=${branch.id}&arm=${w.arm.id}`);
  const sheet = page.getByRole("article", { name: `Broadsheet for ${armLabel}` });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(`Amina ${w.student.lastName}`);
  await expect(sheet).toContainText("75%");
  await expectAccessible(page, "broadsheet page");

  const pdfDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const pdf = await pdfDownload;
  expect(pdf.suggestedFilename()).toMatch(/^Broadsheet_.+\.pdf$/);
  const pdfBytes = fs.readFileSync(await pdf.path());
  expect(pdfBytes.subarray(0, 4).toString("ascii")).toBe("%PDF");

  await page.context().clearCookies();
  await signInThroughUi(page, a);
  await page.goto("/branch-settings?tab=staff");
  const broadsheetSwitch = page.getByRole("switch", { name: /Class teachers view and download their class broadsheet/ });
  await expect(broadsheetSwitch).toBeChecked();
  await broadsheetSwitch.click();
  await expect(broadsheetSwitch).not.toBeChecked();

  await page.context().clearCookies();
  await signInThroughUi(page, ct);
  await page.goto(`/results/broadsheet?branch=${branch.id}`);
  await expect(page.getByText("Your administrator has turned off class broadsheets for class teachers in this branch.")).toBeVisible();
});

test("the broadsheet shows several classes and downloads them in one PDF; a wide table goes on a bigger sheet, never cut off (task 0173)", async ({
  page,
}) => {
  const branch = await seedInstance();
  const w = await resultsWorld(branch.id, "MULTI");
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Admin Multi" });
  // A second class and its pupil, and many more subjects than the page's width can hold on an A4 sheet at a readable size.
  const armB = await db.classArm.create({ data: { branchId: branch.id, classGroupId: w.group.id, name: "B" } });
  const second = await db.studentRecord.create({
    data: {
      branchId: branch.id,
      firstName: "Bola",
      lastName: "Second",
      gender: "MALE",
      dateOfBirth: new Date("2012-06-01"),
      admissionNo: "ADM/MULTI/2",
    },
  });
  await db.studentEnrollment.create({
    data: { branchId: branch.id, studentId: second.id, sessionId: w.session.id, className: w.group.name, arm: "B", classArmId: armB.id },
  });
  for (let i = 1; i <= 16; i++) {
    const subject = await db.subject.create({ data: { branchId: branch.id, name: `Subject number ${i} of the long list` } });
    await db.subjectOffering.create({ data: { branchId: branch.id, classGroupId: w.group.id, subjectId: subject.id } });
  }

  const cspViolations = watchCspViolations(page);
  await signInThroughUi(page, admin);
  await page.goto(`/results/broadsheet?branch=${branch.id}`);
  await expect(page.getByRole("article")).toHaveCount(0); // nothing is chosen yet
  await page.getByRole("checkbox", { name: `${w.group.name} A`, exact: true }).check();
  await expect(page.getByRole("article", { name: `Broadsheet for ${w.group.name} A` })).toBeVisible();
  await page.getByRole("checkbox", { name: `${w.group.name} B`, exact: true }).check();
  await expect(page.getByRole("article", { name: /^Broadsheet for/ })).toHaveCount(2);
  await expect(page.getByRole("article", { name: `Broadsheet for ${w.group.name} B` })).toContainText("Bola Second");
  await expectAccessible(page, "broadsheet page with two classes");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF (2 classes)" }).click();
  const pdf = await download;
  expect(pdf.suggestedFilename()).toMatch(/^Broadsheet_2_classes_.+\.pdf$/);
  const text = fs.readFileSync(await pdf.path()).toString("latin1");
  expect(text.startsWith("%PDF")).toBe(true);
  expect((text.match(/\/Type \/Page\b(?!s)/g) ?? []).length).toBe(2); // one page for each class
  // 17 subjects: wider than an A4 sheet holds at a readable size, so both pages are A3 landscape (420 x 297 mm = 1190.55 x 841.89 pt).
  expect((text.match(/\/MediaBox \[0 0 1190\.\d+ 841\.\d+\]/g) ?? []).length).toBe(2);
  expect(cspViolations, "drawing the PDF must not make the browser report a content security policy violation").toEqual([]);

  // Clear empties the page; Select all brings every class back.
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Select all" }).click();
  await expect(page.getByRole("article", { name: /^Broadsheet for/ })).toHaveCount(2);
});

test("the open tab of Results is in the address, like Academics: choosing one rewrites it, a reload keeps it, a name nobody has opens the first (task 0174)", async ({
  page,
}) => {
  const branch = await seedInstance();
  await resultsWorld(branch.id, "TABS");
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Admin Tabs" });
  await signInThroughUi(page, admin);

  await page.goto("/results");
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await expect(tab("Enter marks")).toHaveAttribute("aria-selected", "true");

  await tab("Report cards").click();
  await expect(page).toHaveURL(/[?&]tab=cards(&|$)/);
  await expect(tab("Report cards")).toHaveAttribute("aria-selected", "true");
  await tab("Broadsheet").click();
  await expect(page).toHaveURL(/[?&]tab=broadsheet(&|$)/);

  // A reload, or a link sent to a colleague, opens the same tab.
  await page.reload();
  await expect(tab("Broadsheet")).toHaveAttribute("aria-selected", "true");
  await page.goto("/results?tab=review");
  await expect(tab("Review")).toHaveAttribute("aria-selected", "true");

  // The keyboard moves between tabs and the address follows.
  await tab("Review").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/[?&]tab=cards(&|$)/);

  // A tab nobody has (an old link, a guess) is never trusted: the first tab opens.
  await page.goto("/results?tab=does-not-exist");
  await expect(tab("Enter marks")).toHaveAttribute("aria-selected", "true");
});

test("the broadsheet's own page changes branch and the address follows; the new branch starts from its own session and classes (task 0174)", async ({
  page,
}) => {
  const first = await seedInstance();
  const a = await resultsWorld(first.id, "BRA");
  const second = await db.branch.create({ data: { name: "Second Branch" } });
  const b = await resultsWorld(second.id, "BRB");
  const admin = await createUser({ role: Role.ADMIN, superAdmin: true, name: "Admin Branches" });
  await signInThroughUi(page, admin);

  // Opened from a link that names the first branch and one of its classes.
  await page.goto(`/results/broadsheet?branch=${first.id}&arm=${a.arm.id}`);
  const classA = page.getByRole("checkbox", { name: `${a.group.name} A`, exact: true });
  await expect(classA).toBeChecked();
  await expect(page.getByRole("article", { name: `Broadsheet for ${a.group.name} A` })).toBeVisible();

  // Choosing the other branch rewrites the address, drops the first branch's class from it, and loads the other branch's classes.
  await page.getByRole("combobox", { name: "Branch" }).selectOption(second.id);
  await expect(page).toHaveURL(new RegExp(`[?&]branch=${second.id}(&|$)`));
  expect(new URL(page.url()).searchParams.has("arm")).toBe(false);
  const classB = page.getByRole("checkbox", { name: `${b.group.name} A`, exact: true });
  await expect(classB).toBeVisible();
  await expect(classA).toHaveCount(0);
  await classB.check();
  await expect(page.getByRole("article", { name: `Broadsheet for ${b.group.name} A` })).toContainText(`Amina Yusuf${"BRB"}`);

  // A reload opens the branch the address names; going back to the first one works too.
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Branch" })).toHaveValue(second.id);
  await expect(page.getByRole("checkbox", { name: `${b.group.name} A`, exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Branch" }).selectOption(first.id);
  await expect(page).toHaveURL(new RegExp(`[?&]branch=${first.id}(&|$)`));
  await expect(page.getByRole("checkbox", { name: `${a.group.name} A`, exact: true })).toBeVisible();
});
