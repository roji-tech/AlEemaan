import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, codeFor, createUser, db, enableMfa, resetDatabase, rewindMfa, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { base32Decode } from "@/lib/auth/mfa/base32";

// "Administrators must use two-step verification" (task 0197): off until a superadmin turns it on; while it is on, an administrator without it can set it up and do nothing else.

const SWITCH = "/api/v1/settings/admin-two-step";

test.beforeAll(async () => {
  await seedInstance();
});
test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase(); // no other spec may meet the switch on
});

async function signedIn(role: Role, superAdmin?: boolean) {
  const user = await createUser({ role, superAdmin });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
}

/// A superadmin with two-step verification, signed in BEFORE it is enabled (so no second step is asked for at sign-in).
async function enrolledSuper() {
  const a = await signedIn(Role.ADMIN);
  const mfa = await enableMfa(a.user.id);
  return { ...a, mfa };
}

const turn = (cookie: string, required: boolean, stepUp?: { type: string; value: string }) =>
  api(SWITCH, { method: "PATCH", cookie, body: { required, ...(stepUp ? { stepUp } : {}) } });

async function turnOn() {
  const root = await enrolledSuper();
  const done = await turn(root.cookie, true, { type: "totp", value: codeFor(root.mfa.secret) });
  expect(done.status).toBe(200);
  await rewindMfa(root.user.id);
  return root;
}

test("only a superadmin sees or changes the switch, and turning it on needs their own two-step and a fresh proof", async () => {
  const branchAdmin = await signedIn(Role.ADMIN, false);
  expect((await api(SWITCH, { cookie: branchAdmin.cookie })).status).toBe(403);
  expect((await turn(branchAdmin.cookie, true, { type: "password", value: branchAdmin.user.password })).status).toBe(403);

  const bare = await signedIn(Role.ADMIN);
  const view = await api(SWITCH, { cookie: bare.cookie });
  expect(view.status).toBe(200);
  expect(view.json.data).toMatchObject({ required: false, available: true, callerEnrolled: false });
  const refused = await turn(bare.cookie, true, { type: "password", value: bare.user.password });
  expect(refused.status).toBe(409);
  expect(refused.json.error.code).toBe("ENROL_FIRST");

  const root = await enrolledSuper();
  expect((await turn(root.cookie, true)).status).toBe(400); // no proof
  expect((await turn(root.cookie, true, { type: "password", value: root.user.password })).status).toBe(403); // a password is not enough for them
  expect(await db.settingValue.count({ where: { key: "security.adminTwoStep" } })).toBe(0);

  expect((await turn(root.cookie, true, { type: "totp", value: codeFor(root.mfa.secret) })).status).toBe(200);
  expect((await api(SWITCH, { cookie: root.cookie })).json.data).toMatchObject({ required: true, callerEnrolled: true });
  const log = await db.auditLog.findFirstOrThrow({ where: { action: "ADMIN_TWO_STEP_CHANGED" } });
  expect([log.beforeValue, log.afterValue]).toEqual([{ required: false }, { required: true }]);
});

test("while it is on, an administrator without it is held at setting it up; staff who are not administrators are not", async () => {
  const branchAdmin = await signedIn(Role.ADMIN, false);
  const teacher = await signedIn(Role.TEACHING_STAFF);
  expect((await api("/api/v1/invitations", { cookie: branchAdmin.cookie })).status).toBe(200);
  const OVERVIEW = "Your school at a glance.";
  expect((await api("/dashboard", { cookie: branchAdmin.cookie })).text).toContain(OVERVIEW);
  await turnOn();

  for (const path of ["/api/v1/invitations", "/api/v1/students", "/api/v1/settings/family-secrets"]) {
    const held = await api(path, { cookie: branchAdmin.cookie });
    expect(held.status, path).toBe(403);
    expect(held.json.error.code, path).toBe("TWO_STEP_REQUIRED");
  }
  expect((await api("/api/v1/auth/me", { cookie: branchAdmin.cookie })).status).toBe(200);
  expect((await api("/api/v1/auth/sessions", { cookie: branchAdmin.cookie })).status).toBe(200);

  // Pages: everything leads to the account page, which opens. The page has already started arriving (a loading screen) when it turns the person away, so the redirect is
  // inside the answer, not its status: what matters is that nothing of the page is in it. The second request is marked as a prefetch, which skips the proxy that tells a
  // page where it is: it must be turned away too.
  for (const headers of [{}, { purpose: "prefetch" }] as Record<string, string>[]) {
    const page = await api("/dashboard", { cookie: branchAdmin.cookie, headers });
    expect(page.text).toContain("/account?setup=two-step");
    expect(page.text).not.toContain(OVERVIEW);
  }
  const account = await api("/account", { cookie: branchAdmin.cookie });
  expect(account.status).toBe(200);
  expect(account.text).toContain("Set up two-step verification to continue.");

  expect((await api("/api/v1/students", { cookie: teacher.cookie })).json.error?.code).not.toBe("TWO_STEP_REQUIRED");

  // Setting it up through the real routes lets them in, without signing in again.
  const enrol = await api("/api/v1/auth/mfa/enroll", {
    method: "POST",
    cookie: branchAdmin.cookie,
    body: { password: branchAdmin.user.password },
  });
  expect(enrol.status).toBe(200);
  const secret = base32Decode(enrol.json.data.secret)!;
  const confirm = await api("/api/v1/auth/mfa/confirm", {
    method: "POST",
    cookie: branchAdmin.cookie,
    body: { code: codeFor(secret) },
  });
  expect(confirm.status).toBe(200);
  expect((await api("/api/v1/invitations", { cookie: branchAdmin.cookie })).status).toBe(200);
});

test("turning it off needs a fresh proof and lets everyone in again", async () => {
  const branchAdmin = await signedIn(Role.ADMIN, false);
  const root = await turnOn();
  expect((await turn(root.cookie, false)).status).toBe(400);
  expect((await turn(root.cookie, false, { type: "totp", value: codeFor(root.mfa.secret) })).status).toBe(200);
  expect((await api("/api/v1/invitations", { cookie: branchAdmin.cookie })).status).toBe(200);
});
