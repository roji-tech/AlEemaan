import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0149 over real HTTP: a class teacher adds a pupil to their own class while the branch allows it (on unless turned off). The class is the one in the address; admission number,
// class, guardians and draft are refused; a namesake is confirmed without being told the other's number.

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

type World = Awaited<ReturnType<typeof resultsWorld>>;
const asRole = async (role: Role, branchId = home.id) => {
  const user = await createUser();
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const staffMember = async (role: Role = Role.TEACHING_STAFF) => {
  const who = await asRole(role);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: who.user.id, category: "TEACHING", firstName: "Tola", lastName: "Ade" },
  });
  return { ...who, record };
};
const classTeacherOf = async (w: World, role: Role = Role.TEACHING_STAFF) => {
  const t = await staffMember(role);
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: t.record.id } });
  return t;
};
const add = (armId: string, cookie: string, body: Record<string, unknown> = {}) =>
  api(`/api/v1/academics/arms/${armId}/pupils`, {
    method: "POST",
    cookie,
    body: { firstName: "Zeenah", lastName: "Yusuf", gender: "FEMALE", ...body },
  });
const allow = (cookie: string, on: boolean) =>
  api("/api/v1/settings/staff-permissions", { method: "PUT", cookie, body: { branchId: home.id, classTeacherAddPupils: on } });

test("a class teacher adds a pupil to their class: numbered, placed in that arm, audited, and theirs to see", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await classTeacherOf(w);
  const res = await add(w.arm.id, teacher.cookie, { middleName: "B", dateOfBirth: "2014-03-05", residence: "DAY" });
  expect(res.status, res.text).toBe(201);
  expect(res.json.data.admissionNo).toMatch(/^\d{4}\/\d{4}$/);
  const made = await db.studentRecord.findUniqueOrThrow({ where: { id: res.json.data.id }, include: { enrollments: true } });
  expect([made.branchId, made.isDraft, made.residence, made.guardianPhone]).toEqual([home.id, false, "DAY", null]);
  expect(made.enrollments.map((e) => [e.classArmId, e.sessionId, e.status])).toEqual([[w.arm.id, w.session.id, "ACTIVE"]]);
  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "STUDENT_CREATED", targetId: made.id } });
  expect(audit.actorUserId).toBe(teacher.user.id);
  expect(audit.afterValue).toMatchObject({ via: "CLASS_TEACHER", classArmId: w.arm.id });
  const list = await api(`/api/v1/students?branchId=${home.id}`, { cookie: teacher.cookie });
  expect((list.json.data.students as { id: string }[]).map((s) => s.id)).toContain(made.id);
});

test("only the class teacher of that arm, or an administrator, may add; the switch turns class teachers off", async () => {
  const w = await resultsWorld(home.id, "mine");
  const theirs = await resultsWorld(home.id, "their", true);
  const teacher = await classTeacherOf(w);
  const subjectTeacher = await staffMember();
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: subjectTeacher.record.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  const outsider = await asRole(Role.ADMIN, other.id);
  const parent = await asRole(Role.PARENT);
  expect((await add(w.arm.id, "")).status).toBe(401);
  expect((await add(w.arm.id, parent.cookie)).status).toBe(403);
  expect((await add(w.arm.id, subjectTeacher.cookie)).status).toBe(403);
  expect((await add(theirs.arm.id, teacher.cookie)).status).toBe(403); // not their arm
  expect((await add(w.arm.id, outsider.cookie)).status).toBe(404); // another branch's administrator
  expect((await add("nope", teacher.cookie)).status).toBe(404);

  const admin = await asRole(Role.ADMIN);
  expect((await allow(admin.cookie, false)).status).toBe(200);
  expect((await add(w.arm.id, teacher.cookie)).status).toBe(403);
  expect(await db.studentRecord.count({ where: { firstName: "Zeenah" } })).toBe(0);
  expect((await add(w.arm.id, admin.cookie)).status).toBe(201); // the switch is about class teachers
  expect((await allow(admin.cookie, true)).status).toBe(200);
  expect((await add(w.arm.id, teacher.cookie, { firstName: "Bisi" })).status).toBe(201);
});

test("nothing but the personal details is accepted: no admission number, class, guardian, branch or draft", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await classTeacherOf(w);
  for (const extra of [
    { admissionNo: "X/1" },
    { className: "JSS 3" },
    { arm: "B" },
    { branchId: other.id },
    { guardianPhone: "08030000000" },
    { guardianId: "g1" },
    { isDraft: true },
  ]) {
    const res = await add(w.arm.id, teacher.cookie, extra);
    expect(res.status, JSON.stringify(extra)).toBe(400);
  }
  expect((await add(w.arm.id, teacher.cookie, { firstName: "A" })).status).toBe(400);
  expect((await add(w.arm.id, teacher.cookie, { gender: "" })).status).toBe(400);
  expect(await db.studentRecord.count({ where: { lastName: "Yusuf" } })).toBe(0);
});

test("a namesake is asked about without naming the other pupil's number, and confirming adds them", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await classTeacherOf(w);
  await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Zeenah", lastName: "Yusuf", gender: "FEMALE", admissionNo: "SECRET/42" },
  });
  const asked = await add(w.arm.id, teacher.cookie);
  expect([asked.status, asked.json.error?.code]).toEqual([409, "POSSIBLE_DUPLICATE"]);
  expect(asked.text).not.toContain("SECRET/42");
  expect((await add(w.arm.id, teacher.cookie, { allowDuplicate: true })).status).toBe(201);
});

test("with no active session nothing is made", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await classTeacherOf(w);
  await db.academicSession.updateMany({ where: { branchId: home.id }, data: { status: "CLOSED" } });
  const res = await add(w.arm.id, teacher.cookie);
  expect([res.status, res.json.error?.code]).toEqual([409, "NO_ACTIVE_SESSION"]);
  expect(await db.studentRecord.count({ where: { lastName: "Yusuf" } })).toBe(0);
});
