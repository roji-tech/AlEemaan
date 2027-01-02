import type { Page } from "@playwright/test";

// Flipping the theme in a browser spec, the way every accessibility scan has to do it.
//
// The colours are CSS variables, so the toggle (and a test) changes `data-theme` on <html> and nothing reloads. But the colours TRANSITION (`transition-colors`, 150 ms) when the
// theme flips, and axe samples whatever colour is painted at that instant: once it measured #565c6a on #a8acb4, which is neither theme's colour, and failed `color-contrast` on a screen
// that is fine in both. A spec that scans straight after flipping the theme fails now and then, on a different screen each run. So: flip the theme HERE, and this returns only once
// every running colour transition has finished.
//
// Once is not enough. With "reduce motion" (how the specs run) globals.css gives EVERY element a 0.01 ms transition, so a nested element only starts changing colour after its parent
// has finished: new transitions keep appearing, one level at a time. The same rule applies to a position or a stacking order that has just changed (a menu that has just opened).
// `transitionsDone` returns once two frames in a row have no transition running.
//
// Only transitions are waited for. An infinite animation (the loading spinner) never "finishes" and would hang this. `getAnimations()` brings the style up to date first, so the
// transitions that a change has just started exist by the time it returns.
export async function transitionsDone(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let quiet = 0, round = 0; quiet < 2 && round < 200; round++) {
      const running = document.getAnimations().filter((animation) => animation instanceof CSSTransition);
      if (running.length === 0) {
        quiet++;
        await new Promise((frame) => requestAnimationFrame(frame));
      } else {
        quiet = 0;
        await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
      }
    }
  });
}

export async function setTheme(page: Page, theme: string): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.dataset.theme = next;
  }, theme);
  await transitionsDone(page);
}

/// The theme the page is in now (the default is dark), to put it back after a scan in both.
export async function currentTheme(page: Page): Promise<string> {
  return page.evaluate(() => document.documentElement.dataset.theme ?? "dark");
}
