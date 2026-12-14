import "../support/env";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { resultsWorld } from "../support/results-world";
import { ensureReportTemplates } from "@/lib/results/seed-branch";
import { clickAction, signInThroughUi } from "./helpers";

// Tasks 0183 and 0184 in a real browser: a template that shows each CA draws one column per CA on the report card, and a template's earlier looks can be read and returned to from
// Results > Templates. Desktop and phone, with axe.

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

async function selectTab(page: Page, name: string) {
  const tab = page.getByRole("tab", { name, exact: true });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
}

test("a template that shows each CA draws a column for every CA, with its total; switched off it draws the single CA score again", async ({
  page,
}) => {
  const branch = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Each CA Admin" });
  const w = await resultsWorld(branch.id);
  await ensureReportTemplates(branch.id);
  const template = await db.resultTemplate.findFirstOrThrow({ where: { branchId: branch.id, layoutCode: "SENIOR" } });
  await db.resultTemplate.update({ where: { id: template.id }, data: { layoutOptions: { eachCa: true } } });
  await db.resultTemplateClass.create({ data: { branchId: branch.id, templateId: template.id, classGroupId: w.group.id } });
  const by = (await db.user.findFirstOrThrow()).id;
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
        { name: "CA 1", max: 10, score: 8 },
        { name: "CA 2", max: 10, score: 7.5 },
        { name: "Project", max: 20, score: 15 },
      ],
      examScore: 50,
      examMax: 60,
      caTotal: 30.5,
      total: 80.5,
      maxScore: 100,
      gradeLetter: "A",
      gradeRemark: "Excellent",
      enteredByUserId: by,
      status: "DRAFT",
    },
  });
  await signInThroughUi(page, admin);

  const open = async () => {
    await page.goto("/results");
    await selectTab(page, "Report cards");
    await page.getByRole("switch", { name: "Preview with results that are not published yet" }).check();
    await page.getByLabel("Class").selectOption({ label: `${w.group.name} A` });
    await page.getByLabel("Student").selectOption({ label: `${w.student.firstName} ${w.student.lastName}` });
    const card = page.getByRole("article", { name: `Report card for ${w.student.firstName} ${w.student.lastName}` });
    await expect(card).toBeVisible();
    return card;
  };

  const card = await open();
  for (const heading of ["CA 1 (10)", "CA 2 (10)", "Project (20)"])
    await expect(card.getByRole("columnheader", { name: heading })).toBeVisible();
  await expect(card.getByRole("columnheader", { name: "CA score" })).toHaveCount(0);
  const row = card.getByRole("row", { name: new RegExp(`^${w.subject.name}`) });
  for (const figure of ["8", "7.5", "15"]) await expect(row.getByRole("cell", { name: figure, exact: true })).toBeVisible();
  // The TOTAL row adds each column over the subjects.
  const total = card.getByRole("row", { name: /^TOTAL/ });
  for (const figure of ["8", "7.5", "15"]) await expect(total.getByRole("cell", { name: figure, exact: true })).toBeVisible();
  await expectAccessible(page, "the report card with a column for each CA");

  await db.resultTemplate.update({ where: { id: template.id }, data: { layoutOptions: { eachCa: false } } });
  const plain = await open();
  await expect(plain.getByRole("columnheader", { name: "CA score" })).toBeVisible();
  await expect(plain.getByRole("columnheader", { name: "CA 1 (10)" })).toHaveCount(0);
  await expect(
    plain.getByRole("row", { name: new RegExp(`^${w.subject.name}`) }).getByRole("cell", { name: "30.5", exact: true }),
  ).toBeVisible();
});

test("the template form has the switch, the preview shows the scheme's CAs as headings, and an earlier look can be returned to", async ({
  page,
}) => {
  const branch = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Looks Admin" });
  await db.classGroup.create({ data: { branchId: branch.id, name: "Basic 1", sortOrder: 1 } });
  await signInThroughUi(page, admin);
  await page.goto("/results");
  await selectTab(page, "Templates");
  await expect(page.getByRole("heading", { level: 2, name: "Result templates" })).toBeVisible();

  await page.getByRole("button", { name: "New template" }).click();
  const made = page.getByRole("dialog", { name: "New result template" });
  await made.getByLabel("Name", { exact: true }).fill("Primary look");
  await made.getByRole("button", { name: "Make template" }).click();
  await expect(page.getByText("Primary look made.")).toBeVisible();

  const edit = async (change: (form: ReturnType<Page["getByRole"]>) => Promise<void>) => {
    await clickAction(page, "Edit Primary look", { exact: true });
    const form = page.getByRole("dialog", { name: "Edit Primary look" });
    await change(form);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Primary look saved.")).toBeVisible();
    await expect(form).toBeHidden();
  };
  await edit(async (form) => {
    await form.getByLabel("Layout").selectOption({ label: "Standard Layout" });
    await expect(form.getByRole("checkbox", { name: "Show each CA (a column for every CA)" })).not.toBeChecked();
  });
  await edit(async (form) => {
    await form.getByRole("checkbox", { name: "Show each CA (a column for every CA)" }).check();
  });
  expect((await db.resultTemplate.findFirstOrThrow({ where: { name: "Primary look" } })).layoutOptions).toMatchObject({ eachCa: true });

  await clickAction(page, "Earlier looks of Primary look", { exact: true });
  const looks = page.getByRole("dialog", { name: "Earlier looks of Primary look" });
  await expect(looks).toContainText("Now: Standard Layout");
  await expect(looks).toContainText("each CA");
  const earlier = looks.getByRole("list", { name: "Earlier looks" }).getByRole("listitem");
  await expect(earlier).toHaveCount(2); // Standard Layout without the switch, and the branch's standard layout before that
  await expect(earlier.first()).toContainText("Standard Layout");
  await expect(earlier.first()).not.toContainText("each CA");
  await expect(earlier.last()).toContainText("The branch's standard layout");
  await expectAccessible(page, "the earlier looks window");

  await earlier
    .first()
    .getByRole("button", { name: /^Use the look of / })
    .click();
  await expect(page.getByText(/Primary look now has the look it had until /)).toBeVisible();
  await expect(looks).toBeHidden();
  const stored = await db.resultTemplate.findFirstOrThrow({ where: { name: "Primary look" } });
  expect(stored.layoutCode).toBe("DEFAULT");
  expect((stored.layoutOptions as Record<string, boolean>).eachCa).toBeFalsy();
});
