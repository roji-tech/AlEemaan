import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { signInThroughUi } from "./helpers";

// The activity log on the screen (task 0197): a superadmin finds it in the navigation, reads entries, opens one, filters, and it fits a phone.

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase();
});

for (const theme of ["dark", "light"] as const)
  test(`a superadmin reads the log, opens what changed and filters it (${theme} theme)`, async ({ page, baseURL, isMobile }) => {
    await page.context().addCookies([{ name: "theme", value: theme, url: baseURL! }]);
    const branch = await seedInstance();
    const root = await createUser({ role: Role.ADMIN, name: "Rita Root" });
    await signInThroughUi(page, root);
    await db.auditLog.create({
      data: {
        actorUserId: root.id,
        action: "BRANCH_RENAMED",
        targetType: "Branch",
        targetId: branch.id,
        beforeValue: { name: "An old name" },
        afterValue: { name: branch.name },
      },
    });
    await db.auditLog.create({ data: { actorUserId: root.id, action: "MEMBER_ADDED", targetType: "User", targetId: root.id } });

    if (isMobile) await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("link", { name: "Activity log" }).click();
    await expect(page).toHaveURL(/\/activity$/);
    await expect(page.getByRole("heading", { level: 1, name: "Activity log" })).toBeVisible();
    const list = page.getByRole("list", { name: "Activity" });
    const renamed = list.getByRole("listitem").filter({ hasText: "Branch renamed" });
    await expect(renamed).toContainText("Rita Root");
    await expect(renamed).toContainText(branch.name);
    await renamed.getByText("What changed").click();
    await expect(renamed).toContainText("An old name");
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
      .toBeLessThanOrEqual(0);
    const found = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    await page.getByLabel("Action").selectOption({ label: "Member added" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await page.getByLabel("Action").selectOption({ label: "Every action" });
    await page.getByLabel("Person").fill("nobody at all");
    await expect(page.getByText("Nothing matches.")).toBeVisible();
  });

test("a branch administrator is not offered it and cannot open it", async ({ page, isMobile }) => {
  const admin = await createUser({ role: Role.ADMIN, superAdmin: false });
  await signInThroughUi(page, admin);
  if (isMobile) await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("link", { name: "Activity log" })).toHaveCount(0);
  await page.goto("/activity");
  await expect(page.getByRole("heading", { name: "You don't have access to this page" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Activity" })).toHaveCount(0);
});
