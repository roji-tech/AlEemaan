import "../support/env";
import { test, expect } from "@playwright/test";
import { Gender } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Task 0185 over real HTTP: a guardian added from Users > Guardians with several pupils, more pupils connected to one, and the pupil search behind both. Above all, what a branch
// administrator cannot do (another branch's pupil, a guardian out of reach), and that a refused request writes nothing.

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
const pupil = (branchId: string, firstName: string, extra: Record<string, unknown> = {}) =>
  db.studentRecord.create({
    data: { branchId, firstName, lastName: "Bello", gender: Gender.MALE, admissionNo: `G/${Date.now() % 100000}/${++n}`, ...extra },
  });
const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const counts = async () => [await db.guardian.count(), await db.studentGuardian.count()];
const add = (cookie: string, body: Record<string, unknown>) => api("/api/v1/guardians", { method: "POST", cookie, body });
const addTo = (cookie: string, id: string, children: unknown[]) =>
  api(`/api/v1/guardians/${id}/children`, { method: "POST", cookie, body: { children } });
const search = (cookie: string, q: string, guardianId = "") =>
  api(`/api/v1/guardians/pupils?q=${encodeURIComponent(q)}${guardianId ? `&guardianId=${guardianId}` : ""}`, { cookie });
const MRS = { name: "Mrs Bello", phone: "0803 222 3333" };

test("signed out 401 and a teacher 403 on the three routes, with nothing written", async () => {
  const teacher = await asRole(Role.TEACHING_STAFF);
  const p = await pupil(home.id, "Ahmad");
  expect((await api("/api/v1/guardians", { method: "POST", body: { ...MRS, children: [{ studentId: p.id }] } })).status).toBe(401);
  expect((await api("/api/v1/guardians/pupils?q=Ahmad")).status).toBe(401);
  expect((await add(teacher.cookie, { ...MRS, children: [{ studentId: p.id }] })).status).toBe(403);
  expect((await addTo(teacher.cookie, "anyone", [{ studentId: p.id }])).status).toBe(403);
  expect((await search(teacher.cookie, "Ahmad")).status).toBe(403);
  expect(await counts()).toEqual([0, 0]);
});

test("a guardian is added with two pupils at once: both linked, main contact of each, their columns follow, and the card names them", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b] = [await pupil(home.id, "Ahmad"), await pupil(home.id, "Bashir")];
  const res = await add(admin.cookie, { ...MRS, children: [{ studentId: a.id, relationship: "MOTHER" }, { studentId: b.id }] });
  expect(res.status, res.text).toBe(201);
  expect([dto(res).reused, dto(res).added]).toEqual([false, 2]);
  const links = await db.studentGuardian.findMany({ where: { guardianId: dto(res).guardianId }, orderBy: { createdAt: "asc" } });
  expect(links.map((l) => [l.studentId, l.isMain, l.relationship])).toEqual([
    [a.id, true, "MOTHER"],
    [b.id, true, null],
  ]);
  for (const id of [a.id, b.id]) expect((await db.studentRecord.findUniqueOrThrow({ where: { id } })).guardianName).toBe("Mrs Bello");
  const list = await api("/api/v1/guardians", { cookie: admin.cookie });
  const card = dto(list).guardians[0];
  expect([card.children, card.kids.map((k: { name: string }) => k.name)]).toEqual([2, ["Ahmad Bello", "Bashir Bello"]]);
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_LINKED", actorUserId: admin.user.id } })).toBe(2);
});

test("the same phone and name is the same guardian: the pupils are added to them, not to a second record", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b] = [await pupil(home.id, "Ahmad"), await pupil(home.id, "Bashir")];
  const first = await add(admin.cookie, { ...MRS, children: [{ studentId: a.id }] });
  const second = await add(admin.cookie, { name: "mrs  bello", phone: "+234 803 222 3333", children: [{ studentId: b.id }] });
  expect(dto(second)).toMatchObject({ guardianId: dto(first).guardianId, reused: true, added: 1 });
  expect(await counts()).toEqual([1, 2]);
});

test("a branch administrator: one pupil of another branch, or an unknown one, refuses the whole request (same answer) and writes nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  const mine = await pupil(home.id, "Ahmad");
  const theirs = await pupil(other.id, "Chidi");
  const foreign = await add(admin.cookie, { ...MRS, children: [{ studentId: mine.id }, { studentId: theirs.id }] });
  const unknown = await add(admin.cookie, { ...MRS, children: [{ studentId: mine.id }, { studentId: "nobody" }] });
  expect([foreign.status, unknown.status]).toEqual([404, 404]);
  expect(foreign.json).toEqual(unknown.json);
  expect(await counts()).toEqual([0, 0]);
});

test("an administrator of one branch who only teaches in another cannot link that branch's pupils, nor find them", async () => {
  const both = await asRole(Role.ADMIN);
  await db.membership.create({ data: { userId: both.user.id, branchId: other.id, role: Role.TEACHING_STAFF } });
  const theirs = await pupil(other.id, "Chidi");
  expect((await add(both.cookie, { ...MRS, children: [{ studentId: theirs.id }] })).status).toBe(404);
  expect(dto(await search(both.cookie, "Chidi")).pupils).toEqual([]);
  expect(await counts()).toEqual([0, 0]);
});

test("an archived pupil refuses the whole request; more pupils than allowed is refused", async () => {
  const admin = await asRole(Role.ADMIN);
  const mine = await pupil(home.id, "Ahmad");
  const gone = await pupil(home.id, "Old", { archivedAt: new Date() });
  expect((await add(admin.cookie, { ...MRS, children: [{ studentId: mine.id }, { studentId: gone.id }] })).status).toBe(409);
  expect((await add(admin.cookie, { ...MRS, children: Array.from({ length: 21 }, (_, i) => ({ studentId: `p${i}` })) })).status).toBe(400);
  expect(await counts()).toEqual([0, 0]);
});

test("adding pupils to an existing guardian: only one in reach; a block stays; a pupil already linked is not counted", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b] = [await pupil(home.id, "Ahmad"), await pupil(home.id, "Bashir")];
  const theirs = await pupil(other.id, "Chidi");
  const g = await db.guardian.create({ data: { name: "Mrs Bello", phone: "08032223333", phoneKey: "8032223333" } });
  const stranger = await db.guardian.create({ data: { name: "Mr Obi" } });
  await db.studentGuardian.create({
    data: { studentId: a.id, branchId: home.id, guardianId: g.id, isMain: true, blockedAt: new Date(), blockedReason: "court order" },
  });
  await db.studentGuardian.create({ data: { studentId: theirs.id, branchId: other.id, guardianId: stranger.id, isMain: true } });

  expect((await addTo(admin.cookie, stranger.id, [{ studentId: b.id }])).status).toBe(404); // out of reach
  const res = await addTo(admin.cookie, g.id, [{ studentId: a.id, relationship: "FATHER" }, { studentId: b.id }]);
  expect(res.status, res.text).toBe(201);
  expect(dto(res).added).toBe(1);
  expect(dto(res).guardian.children).toHaveLength(2);
  const first = await db.studentGuardian.findFirstOrThrow({ where: { studentId: a.id, guardianId: g.id } });
  expect([first.relationship, first.blockedReason]).toEqual(["FATHER", "court order"]);
  expect(first.blockedAt).not.toBeNull();
  expect(await db.studentGuardian.count({ where: { guardianId: stranger.id } })).toBe(1);
});

test("the pupil search: every word, admission number, who their guardians are, and which are already linked", async () => {
  const admin = await asRole(Role.ADMIN);
  const a = await pupil(home.id, "Ahmad");
  await pupil(home.id, "Ahmadu", { lastName: "Sani" });
  await pupil(home.id, "Ahmed", { archivedAt: new Date() });
  await pupil(other.id, "Ahmad");
  const g = await db.guardian.create({ data: { name: "Mrs Bello" } });
  await db.studentGuardian.create({ data: { studentId: a.id, branchId: home.id, guardianId: g.id, isMain: true } });

  const found = dto(await search(admin.cookie, "ahm")).pupils;
  expect(found.map((p: { name: string }) => p.name)).toEqual(["Ahmad Bello", "Ahmadu Sani"]);
  expect(found[0]).toMatchObject({ guardians: ["Mrs Bello"], linked: false });
  expect(dto(await search(admin.cookie, "ahmad bello")).pupils).toHaveLength(1);
  expect(dto(await search(admin.cookie, a.admissionNo)).pupils[0].id).toBe(a.id);
  expect(dto(await search(admin.cookie, "ahmad bello", g.id)).pupils[0]).toMatchObject({ guardians: [], linked: true });
  expect((await search(admin.cookie, "a")).status).toBe(400);
});
