import "../support/env";
import { test, expect } from "@playwright/test";
import { Gender } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Task 0190 over real HTTP: guardians and their children loaded from a file. A dry run writes nothing; a save is all or nothing; a guardian on several rows is one record; one already here is
// reused; a pupil is found by admission number in the chosen branch only.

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
const pupil = (branchId: string, firstName: string, admissionNo: string, extra: Record<string, unknown> = {}) =>
  db.studentRecord.create({ data: { branchId, firstName, lastName: "Bello", gender: Gender.MALE, admissionNo, ...extra } });
const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Cells = { name?: string; phone?: string; email?: string; admissionNo?: string; relationship?: string; main?: string };
const rows = (list: Cells[]) =>
  list.map((values, i) => ({
    line: i + 2,
    values: { name: "", phone: "", email: "", admissionNo: "", relationship: "", main: "", ...values },
  }));
const send = (cookie: string, branchId: string, list: Cells[], dryRun = false) =>
  api("/api/v1/guardians/import", { method: "POST", cookie, body: { branchId, dryRun, rows: rows(list) } });
const counts = async () => [await db.guardian.count(), await db.studentGuardian.count()];
const MRS = { name: "Mrs Bello", phone: "08031112222" };

test("signed out 401, a teacher 403, another branch's administrator 403, and nothing is written", async () => {
  await pupil(home.id, "Ahmad", "G1");
  const teacher = await asRole(Role.TEACHING_STAFF);
  const away = await asRole(Role.ADMIN, [other.id]);
  const list = [{ ...MRS, admissionNo: "G1" }];
  expect(
    (await api("/api/v1/guardians/import", { method: "POST", body: { branchId: home.id, dryRun: false, rows: rows(list) } })).status,
  ).toBe(401);
  expect((await send(teacher.cookie, home.id, list)).status).toBe(403);
  expect((await send(away.cookie, home.id, list)).status).toBe(403);
  expect(await counts()).toEqual([0, 0]);
});

test("a dry run checks and writes nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  await pupil(home.id, "Ahmad", "G1");
  const res = await send(
    admin.cookie,
    home.id,
    [
      { ...MRS, admissionNo: "G1" },
      { ...MRS, admissionNo: "NOPE" },
    ],
    true,
  );
  expect(res.status, res.text).toBe(200);
  expect(dto(res).verdicts.map((v: { status: string }) => v.status)).toEqual(["ready", "error"]);
  expect(dto(res).verdicts[1].problems[0].message).toContain("no pupil with admission number NOPE");
  expect(await counts()).toEqual([0, 0]);
});

test("one guardian on two rows is one record with two children; relationships and the main contact are kept", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b] = [await pupil(home.id, "Ahmad", "G1"), await pupil(home.id, "Bashir", "g2")]; // an admission number matches whatever its capitals
  const res = await send(admin.cookie, home.id, [
    { ...MRS, admissionNo: "G1", relationship: "Mother", main: "yes" },
    { name: "mrs  bello", phone: "+234 803 111 2222", admissionNo: "G2", relationship: "Uncle" },
  ]);
  expect(res.status, res.text).toBe(201);
  expect(dto(res).saved).toBe(2);
  expect(await counts()).toEqual([1, 2]);
  const links = await db.studentGuardian.findMany({ orderBy: { createdAt: "asc" } });
  expect(links.map((l) => [l.studentId, l.relationship, l.relationshipNote, l.isMain])).toEqual([
    [a.id, "MOTHER", null, true],
    [b.id, "OTHER", "Uncle", true], // the first guardian of a pupil is the main contact
  ]);
  expect((await db.studentRecord.findUniqueOrThrow({ where: { id: a.id } })).guardianName).toBe("Mrs Bello"); // the pupil's own columns follow
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_BULK_IMPORTED", actorUserId: admin.user.id } })).toBe(1);
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_LINKED", actorUserId: admin.user.id } })).toBe(2);
});

test("a guardian already here is reused, not made twice, and a pupil already linked is left as it is; run twice changes nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b] = [await pupil(home.id, "Ahmad", "G1"), await pupil(home.id, "Bashir", "G2")];
  const existing = await db.guardian.create({ data: { name: "Mrs Bello", phone: "08031112222", phoneKey: "8031112222" } });
  await db.studentGuardian.create({
    data: { studentId: a.id, branchId: home.id, guardianId: existing.id, isMain: true, relationship: "MOTHER" },
  });
  const list = [
    { ...MRS, admissionNo: "G1" },
    { ...MRS, admissionNo: "G2" },
  ];
  expect((await send(admin.cookie, home.id, list)).status).toBe(201);
  expect(await counts()).toEqual([1, 2]);
  const kept = await db.studentGuardian.findUniqueOrThrow({
    where: { studentId_guardianId: { studentId: a.id, guardianId: existing.id } },
  });
  expect(kept.relationship).toBe("MOTHER"); // nothing new was said about this pupil
  expect(b.id).toBeTruthy();
  const audits = await db.auditLog.count({ where: { action: { in: ["GUARDIAN_LINKED", "GUARDIAN_LINK_CHANGED"] } } });
  expect((await send(admin.cookie, home.id, list)).status).toBe(201);
  expect(await counts()).toEqual([1, 2]);
  expect(await db.auditLog.count({ where: { action: { in: ["GUARDIAN_LINKED", "GUARDIAN_LINK_CHANGED"] } } })).toBe(audits);
});

test("a wrong row saves nothing: an unknown admission number, an archived pupil, and a pupil of another branch", async () => {
  const admin = await asRole(Role.ADMIN);
  await pupil(home.id, "Ahmad", "G1");
  await pupil(home.id, "Old", "G3", { archivedAt: new Date() });
  await pupil(other.id, "Chidi", "G4");
  const res = await send(admin.cookie, home.id, [
    { ...MRS, admissionNo: "G1" },
    { ...MRS, admissionNo: "G3" },
    { ...MRS, admissionNo: "G4" },
    { ...MRS, admissionNo: "ZZZ" },
  ]);
  expect(res.status).toBe(422);
  expect(dto(res).verdicts.map((v: { status: string }) => v.status)).toEqual(["ready", "error", "error", "error"]);
  expect(dto(res).verdicts[1].problems[0].message).toContain("Restore");
  expect(dto(res).verdicts[2].problems[0].message).toContain("import again with that branch chosen");
  expect(await counts()).toEqual([0, 0]);
});

test("an administrator of two branches fills each branch in turn and the same phone and name is one guardian across both", async () => {
  const both = await asRole(Role.ADMIN, [home.id, other.id]);
  const [a, b] = [await pupil(home.id, "Ahmad", "G1"), await pupil(other.id, "Bashir", "G2")];
  expect((await send(both.cookie, home.id, [{ ...MRS, admissionNo: "G1" }])).status).toBe(201);
  expect((await send(both.cookie, other.id, [{ ...MRS, admissionNo: "G2" }])).status).toBe(201);
  expect(await counts()).toEqual([1, 2]);
  expect((await db.studentGuardian.findFirstOrThrow({ where: { studentId: b.id } })).branchId).toBe(other.id);
  expect(a.id).toBeTruthy();
});

test("the rules of the single form hold: a name and a phone or an e-mail are needed", async () => {
  const admin = await asRole(Role.ADMIN);
  await pupil(home.id, "Ahmad", "G1");
  const res = await send(admin.cookie, home.id, [{ name: "Mrs Bello", admissionNo: "G1" }], true);
  expect(dto(res).verdicts[0].problems.map((p: { column: string }) => p.column)).toContain("phone");
});
