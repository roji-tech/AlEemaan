import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// The activity log (task 0197): superadmins read what the app records, newest first, filtered and paged; nobody else does; nothing that looks like a secret is shown.

const API = "/api/v1/activity";
let home: { id: string; name: string };

async function signedIn(role: Role, name: string, superAdmin?: boolean) {
  const user = await createUser({ role, superAdmin, name });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
}

const entry = (actorUserId: string, action: string, targetType: string, targetId: string, at: string, afterValue?: object) =>
  db.auditLog.create({
    data: { actorUserId, action, targetType, targetId, createdAt: new Date(at), ...(afterValue ? { afterValue } : {}) },
  });

type Item = { action: string; label: string; actor: { name: string }; target: { name: string | null }; after: unknown; at: string };

test.beforeAll(async () => {
  await resetDatabase();
  home = await seedInstance();
});
test.beforeEach(async () => {
  await db.auditLog.deleteMany({});
});

test("only a superadmin reads it", async () => {
  const teacher = await signedIn(Role.TEACHING_STAFF, "Tess Teacher");
  const branchAdmin = await signedIn(Role.ADMIN, "Bola Branch", false);
  const root = await signedIn(Role.ADMIN, "Rita Root");
  expect((await api(API)).status).toBe(401);
  expect((await api(API, { cookie: teacher.cookie })).status).toBe(403);
  expect((await api(API, { cookie: branchAdmin.cookie })).status).toBe(403);
  const ok = await api(API, { cookie: root.cookie });
  expect(ok.status).toBe(200);
  expect(ok.headers.get("cache-control")).toContain("no-store");
});

test("it names who did what to whom, newest first, and pages without repeating or losing an entry", async () => {
  const root = await signedIn(Role.ADMIN, "Rita Root");
  await db.auditLog.deleteMany({});
  await entry(root.user.id, "BRANCH_RENAMED", "Branch", home.id, "2027-01-01T09:00:00Z", { name: home.name });
  await entry("family-sign-in", "PORTAL_SIGNIN_FAILED", "StudentRecord", "gone", "2027-01-02T09:00:00Z");
  for (let i = 0; i < 5; i++) await entry(root.user.id, "MEMBER_ADDED", "User", root.user.id, "2027-01-03T09:00:00Z");

  const seen: string[] = [];
  let after: string | null = null;
  const items: Item[] = [];
  do {
    const page = await api(`${API}?limit=3${after ? `&after=${after}` : ""}`, { cookie: root.cookie });
    expect(page.status).toBe(200);
    for (const item of page.json.data.items as (Item & { id: string })[]) {
      seen.push(item.id);
      items.push(item);
    }
    after = page.json.meta.nextCursor;
  } while (after);
  expect(seen).toHaveLength(7);
  expect(new Set(seen).size).toBe(7);
  expect(items.map((i) => i.action)).toEqual([...Array(5).fill("MEMBER_ADDED"), "PORTAL_SIGNIN_FAILED", "BRANCH_RENAMED"]);
  expect(items[0]).toMatchObject({ label: "Member added", actor: { name: "Rita Root" }, target: { name: "Rita Root" } });
  expect(items[5]).toMatchObject({ actor: { name: "Family sign-in page" }, target: { name: null } });
  expect(items[6]).toMatchObject({ target: { name: home.name }, after: { name: home.name } });
});

test("it filters by kind of action, by person and by date", async () => {
  const root = await signedIn(Role.ADMIN, "Rita Root");
  const other = await createUser({ role: Role.ADMIN, name: "Omar Other" });
  await db.auditLog.deleteMany({});
  await entry(root.user.id, "BRANCH_CREATED", "Branch", home.id, "2027-01-01T09:00:00Z");
  await entry(other.id, "BRANCH_RENAMED", "Branch", home.id, "2027-01-05T09:00:00Z");
  const actions = async (query: string) => {
    const res = await api(`${API}?${query}`, { cookie: root.cookie });
    expect(res.status, query).toBe(200);
    return (res.json.data.items as Item[]).map((i) => i.action);
  };
  expect(await actions("action=BRANCH_CREATED")).toEqual(["BRANCH_CREATED"]);
  expect(await actions("actor=omar")).toEqual(["BRANCH_RENAMED"]);
  expect(await actions(`actor=${encodeURIComponent(other.email.toUpperCase())}`)).toEqual(["BRANCH_RENAMED"]);
  expect(await actions("actor=nobody-by-that-name")).toEqual([]);
  expect(await actions("from=2027-01-02")).toEqual(["BRANCH_RENAMED"]);
  expect(await actions("to=2027-01-01")).toEqual(["BRANCH_CREATED"]);
  expect(await actions("from=2027-01-01&to=2027-01-05")).toEqual(["BRANCH_RENAMED", "BRANCH_CREATED"]);
  const all = await api(API, { cookie: root.cookie });
  expect((all.json.data.actions as { action: string }[]).map((a) => a.action)).toEqual(["BRANCH_CREATED", "BRANCH_RENAMED"]);
  for (const bad of ["from=yesterday", "to=2027-13-01", "after=nonsense", "limit=0", "limit=1000", "action=a&action=b"])
    expect((await api(`${API}?${bad}`, { cookie: root.cookie })).status, bad).toBe(400);
});

test("a value whose name looks like a secret is never shown, however deep it sits", async () => {
  const root = await signedIn(Role.ADMIN, "Rita Root");
  await db.auditLog.deleteMany({});
  await entry(root.user.id, "SCHOOL_SETTINGS_UPDATED", "SchoolSettings", "global", "2027-01-01T09:00:00Z", {
    name: "The School",
    apiSecret: "s3cr3t-value",
    nested: [{ passwordHash: "$2b$hash-value", keep: 1, resetToken: "tok-value" }],
  });
  const res = await api(API, { cookie: root.cookie });
  expect(res.text).not.toContain("s3cr3t-value");
  expect(res.text).not.toContain("hash-value");
  expect(res.text).not.toContain("tok-value");
  expect(res.json.data.items[0].after).toEqual({
    name: "The School",
    apiSecret: "hidden",
    nested: [{ passwordHash: "hidden", keep: 1, resetToken: "hidden" }],
  });
});
