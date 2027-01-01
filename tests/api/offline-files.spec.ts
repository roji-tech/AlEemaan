import "../support/env";
import { test, expect } from "@playwright/test";
import { api } from "../support/http";

// What the app shows without a network (ISS-0025). The service worker keeps a few addresses for that moment, and a browser keeps such a list whole or not at all: with one address in it that does not
// answer 200 nothing is kept, and the person reads a line of plain text instead of the offline page.

test("every address the service worker keeps for the offline page answers 200 to a visitor who is not signed in", async () => {
  const worker = await api("/sw.js");
  expect(worker.status).toBe(200);
  const list = /PRECACHE_RESOURCES = \[([^\]]*)\]/.exec(worker.text)?.[1] ?? "";
  const kept = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  expect(kept).toContain("/offline");
  for (const path of kept) expect((await api(path)).status, path).toBe(200);
});
