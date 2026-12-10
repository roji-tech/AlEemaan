import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Task 0180 over real HTTP: one person's role in every branch, set together by a superadmin, and what that person can then do in each.

let a: { id: string; name: string };
let b: { id: string; name: string };
let c: { id: string; name: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  await seedInstance();
  [a, b, c] = await db.branch.findMany({ orderBy: { name: "asc" }, take: 3 });
});

const signedIn = async (user: Awaited<ReturnType<typeof createUser>>) => cookieHeader((await loginAs(user)).token!);
const make = async (opts: { superAdmin?: boolean; role?: Role; branchId?: string; name?: string } = {}) => {
  const user = await createUser({ superAdmin: opts.superAdmin ?? false, name: opts.name });
  if (opts.role) await db.membership.create({ data: { userId: user.id, branchId: opts.branchId ?? a.id, role: opts.role } });
  return user;
};
const boss = async () => {
  const user = await make({ superAdmin: true, role: Role.ADMIN, name: "Head Boss" });
  return { user, cookie: await signedIn(user) };
};
const memberId = async (userId: string) => (await db.membership.findFirstOrThrow({ where: { userId }, orderBy: { createdAt: "asc" } })).id;
const url = (id: string) => `/api/v1/members/${id}/branches`;
type Wanted = { branchId: string; role: string | null }[];
const save = (cookie: string | undefined, id: string, roles: Wanted, password?: string) =>
  api(url(id), { method: "PUT", cookie, body: { roles, ...(password ? { stepUp: { type: "password", value: password } } : {}) } });
const held = async (userId: string) =>
  Object.fromEntries((await db.membership.findMany({ where: { userId, deactivatedAt: null } })).map((m) => [m.branchId, m.role as string]));

test("only a superadmin sees or sets them, nobody their own, and making an administrator needs their password", async () => {
  const me = await boss();
  const person = await make({ role: Role.TEACHING_STAFF });
  const id = await memberId(person.id);
  const branchAdmin = await signedIn(await make({ role: Role.ADMIN }));
  const teacher = await signedIn(person);
  const toAdmin: Wanted = [{ branchId: a.id, role: "ADMIN" }];

  expect((await api(url(id))).status).toBe(401);
  for (const cookie of [branchAdmin, teacher]) {
    expect((await api(url(id), { cookie })).status).toBe(403);
    expect((await save(cookie, id, toAdmin, "x")).status).toBe(403);
  }
  const listed = await api(url(id), { cookie: me.cookie });
  expect(listed.status, listed.text).toBe(200);
  expect(listed.json.data.branches).toHaveLength(4);
  expect(listed.json.data.branches.find((x: { branchId: string }) => x.branchId === a.id).role).toBe("TEACHING_STAFF");
  expect((await api(url("nobody"), { cookie: me.cookie })).status).toBe(404);
  expect((await save(me.cookie, await memberId(me.user.id), toAdmin, me.user.password)).status).toBe(409);

  expect((await save(me.cookie, id, toAdmin)).status).toBe(400);
  expect((await save(me.cookie, id, toAdmin, "not my password")).status).toBe(403);
  expect(await held(person.id)).toEqual({ [a.id]: "TEACHING_STAFF" });
  expect((await save(me.cookie, id, toAdmin, me.user.password)).status).toBe(200);
  expect(await held(person.id)).toEqual({ [a.id]: "ADMIN" });
});

test("administrator in two branches and staff in a third: set at once, on the staff list, and judged branch by branch", async () => {
  const me = await boss();
  const person = await make({ role: Role.TEACHING_STAFF, branchId: c.id, name: "Tola Ade" });
  await db.staffRecord.create({
    data: { branchId: c.id, userId: person.id, category: "TEACHING", firstName: "Tola", lastName: "Ade", qualification: "B.Ed" },
  });
  const id = await memberId(person.id);

  const done = await save(
    me.cookie,
    id,
    [
      { branchId: a.id, role: "ADMIN" },
      { branchId: b.id, role: "ADMIN" },
    ],
    me.user.password,
  );
  expect([done.status, done.json.data.changed], done.text).toEqual([200, 2]);
  expect(await held(person.id)).toEqual({ [a.id]: "ADMIN", [b.id]: "ADMIN", [c.id]: "TEACHING_STAFF" });
  // their details went with them to the staff list of A and B, tied to the same person
  const records = await db.staffRecord.findMany({ where: { userId: person.id } });
  expect(records.map((r) => [r.branchId, r.qualification]).sort()).toEqual([a.id, b.id, c.id].map((x) => [x, "B.Ed"]).sort());
  expect(new Set(records.map((r) => r.personId)).size).toBe(1);
  expect(await db.auditLog.count({ where: { action: "MEMBER_ADDED" } })).toBe(2);

  const cookie = await signedIn(person);
  const addSubject = (branchId: string) =>
    api("/api/v1/academics/subjects", { method: "POST", cookie, body: { branchId, name: "Robotics" } });
  expect((await addSubject(a.id)).status).toBe(201);
  expect((await addSubject(b.id)).status).toBe(201);
  expect((await addSubject(c.id)).status).toBe(403);
  const people = await api("/api/v1/members?pageSize=100", { cookie });
  const branchesSeen = new Set((people.json.data.members as { branchId: string }[]).map((m) => m.branchId));
  expect(branchesSeen.has(c.id)).toBe(false);
});

test("no access deactivates and adding again reactivates; all of a save happens or none; pupils and parents are left alone", async () => {
  const me = await boss();
  const person = await make({ role: Role.TEACHING_STAFF });
  const id = await memberId(person.id);
  await db.membership.create({ data: { userId: person.id, branchId: c.id, role: Role.PARENT } });

  const mixed = await save(me.cookie, id, [
    { branchId: b.id, role: "NON_TEACHING_STAFF" },
    { branchId: c.id, role: "TEACHING_STAFF" },
  ]);
  expect([mixed.status, mixed.json.error.message.includes(c.name)]).toEqual([409, true]);
  expect(await held(person.id)).toEqual({ [a.id]: "TEACHING_STAFF", [c.id]: "PARENT" });
  expect(await db.staffRecord.count({ where: { userId: person.id } })).toBe(0);

  // moved from A to B in one save: never without a branch, so never signed out
  const moved = await save(me.cookie, id, [
    { branchId: a.id, role: null },
    { branchId: b.id, role: "NON_TEACHING_STAFF" },
  ]);
  expect([moved.status, moved.json.data.signedOut], moved.text).toEqual([200, false]);
  expect(await held(person.id)).toEqual({ [b.id]: "NON_TEACHING_STAFF", [c.id]: "PARENT" });
  expect((await save(me.cookie, id, [{ branchId: a.id, role: "TEACHING_STAFF" }])).status).toBe(200);
  expect(await db.membership.count({ where: { userId: person.id } })).toBe(3);
  expect((await held(person.id))[a.id]).toBe("TEACHING_STAFF");

  expect((await save(me.cookie, id, [{ branchId: "no-such-branch", role: "ADMIN" }], me.user.password)).status).toBe(400);
  expect((await save(me.cookie, id, [])).status).toBe(400);
});
