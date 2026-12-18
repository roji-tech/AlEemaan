import "../support/env";
import { test, expect } from "@playwright/test";
import { Gender } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { seedCurrentTerms } from "../support/terms";

// Task 0195 over real HTTP: guardians added from a file BEFORE they have a pupil, and the warning about those not yet connected. A row with no admission number makes the guardian only,
// registered to the chosen branch, so that branch's administrators (and a superadmin) can see and connect them; nobody else can. Once a pupil is connected the pupils' branches decide again.

let home: { id: string };
let other: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  await seedCurrentTerms(); // an access code is made for the current term
  other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
});
const asRole = async (role: Role, branchIds: string[] = [home.id]) => {
  const user = await createUser();
  for (const branchId of branchIds) await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const superAdmin = async () => {
  const user = await createUser({ role: Role.ADMIN });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const pupil = (branchId: string, firstName: string, admissionNo: string) =>
  db.studentRecord.create({ data: { branchId, firstName, lastName: "Bello", gender: Gender.MALE, admissionNo } });
const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Cells = { name?: string; phone?: string; email?: string; admissionNo?: string; relationship?: string; main?: string };
const rows = (list: Cells[]) =>
  list.map((values, i) => ({
    line: i + 2,
    values: { name: "", phone: "", email: "", admissionNo: "", relationship: "", main: "", ...values },
  }));
const send = (cookie: string, branchId: string, list: Cells[], dryRun = false) =>
  api("/api/v1/guardians/import", { method: "POST", cookie, body: { branchId, dryRun, rows: rows(list) } });
const list = (cookie: string, query = "") => api(`/api/v1/guardians?limit=50${query}`, { cookie });
const names = (res: { json: { data: unknown } }) => (dto(res).guardians as { name: string }[]).map((g) => g.name).sort();
const connect = (cookie: string, guardianId: string, studentId: string) =>
  api(`/api/v1/guardians/${guardianId}/children`, { method: "POST", cookie, body: { children: [{ studentId, relationship: "MOTHER" }] } });
const MRS = { name: "Mrs Bello", phone: "08031112222" };
const MR = { name: "Mr Sani", email: "sani@example.com" };

test("a file with no admission numbers makes the guardians, registered to the chosen branch, audited, and writes no links", async () => {
  const admin = await asRole(Role.ADMIN);
  const res = await send(admin.cookie, home.id, [MRS, MR]);
  expect(res.status, res.text).toBe(201);
  expect(dto(res).saved).toBe(2);
  const made = await db.guardian.findMany({ orderBy: { name: "asc" } });
  expect(made.map((g) => [g.name, g.registeredBranchId])).toEqual([
    ["Mr Sani", home.id],
    ["Mrs Bello", home.id],
  ]);
  expect(await db.studentGuardian.count()).toBe(0);
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_BULK_IMPORTED", actorUserId: admin.user.id } })).toBe(1);
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_CREATED", actorUserId: admin.user.id } })).toBe(2);
});

test("the same file again reuses the guardians; a later file with an admission number connects the pupil to the one already made", async () => {
  const admin = await asRole(Role.ADMIN);
  const kid = await pupil(home.id, "Ahmad", "U1");
  expect((await send(admin.cookie, home.id, [MRS])).status).toBe(201);
  expect((await send(admin.cookie, home.id, [MRS])).status).toBe(201);
  expect(await db.guardian.count()).toBe(1); // not made twice
  expect((await send(admin.cookie, home.id, [{ ...MRS, admissionNo: "U1", relationship: "Mother" }])).status).toBe(201);
  expect(await db.guardian.count()).toBe(1);
  const links = await db.studentGuardian.findMany();
  expect(links.map((l) => [l.studentId, l.relationship, l.isMain])).toEqual([[kid.id, "MOTHER", true]]);
});

test("one file may mix rows with and without a pupil; the same guardian twice with no pupil is a repeat and nothing is saved", async () => {
  const admin = await asRole(Role.ADMIN);
  await pupil(home.id, "Ahmad", "U1");
  const mixed = await send(admin.cookie, home.id, [{ ...MRS, admissionNo: "U1" }, MR]);
  expect(mixed.status, mixed.text).toBe(201);
  expect(await db.guardian.count()).toBe(2);
  expect(await db.studentGuardian.count()).toBe(1);

  const twice = await send(admin.cookie, home.id, [
    { name: "Mrs Okoro", phone: "08035556666" },
    { name: "mrs  okoro", phone: "+234 803 555 6666" },
  ]);
  expect(twice.status).toBe(422);
  expect(dto(twice).verdicts[1].problems[0].message).toContain("already on row 2");
  expect(await db.guardian.count()).toBe(2); // Mrs Okoro was not made
});

test("a relationship or a main contact on a row with no pupil is a problem on that row, and nothing is saved", async () => {
  const admin = await asRole(Role.ADMIN);
  const res = await send(admin.cookie, home.id, [
    { ...MRS, relationship: "Mother" },
    { ...MR, main: "yes" },
    { name: "Mrs Okoro", phone: "08035556666", main: "no" }, // "no" says nothing a pupil must hold: fine
  ]);
  expect(res.status).toBe(422);
  const verdicts = dto(res).verdicts as { status: string; problems: { column: string; message: string }[] }[];
  expect(verdicts.map((v) => v.status)).toEqual(["error", "error", "ready"]);
  expect(verdicts[0].problems[0].column).toBe("relationship");
  expect(verdicts[1].problems[0].column).toBe("main");
  expect(await db.guardian.count()).toBe(0);
});

test("a row with neither phone nor e-mail is still refused, pupil or not", async () => {
  const admin = await asRole(Role.ADMIN);
  const res = await send(admin.cookie, home.id, [{ name: "Mrs Nobody" }]);
  expect(res.status).toBe(422);
  expect(await db.guardian.count()).toBe(0);
});

test("the registering branch's administrator and a superadmin see them and the count; another branch's administrator sees nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  const away = await asRole(Role.ADMIN, [other.id]);
  const root = await superAdmin();
  await send(admin.cookie, home.id, [MRS, MR]);

  const mine = await list(admin.cookie, "&status=unconnected");
  expect(names(mine)).toEqual(["Mr Sani", "Mrs Bello"]);
  expect(dto(mine).unconnected).toBe(2);
  expect(mine.json).toMatchObject({ meta: { total: 2 } });
  const card = (dto(mine).guardians as { name: string; unconnected: boolean; children: number; registeredBranch: string | null }[])[1];
  expect([card.name, card.unconnected, card.children]).toEqual(["Mrs Bello", true, 0]);
  expect(card.registeredBranch).toBeTruthy();

  expect(dto(await list(root.cookie)).unconnected).toBe(2);
  expect(names(await list(root.cookie, "&status=unconnected"))).toEqual(["Mr Sani", "Mrs Bello"]);

  const elsewhere = await list(away.cookie);
  expect(names(elsewhere)).toEqual([]);
  expect(dto(elsewhere).unconnected).toBe(0);
  const id = (await db.guardian.findFirstOrThrow({ where: { name: "Mrs Bello" } })).id;
  expect((await api(`/api/v1/guardians/${id}`, { cookie: away.cookie })).status).toBe(404);
  expect((await api(`/api/v1/guardians/${id}`, { method: "PATCH", cookie: away.cookie, body: { name: "Hijacked" } })).status).toBe(404);
  expect((await api(`/api/v1/guardians/${id}/access-code`, { method: "POST", cookie: away.cookie })).status).toBe(404);
  expect((await connect(away.cookie, id, (await pupil(other.id, "Chidi", "U9")).id)).status).toBe(404);
});

test("a search and a filter never widen the reach: another branch's administrator searching the name finds nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  const away = await asRole(Role.ADMIN, [other.id]);
  await send(admin.cookie, home.id, [MRS]);
  expect(names(await list(admin.cookie, "&q=Bello"))).toEqual(["Mrs Bello"]);
  expect(names(await list(away.cookie, "&q=Bello"))).toEqual([]);
  expect(names(await list(away.cookie, "&q=0803111"))).toEqual([]);
  expect(names(await list(away.cookie, "&status=unconnected&q=Bello"))).toEqual([]);
  expect(names(await list(away.cookie, "&status=nocode"))).toEqual([]);
});

test("the unconnected filter lists only guardians with no pupil, and the 'no code' filter leaves them out", async () => {
  const admin = await asRole(Role.ADMIN);
  const kid = await pupil(home.id, "Ahmad", "U1");
  await send(admin.cookie, home.id, [{ ...MRS, admissionNo: "U1" }, MR]);
  expect(names(await list(admin.cookie))).toEqual(["Mr Sani", "Mrs Bello"]);
  expect(names(await list(admin.cookie, "&status=unconnected"))).toEqual(["Mr Sani"]);
  expect(names(await list(admin.cookie, "&status=nocode"))).toEqual(["Mrs Bello"]); // a guardian with no pupil cannot have a code
  expect(dto(await list(admin.cookie, "&q=Bello")).unconnected).toBe(1); // the count ignores the search
  expect(kid.id).toBeTruthy();
});

test("connecting a pupil makes the count fall; the guardian is then in reach by the pupil's branch, not the registered one", async () => {
  const admin = await asRole(Role.ADMIN);
  const both = await asRole(Role.ADMIN, [home.id, other.id]);
  const there = await pupil(other.id, "Chidi", "U2");
  await send(admin.cookie, home.id, [MRS]);
  const id = (await db.guardian.findFirstOrThrow({ where: { name: "Mrs Bello" } })).id;
  expect(dto(await list(admin.cookie)).unconnected).toBe(1);

  // An administrator of both branches connects a pupil of the OTHER branch: the guardian now belongs where that pupil is.
  expect((await connect(both.cookie, id, there.id)).status).toBe(201);
  expect(dto(await list(both.cookie)).unconnected).toBe(0);
  expect(names(await list(both.cookie, "&status=unconnected"))).toEqual([]);
  // The registered branch counts only while there is no pupil: with a pupil in `other` only, home's administrator no longer sees her, and the other branch's administrator does.
  expect(names(await list(admin.cookie))).toEqual([]);
  expect(dto(await list(admin.cookie)).unconnected).toBe(0);
  const away = await asRole(Role.ADMIN, [other.id]);
  expect(names(await list(away.cookie))).toEqual(["Mrs Bello"]);
});

test("an unconnected guardian's details can be corrected by the branch administrator; a code is refused until a pupil is connected", async () => {
  const admin = await asRole(Role.ADMIN);
  const kid = await pupil(home.id, "Ahmad", "U1");
  await send(admin.cookie, home.id, [MRS]);
  const id = (await db.guardian.findFirstOrThrow({ where: { name: "Mrs Bello" } })).id;

  const detail = await api(`/api/v1/guardians/${id}`, { cookie: admin.cookie });
  expect(detail.status).toBe(200);
  expect(dto(detail).guardian.unconnected).toBe(true);
  expect(dto(detail).can).toEqual({ edit: true, code: false });
  expect((await api(`/api/v1/guardians/${id}`, { method: "PATCH", cookie: admin.cookie, body: { name: "Mrs Bello-Sani" } })).status).toBe(
    200,
  );

  const refused = await api(`/api/v1/guardians/${id}/access-code`, { method: "POST", cookie: admin.cookie });
  expect(refused.status).toBe(409);
  expect(await db.guardian.count({ where: { id, codeHash: { not: null } } })).toBe(0);

  expect((await connect(admin.cookie, id, kid.id)).status).toBe(201);
  expect(dto(await api(`/api/v1/guardians/${id}`, { cookie: admin.cookie })).can).toEqual({ edit: true, code: true });
  expect((await api(`/api/v1/guardians/${id}/access-code`, { method: "POST", cookie: admin.cookie })).status).toBe(200);
});

test("unlinking a guardian's last pupil keeps them where that branch's administrator can still find them", async () => {
  const admin = await asRole(Role.ADMIN);
  const kid = await pupil(home.id, "Ahmad", "U1");
  await send(admin.cookie, home.id, [{ ...MRS, admissionNo: "U1" }]); // made for a pupil: no registered branch
  const id = (await db.guardian.findFirstOrThrow({ where: { name: "Mrs Bello" } })).id;
  expect((await db.guardian.findUniqueOrThrow({ where: { id } })).registeredBranchId).toBeNull();
  expect(dto(await list(admin.cookie)).unconnected).toBe(0);

  expect((await api(`/api/v1/guardians/${id}/children/${kid.id}`, { method: "DELETE", cookie: admin.cookie })).status).toBe(200);
  expect((await db.guardian.findUniqueOrThrow({ where: { id } })).registeredBranchId).toBe(home.id);
  expect(names(await list(admin.cookie, "&status=unconnected"))).toEqual(["Mrs Bello"]);
  expect(dto(await list(admin.cookie)).unconnected).toBe(1);
});

test("a superadmin counts every guardian with no pupil, including older ones that were never registered to a branch", async () => {
  const root = await superAdmin();
  await db.guardian.create({ data: { name: "Old Guardian", phone: "08039990000", phoneKey: "8039990000" } });
  const admin = await asRole(Role.ADMIN);
  await send(admin.cookie, home.id, [MRS]);
  expect(dto(await list(root.cookie)).unconnected).toBe(2);
  expect(names(await list(root.cookie, "&status=unconnected"))).toEqual(["Mrs Bello", "Old Guardian"]);
  expect(dto(await list(admin.cookie)).unconnected).toBe(1); // a branch administrator never sees the one with no branch
});
