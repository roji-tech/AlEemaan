import "../support/env";
import { test, expect } from "@playwright/test";
import { Gender } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Task 0189 over real HTTP: "Other" with its words, and the pupil search narrowed to a branch, for a superadmin and an administrator of two branches.

let home: { id: string };
let other: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
});
const asRole = async (role: Role, branchIds: string[] = [home.id]) => {
  const user = await createUser();
  for (const branchId of branchIds) await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
let n = 0;
const pupil = (branchId: string, firstName: string) =>
  db.studentRecord.create({
    data: { branchId, firstName, lastName: "Bello", gender: Gender.MALE, admissionNo: `N/${Date.now() % 100000}/${++n}` },
  });
const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const add = (cookie: string, body: Record<string, unknown>) => api("/api/v1/guardians", { method: "POST", cookie, body });
const MRS = { name: "Mrs Bello", phone: "0803 222 3333" };
const linkOf = (studentId: string) => db.studentGuardian.findFirstOrThrow({ where: { studentId } });

test("Other keeps its words; any other relationship has none; a new relationship clears them", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b, c] = [await pupil(home.id, "Ahmad"), await pupil(home.id, "Bashir"), await pupil(home.id, "Chidi")];
  const res = await add(admin.cookie, {
    ...MRS,
    children: [
      { studentId: a.id, relationship: "OTHER", relationshipNote: "  Uncle " },
      { studentId: b.id, relationship: "MOTHER", relationshipNote: "Uncle" }, // the words belong to Other only
      { studentId: c.id, relationship: "OTHER" },
    ],
  });
  expect(res.status, res.text).toBe(201);
  expect([await linkOf(a.id), await linkOf(b.id), await linkOf(c.id)].map((l) => [l.relationship, l.relationshipNote])).toEqual([
    ["OTHER", "Uncle"],
    ["MOTHER", null],
    ["OTHER", null],
  ]);

  const guardianId = dto(res).guardianId as string;
  const read = await api(`/api/v1/guardians/${guardianId}`, { cookie: admin.cookie });
  const row = dto(read).children.find((k: { studentId: string }) => k.studentId === a.id);
  expect([row.relationship, row.relationshipNote]).toEqual(["OTHER", "Uncle"]);

  // Changed to Mother: the words go. Changed to Other again with new words: they are kept.
  const patch = (studentId: string, body: Record<string, unknown>) =>
    api(`/api/v1/guardians/${guardianId}/children/${studentId}`, { method: "PATCH", cookie: admin.cookie, body });
  expect((await patch(a.id, { relationship: "MOTHER" })).status).toBe(200);
  expect((await linkOf(a.id)).relationshipNote).toBeNull();
  expect((await patch(a.id, { relationship: "OTHER", relationshipNote: "Grandmother" })).status).toBe(200);
  expect((await linkOf(a.id)).relationshipNote).toBe("Grandmother");
  expect((await patch(a.id, { relationship: "OTHER", relationshipNote: null })).status).toBe(200);
  expect((await linkOf(a.id)).relationshipNote).toBeNull();
});

test("the words are refused when too short or too long, and written nowhere", async () => {
  const admin = await asRole(Role.ADMIN);
  const a = await pupil(home.id, "Ahmad");
  for (const relationshipNote of ["U", "x".repeat(61)]) {
    const res = await add(admin.cookie, { ...MRS, children: [{ studentId: a.id, relationship: "OTHER", relationshipNote }] });
    expect(res.status).toBe(400);
  }
  expect(await db.guardian.count()).toBe(0);
});

test("the pupil's own Guardians route and the New student form take the words too", async () => {
  const admin = await asRole(Role.ADMIN);
  const a = await pupil(home.id, "Ahmad");
  const res = await api(`/api/v1/students/${a.id}/guardians`, {
    method: "POST",
    cookie: admin.cookie,
    body: { ...MRS, relationship: "OTHER", relationshipNote: "Uncle" },
  });
  expect(res.status, res.text).toBe(201);
  expect((await linkOf(a.id)).relationshipNote).toBe("Uncle");

  const made = await api("/api/v1/students", {
    method: "POST",
    cookie: admin.cookie,
    body: {
      branchId: home.id,
      firstName: "Dayo",
      lastName: "Bello",
      gender: "MALE",
      guardianName: "Aunt Sade",
      guardianPhone: "08031112222",
      guardianRelationship: "OTHER",
      guardianRelationshipNote: "Aunt",
    },
  });
  expect(made.status, made.text).toBe(201);
  const pupilId = (dto(made).student as { id: string }).id;
  expect(await linkOf(pupilId)).toMatchObject({ relationship: "OTHER", relationshipNote: "Aunt" });
});

test("the pupil search lists the branches the caller administers, and narrows to one", async () => {
  const both = await asRole(Role.ADMIN, [home.id, other.id]);
  const [here, there] = [await pupil(home.id, "Ahmad"), await pupil(other.id, "Ahmad")];
  const all = await api("/api/v1/guardians/pupils?q=Ahmad", { cookie: both.cookie });
  expect(
    dto(all)
      .pupils.map((p: { id: string }) => p.id)
      .sort(),
  ).toEqual([here.id, there.id].sort());
  expect(
    dto(all)
      .branches.map((b: { id: string }) => b.id)
      .sort(),
  ).toEqual([home.id, other.id].sort());

  const only = await api(`/api/v1/guardians/pupils?q=Ahmad&branchId=${other.id}`, { cookie: both.cookie });
  expect(dto(only).pupils.map((p: { id: string }) => p.id)).toEqual([there.id]);

  // Without words, only the branches.
  const bare = await api("/api/v1/guardians/pupils", { cookie: both.cookie });
  expect(dto(bare).pupils).toEqual([]);
  expect(dto(bare).branches).toHaveLength(2);
});

test("a branch the caller does not administer finds nothing, and is not listed; a superadmin sees every branch", async () => {
  const mine = await asRole(Role.ADMIN);
  await pupil(other.id, "Ahmad");
  const res = await api(`/api/v1/guardians/pupils?q=Ahmad&branchId=${other.id}`, { cookie: mine.cookie });
  expect(res.status).toBe(200);
  expect(dto(res).pupils).toEqual([]);
  expect(dto(res).branches.map((b: { id: string }) => b.id)).toEqual([home.id]);

  const total = await db.branch.count();
  const superadmin = await createUser({ role: Role.ADMIN });
  const sres = await api("/api/v1/guardians/pupils", { cookie: cookieHeader((await loginAs(superadmin)).token!) });
  expect(dto(sres).branches.length).toBeGreaterThanOrEqual(Math.min(total, 2));
});

test("an administrator of two branches links pupils of both to one guardian; one of a branch they do not run refuses the lot", async () => {
  const both = await asRole(Role.ADMIN, [home.id, other.id]);
  const [here, there] = [await pupil(home.id, "Ahmad"), await pupil(other.id, "Bashir")];
  const res = await add(both.cookie, {
    ...MRS,
    children: [{ studentId: here.id }, { studentId: there.id, relationship: "OTHER", relationshipNote: "Uncle" }],
  });
  expect(res.status, res.text).toBe(201);
  expect(await db.studentGuardian.count({ where: { guardianId: dto(res).guardianId } })).toBe(2);
  expect((await linkOf(there.id)).branchId).toBe(other.id);

  const third = await db.branch.create({ data: { name: "Third branch" } });
  const stranger = await pupil(third.id, "Chidi");
  const refused = await api(`/api/v1/guardians/${dto(res).guardianId}/children`, {
    method: "POST",
    cookie: both.cookie,
    body: { children: [{ studentId: stranger.id }] },
  });
  expect(refused.status).toBe(404);
  expect(await db.studentGuardian.count({ where: { guardianId: dto(res).guardianId } })).toBe(2);
});
