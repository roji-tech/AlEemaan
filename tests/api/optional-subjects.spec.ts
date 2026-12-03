import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0148 over real HTTP: marking a subject optional, who may choose pupils (and the switch), the mark sheet listing and refusing, the removal an unpublished mark holds, and the
// "Not offered" lines recorded at publish that later choices do not change.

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
const staffMember = async (firstName: string) => {
  const who = await asRole(Role.TEACHING_STAFF);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: who.user.id, category: "TEACHING", firstName, lastName: "Ade" },
  });
  return { ...who, record };
};
/// The world's arm with a second pupil, a French offering, a class teacher and a French teacher.
async function setUp() {
  const w = await resultsWorld(home.id);
  const second = await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Bola", lastName: "Zubair", gender: "MALE", admissionNo: "OPT/2" },
  });
  await db.studentEnrollment.create({
    data: { branchId: home.id, studentId: second.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  const french = await db.subject.create({ data: { branchId: home.id, name: "French" } });
  await db.subjectOffering.create({ data: { branchId: home.id, classGroupId: w.group.id, subjectId: french.id } });
  const teacher = await staffMember("Tola");
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: teacher.record.id } });
  const frenchTeacher = await staffMember("Femi");
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: frenchTeacher.record.id, subjectId: french.id, classArmId: w.arm.id },
  });
  const admin = await asRole(Role.ADMIN);
  return { w, second, french, teacher, frenchTeacher, admin };
}
const classSubject = (w: World, cookie: string, subjectId: string, optional: boolean, startWith?: string) =>
  api(`/api/v1/academics/class-groups/${w.group.id}/optional-subjects`, {
    method: "PUT",
    cookie,
    body: { subjectId, optional, ...(startWith ? { startWith } : {}) },
  });
const choices = (w: World, cookie: string) => api(`/api/v1/academics/arms/${w.arm.id}/optional-subjects`, { cookie });
const choose = (w: World, cookie: string, add: object[], remove: object[] = []) =>
  api(`/api/v1/academics/arms/${w.arm.id}/optional-subjects`, { method: "PUT", cookie, body: { add, remove } });
const sheetUrl = (w: World, subjectId: string) =>
  `/api/v1/academics/result-sheets?periodId=${w.period.id}&classArmId=${w.arm.id}&subjectId=${subjectId}`;
const sheet = async (w: World, cookie: string, subjectId: string) => {
  const res = await api(sheetUrl(w, subjectId), { cookie });
  expect(res.status, res.text).toBe(200);
  return res.json.data.sheet as { optional: { notTaking: number } | null; students: { id: string; result: { id: string } | null }[] };
};
const mark = (w: World, cookie: string, subjectId: string, studentId: string) =>
  api("/api/v1/academics/result-sheets", {
    method: "PUT",
    cookie,
    body: {
      periodId: w.period.id,
      classArmId: w.arm.id,
      subjectId,
      entries: [{ studentId, parts: { "Test 1": 15, "Test 2": 10 }, exam: 40 }],
    },
  });
const go = (cookie: string, action: string, resultIds: string[], reason?: string) =>
  api("/api/v1/academics/results/transition", { method: "POST", cookie, body: { action, resultIds, ...(reason ? { reason } : {}) } });
const card = async (w: World, cookie: string, studentId: string) => {
  const res = await api(`/api/v1/students/${studentId}/report-card?periodId=${w.period.id}`, { cookie });
  expect(res.status, res.text).toBe(200);
  return res.json.data.card as { notOffered: { subjectId: string }[]; subjects: { subjectId: string }[] };
};

test("choosing: administrators and the class teacher (while the switch is on) choose; the sheet lists takers only and refuses others", async () => {
  const { w, second, french, teacher, frenchTeacher, admin } = await setUp();
  const outsider = await asRole(Role.ADMIN, other.id);

  // every pupil takes a required subject
  expect((await sheet(w, frenchTeacher.cookie, french.id)).optional).toBeNull();
  expect((await classSubject(w, teacher.cookie, french.id, true)).status).toBe(403);
  expect((await classSubject(w, outsider.cookie, french.id, true)).status).toBe(404);
  const made = await classSubject(w, admin.cookie, french.id, true, "marked");
  expect([made.status, made.json.data.added]).toEqual([200, 0]);
  expect((await sheet(w, frenchTeacher.cookie, french.id)).students).toEqual([]);

  expect((await choose(w, frenchTeacher.cookie, [{ studentId: w.student.id, subjectId: french.id }])).status).toBe(403);
  expect((await choices(w, frenchTeacher.cookie)).status).toBe(403);
  expect((await choose(w, outsider.cookie, [{ studentId: w.student.id, subjectId: french.id }])).status).toBe(404);
  expect((await choose(w, teacher.cookie, [{ studentId: w.student.id, subjectId: w.subject.id }])).status).toBe(409); // required
  expect((await choose(w, teacher.cookie, [{ studentId: w.student.id, subjectId: french.id }])).json.data.added).toBe(1);
  const seen = await sheet(w, frenchTeacher.cookie, french.id);
  expect([seen.optional, seen.students.map((s) => s.id)]).toEqual([{ notTaking: 1, armSize: 2 }, [w.student.id]]);
  expect((await mark(w, frenchTeacher.cookie, french.id, second.id)).status).toBe(409);
  expect((await mark(w, frenchTeacher.cookie, french.id, w.student.id)).status).toBe(200);

  // an unpublished mark holds the choice
  const refused = await choose(w, teacher.cookie, [], [{ studentId: w.student.id, subjectId: french.id }]);
  expect(refused.status).toBe(409);
  expect(refused.json.error.message).toContain("French mark that is not published yet");

  expect(
    (
      await api("/api/v1/settings/staff-permissions", {
        method: "PUT",
        cookie: admin.cookie,
        body: { branchId: home.id, classTeacherChooseSubjects: false },
      })
    ).status,
  ).toBe(200);
  expect((await choices(w, teacher.cookie)).json.data.mayChoose).toBe(false);
  expect((await choose(w, teacher.cookie, [{ studentId: second.id, subjectId: french.id }])).status).toBe(403);
  expect((await choose(w, admin.cookie, [{ studentId: second.id, subjectId: french.id }])).json.data.added).toBe(1);

  // turning it required keeps the choices; optional again with "everyone" only adds
  await classSubject(w, admin.cookie, french.id, false);
  expect((await sheet(w, admin.cookie, french.id)).optional).toBeNull();
  expect((await classSubject(w, admin.cookie, french.id, true, "everyone")).json.data.added).toBe(0);
});

test("Not offered is recorded at publish, printed only while the branch asks, kept when choices change, and rewritten after an unlock", async () => {
  const { w, second, french, frenchTeacher, admin } = await setUp();
  await classSubject(w, admin.cookie, french.id, true, "marked");
  await choose(w, admin.cookie, [{ studentId: w.student.id, subjectId: french.id }]);
  expect((await mark(w, frenchTeacher.cookie, french.id, w.student.id)).status).toBe(200);
  const ids = (await db.result.findMany({ where: { subjectId: french.id } })).map((r) => r.id);
  expect((await go(frenchTeacher.cookie, "submit", ids)).status).toBe(200);
  const approver = await asRole(Role.ADMIN);
  expect((await go(approver.cookie, "approve", ids)).status).toBe(200);
  expect((await go(approver.cookie, "publish", ids)).status).toBe(200);
  expect((await db.reportNotOffered.findMany()).map((r) => [r.studentId, r.subjectId])).toEqual([[second.id, french.id]]);

  expect((await card(w, admin.cookie, second.id)).notOffered).toEqual([]); // the setting is off unless turned on
  const set = (cookie: string, showNotOffered: boolean) =>
    api("/api/v1/settings/report-card-options", { method: "PUT", cookie, body: { branchId: home.id, showNotOffered } });
  expect((await set(frenchTeacher.cookie, true)).status).toBe(403);
  expect((await set(admin.cookie, true)).status).toBe(200);
  expect((await card(w, admin.cookie, second.id)).notOffered.map((n) => n.subjectId)).toEqual([french.id]);
  const taker = await card(w, admin.cookie, w.student.id);
  expect([taker.notOffered, taker.subjects.map((s) => s.subjectId)]).toEqual([[], [french.id]]);

  // choosing them afterwards does not change the published card
  expect((await choose(w, admin.cookie, [{ studentId: second.id, subjectId: french.id }])).status).toBe(200);
  expect((await card(w, admin.cookie, second.id)).notOffered.map((n) => n.subjectId)).toEqual([french.id]);

  // unlocking everything of the subject takes the lines away; publishing again works them out afresh
  expect((await go(approver.cookie, "unlock", ids, "Choices were wrong")).status).toBe(200);
  expect(await db.reportNotOffered.count()).toBe(0);
  expect((await go(approver.cookie, "publish", ids)).status).toBe(200);
  expect(await db.reportNotOffered.count()).toBe(0);
});
