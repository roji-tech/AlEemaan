import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { mailAfterGrace, resetOutbox, waitForMail, type SentEmail } from "../support/outbox";

// Task 0156: resending several invitations at once. Each is what the single Resend does (new link, old one dead, audited); each id gets its own answer; one person with several branches
// gets one e-mail; a branch administrator reaches only their own branches; the limits hold.

const INVITATIONS = "/api/v1/invitations";
let home: { id: string };
let other: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  await resetOutbox();
  home = await seedInstance();
  other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
});

const asRole = async (role: Role, branchIds: string[] = [home.id]) => {
  const user = await createUser();
  for (const branchId of branchIds) await db.membership.create({ data: { userId: user.id, branchId, role } });
  return cookieHeader((await loginAs(user)).token!);
};
const superAdmin = async () => cookieHeader((await loginAs(await createUser({ role: Role.ADMIN }))).token!);

let n = 0;
const address = () => `again${++n}-${Date.now()}@invite.test`;
async function invite(cookie: string, email: string, extra: Record<string, unknown> = {}) {
  const sent = await api(INVITATIONS, { method: "POST", cookie, body: { email, role: "TEACHING_STAFF", branchId: home.id, ...extra } });
  expect(sent.status, sent.text).toBe(201);
  return (sent.json.data.invitation as { id: string }).id;
}
const resend = (cookie: string, ids: unknown) => api(`${INVITATIONS}/resend`, { method: "POST", cookie, body: { ids } });
const tokensIn = (mail: SentEmail) => [...mail.text.matchAll(/#token=([A-Za-z0-9_-]{43})/g)].map((m) => m[1]);
const preview = async (token: string) => (await api(`${INVITATIONS}/preview`, { body: { token } })).status;
const answers = (reply: { json: { data: { outcomes: { id: string; result: string }[] } } }) =>
  Object.fromEntries(reply.json.data.outcomes.map((o) => [o.id, o.result]));

test("several go at once: each gets a new link, the old one dies, and each is audited", async () => {
  const admin = await asRole(Role.ADMIN);
  const emails = [address(), address()];
  const ids = [await invite(admin, emails[0]), await invite(admin, emails[1])];
  const first = [tokensIn((await waitForMail(emails[0]))[0])[0], tokensIn((await waitForMail(emails[1]))[0])[0]];

  // Naming one twice resends it once.
  const reply = await resend(admin, [...ids, ids[0]]);
  expect(reply.status, reply.text).toBe(200);
  expect(reply.json.data.sent).toBe(2);
  expect(answers(reply)).toEqual({ [ids[0]]: "sent", [ids[1]]: "sent" });
  for (const [i, email] of emails.entries()) {
    const mail = await waitForMail(email, 2);
    const token = tokensIn(mail[1])[0];
    expect(token).not.toBe(first[i]);
    expect(await preview(first[i])).toBe(400);
    expect(await preview(token)).toBe(200);
  }
  expect(await db.auditLog.count({ where: { action: "INVITATION_RESENT", targetId: { in: ids } } })).toBe(2);
});

test("one person ticked for two branches gets one e-mail with a link for each", async () => {
  const boss = await superAdmin();
  const email = address();
  const ids = [await invite(boss, email), await invite(boss, email, { branchId: other.id })];
  await waitForMail(email, 2);

  expect((await resend(boss, ids)).json.data.sent).toBe(2);
  const mail = await waitForMail(email, 3);
  const tokens = tokensIn(mail[2]);
  expect(tokens).toHaveLength(2);
  for (const token of tokens) expect(await preview(token)).toBe(200);
  expect(await mailAfterGrace(email)).toHaveLength(3);
});

test("a draft, a revoked one, an unknown id and what the caller may not see all answer 'gone', and nothing about them changes", async () => {
  const boss = await superAdmin();
  const admin = await asRole(Role.ADMIN);
  const draft = await invite(admin, address(), { draft: true });
  const revoked = await invite(admin, address());
  await api(`${INVITATIONS}/${revoked}`, { method: "DELETE", cookie: admin });
  const elsewhere = await invite(boss, address(), { branchId: other.id });
  const administrator = await invite(boss, address(), { role: "ADMIN" });
  const open = await invite(admin, address());
  const before = await db.invitation.findMany({
    where: { id: { in: [draft, revoked, elsewhere, administrator] } },
    orderBy: { id: "asc" },
  });

  const reply = await resend(admin, [draft, revoked, elsewhere, administrator, "no-such-id", open]);
  expect(reply.status, reply.text).toBe(200);
  expect(answers(reply)).toEqual({
    [draft]: "gone",
    [revoked]: "gone",
    [elsewhere]: "gone",
    [administrator]: "gone",
    "no-such-id": "gone",
    [open]: "sent",
  });
  expect(
    await db.invitation.findMany({ where: { id: { in: [draft, revoked, elsewhere, administrator] } }, orderBy: { id: "asc" } }),
  ).toEqual(before);
});

test("one invitation is resent three times in five minutes, by this or by the single Resend", async () => {
  const admin = await asRole(Role.ADMIN);
  const id = await invite(admin, address());
  expect((await api(`${INVITATIONS}/${id}/resend`, { method: "POST", cookie: admin, body: {} })).status).toBe(200);
  expect(answers(await resend(admin, [id]))[id]).toBe("sent");
  expect(answers(await resend(admin, [id]))[id]).toBe("sent");
  const fourth = await resend(admin, [id]);
  expect(fourth.status, fourth.text).toBe(200);
  expect(fourth.json.data.sent).toBe(0);
  expect(answers(fourth)[id]).toBe("recent");
});

test("only administrators, and only a list of 1 to 20 ids", async () => {
  const admin = await asRole(Role.ADMIN);
  const id = await invite(admin, address());
  expect((await resend(await asRole(Role.TEACHING_STAFF), [id])).status).toBe(403);
  expect((await resend("", [id])).status).toBe(401);
  for (const bad of [[], Array.from({ length: 21 }, (_, i) => `id${i}`), "x", [""]]) {
    expect((await resend(admin, bad)).status, JSON.stringify(bad).slice(0, 40)).toBe(400);
  }
  expect((await api(`${INVITATIONS}/resend`, { method: "POST", cookie: admin, body: { ids: [id], all: true } })).status).toBe(400);
  expect(await db.auditLog.count({ where: { action: "INVITATION_RESENT" } })).toBe(0);
});
