import http from "node:http";
import type { AddressInfo } from "node:net";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "../support/fixtures";
import { seedInstance } from "../support/db";
import { HTTP_PORT } from "../support/env";

// Without a network (ISS-0025): no page can be opened, and the service worker, which kept the app's own offline page when the app was first opened, answers with that page. The browser reaches the app
// through a relay that the test closes and opens again, because Playwright's own offline switch does not reach a service worker.

test.beforeAll(async () => {
  await seedInstance();
});

/// The app at an address of its own. `close()` is the network going away; `open()` again is the network coming back at the same address.
function network(clientIp: string) {
  const relay = http.createServer((req, res) => {
    const app = http.request(
      { host: "localhost", port: HTTP_PORT, path: req.url, method: req.method, headers: { ...req.headers, "x-real-ip": clientIp } },
      (answer) => {
        res.writeHead(answer.statusCode!, answer.headers);
        answer.pipe(res);
      },
    );
    app.on("error", () => res.destroy());
    req.pipe(app);
  });
  let port = 0;
  return {
    open: async () => {
      await new Promise<void>((done) => relay.listen(port, done));
      port = (relay.address() as AddressInfo).port;
      return `http://localhost:${port}`;
    },
    close: async () => {
      const closed = new Promise((done) => relay.close(done));
      relay.closeAllConnections();
      await closed;
    },
  };
}

test("without a network the person reads the app's own offline page, and its button opens the app once the network is back", async ({
  page,
  clientIp,
}) => {
  const net = network(clientIp);
  const site = await net.open();
  try {
    await page.goto(`${site}/login`);
    const kept = () =>
      page.evaluate(async () => {
        const worker = (await navigator.serviceWorker.getRegistration())?.active;
        return { worker: worker?.state, page: (await caches.match("/offline"))?.status };
      });
    await expect.poll(kept, "the worker is at work and has kept the page").toEqual({ worker: "activated", page: 200 });

    await net.close();
    await page.goto(`${site}/dashboard`);
    const heading = page.getByRole("heading", { name: "You are currently offline" });
    await expect(heading).toBeVisible();
    await expect(page.getByText("could not be reached. Check your internet connection, then try again.")).toBeVisible();

    await net.open();
    await page.getByRole("link", { name: "Try Reconnecting" }).click();
    await expect(page).toHaveURL(`${site}/`);
    await expect(heading).toHaveCount(0);
  } finally {
    await net.close();
  }
});

test("the offline page promises nothing that is not on it", async ({ page }) => {
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "You are currently offline" })).toBeVisible();
  await expect(page.getByText(/quick tools/i)).toHaveCount(0); // that button is the signed-in screens' own
});

for (const theme of ["dark", "light"] as const)
  test(`the offline page has no accessibility problem (${theme} theme)`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "theme", value: theme, url: baseURL! }]);
    await page.goto("/offline");
    await expect(page.getByRole("heading", { name: "You are currently offline" })).toBeVisible();
    const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
