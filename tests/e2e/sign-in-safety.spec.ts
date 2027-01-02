import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/fixtures";
import { Role, codeFor, createUser, enableMfa, resetDatabase, rewindMfa, seedInstance } from "../support/db";
import { currentTheme, setTheme } from "../support/theme";
import { base32Decode } from "@/lib/auth/mfa/base32";
import { codeField, fillCredentials, signInButton, signInWithSecondFactor, signOut } from "./helpers";

// The portal's code box hides what is typed, and the "administrators must use two-step verification" switch works from the screen (task 0197).

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/// No accessibility problem in either theme; the page is left in the theme it was in.
const accessible = async (page: Page, what: string) => {
  const before = await currentTheme(page);
  for (const theme of ["dark", "light"]) {
    await setTheme(page, theme);
    const found = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
      found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      `${what} (${theme} theme)`,
    ).toEqual([]);
  }
  await setTheme(page, before);
};

test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase();
});

test("the portal hides the code as it is typed, and shows it when asked", async ({ page }) => {
  await page.goto("/portal");
  const box = page.locator("#secret");
  await box.fill("ABCD-EFGH"); // waits for the form: the page first asks whether somebody is signed in
  await expect(box).toHaveAttribute("type", "password");
  const show = page.getByRole("button", { name: "Show code" });
  await show.click();
  await expect(box).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide code" }).click();
  await expect(box).toHaveAttribute("type", "password");
  await accessible(page, "portal sign-in");
});

test("a superadmin turns the requirement on; an administrator without two-step verification can only set it up, and then carries on", async ({
  page,
  browser,
  baseURL,
}) => {
  const root = await createUser({ role: Role.ADMIN, name: "Root Admin" });
  const { secret } = await enableMfa(root.id);
  const deputy = await createUser({ role: Role.ADMIN, superAdmin: false, name: "Deputy Admin" });

  await signInWithSecondFactor(page, root, { code: codeFor(secret) });
  await rewindMfa(root.id);
  await page.goto("/settings?tab=signin");
  const box = page.getByLabel("Administrators must use two-step verification");
  await expect(box).not.toBeChecked();
  await box.click();
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  await dialog.getByLabel("Authenticator code").fill(codeFor(secret));
  await dialog.getByRole("button", { name: "Confirm and save" }).click();
  await expect(box).toBeChecked();
  await accessible(page, "settings, sign-in access");
  await signOut(page);

  const other = await browser.newContext({ baseURL });
  const theirs = await other.newPage();
  await theirs.goto("/login");
  await fillCredentials(theirs, deputy.email, deputy.password);
  await signInButton(theirs).click(); // the overview sends them on to the account page
  await expect(theirs).toHaveURL(/\/account\?setup=two-step$/);
  await expect(theirs.getByText("Set up two-step verification to continue.")).toBeVisible();
  await theirs.goto("/students");
  await expect(theirs).toHaveURL(/\/account/);
  // A link inside the app too: the redirect once came from the shell's layout, which the browser replayed for ever and left the screen blank.
  await theirs.getByRole("link", { name: "Overview" }).first().click();
  await expect(theirs).toHaveURL(/\/account\?setup=two-step$/);
  await expect(theirs.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  await accessible(theirs, "account, held");
  await theirs.getByRole("button", { name: "Set up two-step verification" }).click();
  await theirs.getByLabel("Password", { exact: true }).fill(deputy.password);
  await theirs.getByRole("button", { name: "Continue" }).click();
  const key = (await theirs.getByText(/^[A-Z2-7]{4}( [A-Z2-7]{4}){7}$/).textContent())!.replace(/\s/g, "");
  await codeField(theirs).fill(codeFor(base32Decode(key)!));
  await theirs.getByRole("button", { name: "Turn on" }).click();
  await expect(theirs.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  await theirs.getByLabel("I have saved my recovery codes").check();
  await theirs.getByRole("button", { name: "Done" }).click();
  await theirs.goto("/students");
  await expect(theirs).toHaveURL(/\/students/);
  await other.close();
});
