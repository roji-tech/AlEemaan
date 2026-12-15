import "../support/env";
import { test, expect } from "@playwright/test";
import { Gender } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { nextTerm, seedCurrentTerms } from "../support/terms";
import { makeClassTeacher } from "../support/results-world";

// Task 0191 over real HTTP: the "cleared for fees" mark. Administrators of the branch only; per pupil and term; audited; a pupil or term of another branch is a 404 for the whole request; it shows
// on the class roster for an administrator and nowhere for a teacher; the access-slip sheet can be made for the cleared pupils only. It identifies: nobody is withheld unless asked.

let home: { id: string };
let other: { id: string };
let termId: string;
let armId: string;
let groupId: string;
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
  await seedCurrentTerms();
  const term = await db.academicPeriod.findFirstOrThrow({ where: { branchId: home.id, isCurrent: true } });
  termId = term.id;
  const group = await db.classGroup.create({ data: { branchId: home.id, name: "Basic 1", sortOrder: 1 } });
  groupId = group.id;
  armId = (await db.classArm.create({ data: { branchId: home.id, classGroupId: group.id, name: "A" } })).id;
});
const asRole = async (role: Role, branchIds: string[] = [home.id]) => {
  const user = await createUser();
  for (const branchId of branchIds) await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const pupil = async (firstName: string, admissionNo: string, branchId = home.id) => {
  const p = await db.studentRecord.create({ data: { branchId, firstName, lastName: "Bello", gender: Gender.MALE, admissionNo } });
  if (branchId === home.id) {
    const term = await db.academicPeriod.findFirstOrThrow({ where: { id: termId } });
    await db.studentEnrollment.create({
      data: { studentId: p.id, branchId, sessionId: term.sessionId, className: "Basic 1", arm: "A", classArmId: armId, status: "ACTIVE" },
    });
  }
  return p;
};
const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const mark = (cookie: string, ids: string[], cleared = true, extra: Record<string, unknown> = {}) =>
  api("/api/v1/finance/clearance", {
    method: "PUT",
    cookie,
    body: { branchId: home.id, periodId: termId, studentIds: ids, cleared, ...extra },
  });
const list = (cookie: string, query = "") => api(`/api/v1/finance/clearance?branchId=${home.id}&periodId=${termId}${query}`, { cookie });
const marks = () => db.feeClearance.count();

test("signed out 401, a teacher 403, another branch's administrator 403 (404 when it is named in the address), and nothing is written", async () => {
  const a = await pupil("Ahmad", "C1");
  const teacher = await asRole(Role.TEACHING_STAFF);
  const away = await asRole(Role.ADMIN, [other.id]);
  expect((await api(`/api/v1/finance/clearance?branchId=${home.id}&periodId=${termId}`)).status).toBe(401);
  // A branch named in a body is a 403, in the address a 404 (so a reply never confirms a branch exists): the same as everywhere else (ADR 0014, 0015).
  expect((await mark(teacher.cookie, [a.id])).status).toBe(403);
  expect((await list(teacher.cookie)).status).toBe(403);
  expect((await mark(away.cookie, [a.id])).status).toBe(403);
  expect((await list(away.cookie)).status).toBe(404);
  expect(await marks()).toBe(0);
});

test("marking and unmarking: the list shows who is cleared and what the invoice says; a repeat changes nothing; each change is audited", async () => {
  const admin = await asRole(Role.ADMIN);
  const [a, b, c] = [await pupil("Ahmad", "C1"), await pupil("Bashir", "C2"), await pupil("Chidi", "C3")];
  await db.invoice.create({
    data: {
      branchId: home.id,
      studentId: a.id,
      periodId: termId,
      invoiceNo: "INV-T-0001",
      totalAmount: 1000,
      amountPaid: 1000,
      status: "PAID",
    },
  });
  await db.invoice.create({
    data: {
      branchId: home.id,
      studentId: b.id,
      periodId: termId,
      invoiceNo: "INV-T-0002",
      totalAmount: 1000,
      amountPaid: 300,
      status: "PARTIALLY_PAID",
    },
  });

  const first = await mark(admin.cookie, [a.id, b.id], true, { note: "Paid at the bursar's office" });
  expect(first.status, first.text).toBe(200);
  expect(dto(first).changed).toBe(2);
  expect(dto(await mark(admin.cookie, [a.id, b.id])).changed).toBe(0);
  expect(await marks()).toBe(2);

  const res = await list(admin.cookie);
  expect(res.status, res.text).toBe(200);
  const rows = dto(res).rows as { name: string; cleared: boolean; invoice: string; note: string | null }[];
  expect(rows.map((r) => [r.name, r.cleared, r.invoice])).toEqual([
    ["Ahmad Bello", true, "PAID"],
    ["Bashir Bello", true, "PART"],
    ["Chidi Bello", false, "NONE"],
  ]);
  expect(rows[0].note).toBe("Paid at the bursar's office");
  expect([dto(res).total, dto(res).cleared]).toEqual([3, 2]);
  expect(dto(res).term).toContain("1st Term");

  expect(dto(await mark(admin.cookie, [b.id, c.id], false)).changed).toBe(1);
  expect(await db.feeClearance.findMany({ select: { studentId: true } })).toEqual([{ studentId: a.id }]);
  const audits = await db.auditLog.findMany({
    where: { action: { in: ["FEE_CLEARANCE_MARKED", "FEE_CLEARANCE_REMOVED"] } },
    orderBy: { createdAt: "asc" },
  });
  expect(audits.map((x) => x.action)).toEqual(["FEE_CLEARANCE_MARKED", "FEE_CLEARANCE_REMOVED"]);
  expect(audits[0].actorUserId).toBe(admin.user.id);
});

test("the list narrows by class and by name", async () => {
  const admin = await asRole(Role.ADMIN);
  await pupil("Ahmad", "C1");
  await pupil("Bashir", "C2");
  const names = async (query: string) => (dto(await list(admin.cookie, query)).rows as { name: string }[]).map((r) => r.name);
  expect(await names(`&classGroupId=${groupId}`)).toHaveLength(2);
  expect(await names(`&q=bash`)).toEqual(["Bashir Bello"]);
  expect(await names(`&q=c1`)).toEqual(["Ahmad Bello"]);
  const empty = await db.classGroup.create({ data: { branchId: home.id, name: "Basic 9", sortOrder: 9 } });
  expect(await names(`&classGroupId=${empty.id}`)).toEqual([]);
});

test("a pupil or a term of another branch is refused for the whole request, and a bad body is a 400", async () => {
  const admin = await asRole(Role.ADMIN);
  const mine = await pupil("Ahmad", "C1");
  const foreign = await pupil("Zainab", "F1", other.id);
  const away = await db.academicPeriod.findFirstOrThrow({ where: { branchId: other.id } });
  const mixed = await mark(admin.cookie, [mine.id, foreign.id]);
  expect(mixed.status).toBe(404);
  expect(await marks()).toBe(0);
  expect(
    (
      await api("/api/v1/finance/clearance", {
        method: "PUT",
        cookie: admin.cookie,
        body: { branchId: home.id, periodId: away.id, studentIds: [mine.id], cleared: true },
      })
    ).status,
  ).toBe(404);
  expect((await mark(admin.cookie, [])).status).toBe(400);
  expect(
    (
      await mark(
        admin.cookie,
        Array.from({ length: 201 }, (_, i) => `x${i}`),
      )
    ).status,
  ).toBe(400);
  expect((await mark(admin.cookie, [mine.id], true, { surprise: 1 })).status).toBe(400);
  expect(await marks()).toBe(0);
});

test("a mark belongs to its term: the next term starts with nobody cleared", async () => {
  const admin = await asRole(Role.ADMIN);
  const a = await pupil("Ahmad", "C1");
  await mark(admin.cookie, [a.id]);
  const { period } = await nextTerm(home.id);
  const res = await api(`/api/v1/finance/clearance?branchId=${home.id}&periodId=${period.id}`, { cookie: admin.cookie });
  expect(res.status, res.text).toBe(200);
  expect(dto(res).cleared).toBe(0);
  expect(await marks()).toBe(1);
});

test("the class roster says who is cleared for an administrator, and carries no such field for a teacher", async () => {
  const admin = await asRole(Role.ADMIN);
  const teacher = await asRole(Role.TEACHING_STAFF);
  const a = await pupil("Ahmad", "C1");
  await pupil("Bashir", "C2");
  await mark(admin.cookie, [a.id]);
  const roster = await api(`/api/v1/academics/arms/${armId}/roster?periodId=${termId}`, { cookie: admin.cookie });
  expect(roster.status, roster.text).toBe(200);
  expect((dto(roster).students as { name: string; cleared: boolean }[]).map((s) => [s.name, s.cleared])).toEqual([
    ["Ahmad Bello", true],
    ["Bashir Bello", false],
  ]);
  // The class teacher sees the same pupils, but financial standing is not theirs to see: the field is not there at all.
  await makeClassTeacher(teacher.user.id, home.id, armId);
  const theirs = await api(`/api/v1/academics/arms/${armId}/roster?periodId=${termId}`, { cookie: teacher.cookie });
  expect(theirs.status, theirs.text).toBe(200);
  const seen = dto(theirs).students as Record<string, unknown>[];
  expect(seen).toHaveLength(2);
  for (const s of seen) expect("cleared" in s).toBe(false);
});

test("access slips: the count says how many are cleared; 'only cleared' makes codes for those pupils and no others", async () => {
  const admin = await asRole(Role.ADMIN);
  const a = await pupil("Ahmad", "C1");
  const b = await pupil("Bashir", "C2");
  await mark(admin.cookie, [a.id]);
  const url = `/api/v1/students/access-codes?branchId=${home.id}&classGroupId=${groupId}`;
  const count = await api(url, { cookie: admin.cookie });
  expect(count.status, count.text).toBe(200);
  expect([dto(count).count, dto(count).cleared]).toEqual([2, 1]);

  const post = (body: Record<string, unknown>) =>
    api("/api/v1/students/access-codes", {
      method: "POST",
      cookie: admin.cookie,
      body: { branchId: home.id, classGroupId: groupId, which: "pupil", ...body },
    });
  // The number the screen showed must match what is asked for.
  expect((await post({ expect: 2, clearedOnly: true })).status).toBe(409);
  const only = await post({ expect: 1, clearedOnly: true });
  expect(only.status, only.text).toBe(200);
  const slips = dto(only).slips as { studentId: string; cleared?: boolean; pupilCode?: string }[];
  expect(slips.map((s) => s.studentId)).toEqual([a.id]);
  expect(slips[0].cleared).toBe(true);
  expect((await db.studentRecord.findUniqueOrThrow({ where: { id: a.id } })).pupilCodeAt).not.toBeNull();
  expect((await db.studentRecord.findUniqueOrThrow({ where: { id: b.id } })).pupilCodeAt).toBeNull();

  // Without the option everyone gets a slip, as before, each saying whether they are cleared (on screen only).
  const everyone = await post({ expect: 2 });
  expect(everyone.status, everyone.text).toBe(200);
  expect((dto(everyone).slips as { cleared: boolean }[]).map((s) => s.cleared).sort()).toEqual([false, true]);
});
