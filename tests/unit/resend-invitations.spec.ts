import { expect, test } from "@playwright/test";
import { resentText } from "@/components/users/model";
import { getEmailTransport } from "@/lib/email/transport";

// Task 0156: what the page says after resending several, and the e-mail service's "too fast" answer being tried again (a dropped invitation e-mail leaves a person with no working link).

test("the message says what went, and why the rest did not", () => {
  expect(resentText({ sent: 1, gone: 0, recent: 0, waiting: 0 })).toBe("1 invitation sent again. Its earlier link no longer works.");
  expect(resentText({ sent: 3, gone: 1, recent: 0, waiting: 0 })).toBe(
    "3 invitations sent again. Their earlier links no longer work. 1 was no longer open.",
  );
  expect(resentText({ sent: 0, gone: 0, recent: 2, waiting: 5 })).toBe(
    "No invitation was resent. 2 were resent several times just now: wait a few minutes. 5 are still ticked: too many in a few minutes, try again shortly.",
  );
});

test.describe("the e-mail service", () => {
  const ENV = ["EMAIL_TRANSPORT", "RESEND_API_KEY", "EMAIL_FROM"] as const;
  const saved: Partial<Record<(typeof ENV)[number], string | undefined>> = {};
  const realFetch = globalThis.fetch;
  let calls = 0;
  test.beforeEach(() => {
    for (const key of ENV) saved[key] = process.env[key];
    Object.assign(process.env, { EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "not-a-real-key", EMAIL_FROM: "school@example.school" });
    calls = 0;
  });
  test.afterEach(() => {
    globalThis.fetch = realFetch;
    for (const key of ENV) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  const answering = (...statuses: number[]) => {
    globalThis.fetch = async () => new Response(null, { status: statuses[Math.min(calls++, statuses.length - 1)] });
  };
  const send = () => getEmailTransport().send({ to: "someone@example.school", subject: "S", text: "T" });

  test("'too fast' is tried again and then goes", async () => {
    answering(429, 200);
    await send();
    expect(calls).toBe(2);
  });

  test("it gives up after three tries", async () => {
    answering(429);
    await expect(send()).rejects.toThrow("429");
    expect(calls).toBe(3);
  });

  test("another refusal is not tried again", async () => {
    answering(422);
    await expect(send()).rejects.toThrow("422");
    expect(calls).toBe(1);
  });
});
