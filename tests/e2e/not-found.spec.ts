import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { seedInstance } from "../support/db";
import { setTheme } from "../support/theme";

// An address that does not exist gets the app's own page (task 0197): the framework's default one styles itself inline, which the Content-Security-Policy refuses.

test.beforeAll(async () => {
  await seedInstance();
});

test("an unknown address says so, in the app's own styling, with a way back", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to the start page" })).toHaveAttribute("href", "/");
  for (const theme of ["dark", "light"]) {
    await setTheme(page, theme);
    const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(
      found.violations.map((v) => v.id),
      `${theme} theme`,
    ).toEqual([]);
  }
});
