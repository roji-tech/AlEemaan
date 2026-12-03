import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0142 over real HTTP: who may correct a pupil's details, which fields, the branch switch (on unless turned off), a namesake, and what the audit keeps.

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

const asRole = async (role: Role, branchId = home.id) => {
  const user = await createUser();
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const staffMember = async (firstName = "Tola") => {
  const who = await asRole(Role.TEACHING_STAFF);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: who.user.id, category: "TEACHING", firstName, lastName: "Ade" },
  });
  return { ...who, record };
};
type World = Awaited<ReturnType<typeof resultsWorld>>;
const classTeacherOf = async (w: World) => {
  const t = await staffMember();
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: t.record.id } });
  return t;
};
const edit = (cookie: string | undefined, studentId: string, body: Record<string, unknown>) =>
  api(`/api/v1/students/${studentId}/details`, { method: "PATCH", cookie, body });
const pupil = (id: string) => db.studentRecord.findUniqueOrThrow({ where: { id } });

test("a class teacher corrects their own pupil's details; the audit says who and which fields, never the values", async () => {
  const w = await resultsWorld(home.id, "mine");
  const t = await classTeacherOf(w);
  const res = await edit(t.cookie, w.student.id, {
    firstName: "Maryam",
    middleName: "Aishah",
    gender: "FEMALE",
    dateOfBirth: "2015-03-09",
    residence: "DAY",
    arabicText: "مريم",
  });
  expect(res.status, res.text).toBe(200);
  const now = await pupil(w.student.id);
  expect(now).toMatchObject({ firstName: "Maryam", middleName: "Aishah", gender: "FEMALE", residence: "DAY", arabicText: "مريم" });
  expect(now.dateOfBirth?.toISOString().slice(0, 10)).toBe("2015-03-09");
  expect(now.admissionNo).toBe(w.student.admissionNo);

  const audit = await db.auditLog.findFirstOrThrow({ where: { action: "STUDENT_UPDATED", targetId: w.student.id } });
  expect(audit.actorUserId).toBe(t.user.id);
  expect(audit.afterValue).toMatchObject({ via: "CLASS_TEACHER" });
  expect((audit.afterValue as { changed: string[] }).changed).toEqual(expect.arrayContaining(["firstName", "middleName", "dateOfBirth"]));
  expect(JSON.stringify(audit.afterValue)).not.toContain("Maryam");

  // An emptied optional field is cleared.
  expect((await edit(t.cookie, w.student.id, { middleName: null, dateOfBirth: null })).status).toBe(200);
  expect(await pupil(w.student.id)).toMatchObject({ middleName: null, dateOfBirth: null });
});

test("no other field is accepted, whoever asks", async () => {
  const w = await resultsWorld(home.id, "mine");
  const t = await classTeacherOf(w);
  const admin = await asRole(Role.ADMIN);
  const before = await pupil(w.student.id);
  for (const cookie of [t.cookie, admin.cookie])
    for (const extra of [
      { admissionNo: "NEW/1" },
      { guardianPhone: "08030000000" },
      { guardianEmail: "someone@example.com" },
      { className: "JSS 3" },
      { isDraft: true },
      { branchId: other.id },
      { archivedAt: null },
      { standing: "EXPELLED" },
    ]) {
      const res = await edit(cookie, w.student.id, { firstName: "Changed", ...extra });
      expect(res.status, `${Object.keys(extra)[0]}: ${res.text}`).toBe(400);
    }
  expect(await pupil(w.student.id)).toEqual(before);
});

test("only the class teacher of the arm the pupil is in now, or an administrator of the branch", async () => {
  const mine = await resultsWorld(home.id, "mine");
  const theirs = await resultsWorld(home.id, "their", true);
  const t = await classTeacherOf(mine);
  const subject = await staffMember("Sade");
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: subject.record.id, subjectId: mine.subject.id, classArmId: mine.arm.id },
  });
  const stranger = await staffMember("Nobody");
  const elsewhere = await asRole(Role.ADMIN, other.id);
  const admin = await asRole(Role.ADMIN);
  const body = { firstName: "Changed" };

  // may read, may not change
  expect((await edit(subject.cookie, mine.student.id, body)).status).toBe(403);
  // may not read at all: the same "not found" as an unknown pupil
  expect((await edit(stranger.cookie, mine.student.id, body)).status).toBe(404);
  expect((await edit(t.cookie, theirs.student.id, body)).status).toBe(404);
  expect((await edit(elsewhere.cookie, mine.student.id, body)).status).toBe(404);
  expect((await edit(t.cookie, "nobody", body)).status).toBe(404);
  expect((await edit(undefined, mine.student.id, body)).status).toBe(401);
  expect((await pupil(mine.student.id)).firstName).toBe(mine.student.firstName);

  expect((await edit(admin.cookie, theirs.student.id, body)).status).toBe(200);
  // a draft is the office's
  await db.studentRecord.update({ where: { id: mine.student.id }, data: { isDraft: true } });
  expect((await edit(t.cookie, mine.student.id, body)).status).toBe(403);
});

test("the switch is on unless it is turned off, and turning it off stops class teachers only", async () => {
  const w = await resultsWorld(home.id, "mine");
  const t = await classTeacherOf(w);
  const admin = await asRole(Role.ADMIN);
  const path = `/api/v1/settings/staff-permissions`;
  const read = await api(`${path}?branchId=${home.id}`, { cookie: admin.cookie });
  expect(read.json.data.permissions.classTeacherEditPupils).toBe(true);
  expect((await api(path, { method: "PUT", cookie: t.cookie, body: { branchId: home.id, classTeacherEditPupils: false } })).status).toBe(
    403,
  );
  expect(
    (await api(path, { method: "PUT", cookie: admin.cookie, body: { branchId: home.id, classTeacherEditPupils: false } })).status,
  ).toBe(200);
  expect((await edit(t.cookie, w.student.id, { firstName: "Changed" })).status).toBe(403);
  expect((await edit(admin.cookie, w.student.id, { firstName: "Changed" })).status).toBe(200);
});

test("a namesake is asked about without telling the class teacher the other pupil's number, and can be confirmed", async () => {
  const w = await resultsWorld(home.id, "mine");
  const t = await classTeacherOf(w);
  await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Same", lastName: "Name", gender: "MALE", admissionNo: "HIDDEN/9999" },
  });
  const first = await edit(t.cookie, w.student.id, { firstName: "Same", lastName: "Name" });
  expect(first.status, first.text).toBe(409);
  expect(first.json.error.code).toBe("POSSIBLE_DUPLICATE");
  expect(first.text).not.toContain("HIDDEN/9999");
  expect((await edit(t.cookie, w.student.id, { firstName: "Same", lastName: "Name", allowDuplicate: true })).status).toBe(200);
});

test("the list marks the pupils a class teacher may correct: their own only, none when switched off, none for an administrator", async () => {
  const mine = await resultsWorld(home.id, "mine");
  const theirs = await resultsWorld(home.id, "theirs", true);
  const t = await classTeacherOf(mine);
  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: home.id, key: "staff.viewAllPupils", value: true, status: "APPROVED" },
  });
  const marked = async (cookie: string) => {
    const res = await api(`/api/v1/students?branchId=${home.id}`, { cookie });
    expect(res.status, res.text).toBe(200);
    const rows = (res.json as { data: { students: { id: string; canEditDetails?: boolean }[] } }).data.students;
    return { all: rows.length, own: rows.filter((r) => r.canEditDetails).map((r) => r.id) };
  };
  const seen = await marked(t.cookie);
  expect(seen.all).toBeGreaterThan(1);
  expect(seen.own).toEqual([mine.student.id]);
  expect(seen.own).not.toContain(theirs.student.id);

  const admin = await asRole(Role.ADMIN);
  expect((await marked(admin.cookie)).own).toEqual([]);

  await db.settingValue.create({
    data: { scope: "BRANCH", branchId: home.id, key: "classTeacher.editPupils", value: false, status: "APPROVED" },
  });
  expect((await marked(t.cookie)).own).toEqual([]);
});
