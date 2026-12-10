import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0162 release 2 over real HTTP: who may keep categories, which arms study a subject set by category (mark sheet, teacher assignment), the guards against stranding marks, and that nobody
// silently stops taking a subject that became optional.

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
  const user = await createUser({ superAdmin: false });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const CATEGORIES = "/api/v1/academics/class-categories";
const make = (cookie: string | undefined, name: string, extra: object = {}, branchId = home.id) =>
  api(CATEGORIES, { method: "POST", cookie, body: { branchId, name, ...extra } });
const category = async (cookie: string, name: string) => {
  const res = await make(cookie, name);
  expect(res.status, res.text).toBe(201);
  return res.json.data.category as { id: string };
};
const setArm = (cookie: string, armId: string, categoryId: string | null) =>
  api(`/api/v1/academics/arms/${armId}`, { method: "PATCH", cookie, body: { categoryId } });
const setSubject = (cookie: string, groupId: string, subjectId: string, categories: { categoryId: string; isOptional: boolean }[]) =>
  api(`/api/v1/academics/class-groups/${groupId}/subject-categories`, { method: "PUT", cookie, body: { subjectId, categories } });

type World = Awaited<ReturnType<typeof resultsWorld>>;
const sheetUrl = (w: World) => `/api/v1/academics/result-sheets?periodId=${w.period.id}&classArmId=${w.arm.id}&subjectId=${w.subject.id}`;
const mark = (w: World, cookie: string) =>
  api("/api/v1/academics/result-sheets", {
    method: "PUT",
    cookie,
    body: {
      periodId: w.period.id,
      classArmId: w.arm.id,
      subjectId: w.subject.id,
      entries: [{ studentId: w.student.id, parts: { "Test 1": 15, "Test 2": 10 }, exam: 40 }],
    },
  });
const ticks = (w: World) => db.enrollmentOptionalSubject.count({ where: { subjectId: w.subject.id } });

test("categories: staff of the branch read them, its administrators keep them; names are unique ignoring case; limits are in order; another branch is a 404", async () => {
  const admin = await asRole(Role.ADMIN);
  const teacher = await asRole(Role.TEACHING_STAFF);
  const theirs = await asRole(Role.ADMIN, other.id);
  expect((await make(undefined, "Science")).status).toBe(401);
  expect((await make(teacher.cookie, "Science")).status).toBe(403);
  expect((await make(theirs.cookie, "Science")).status).toBe(403);
  const science = await category(admin.cookie, "Science");
  expect((await make(admin.cookie, "science")).status).toBe(409);
  expect((await make(admin.cookie, "Art", { minSubjects: 9, maxSubjects: 5 })).status).toBe(400);
  expect((await api(`${CATEGORIES}?branchId=${home.id}`, { cookie: teacher.cookie })).json.data.categories).toHaveLength(1);
  expect((await api(`${CATEGORIES}?branchId=${home.id}`, { cookie: theirs.cookie })).status).toBe(404);
  const patch = (cookie: string, id: string) => api(`${CATEGORIES}/${id}`, { method: "PATCH", cookie, body: { name: "Sciences" } });
  expect([(await patch(theirs.cookie, science.id)).status, (await patch(admin.cookie, "no-such-id")).status]).toEqual([404, 404]);
  expect((await patch(teacher.cookie, science.id)).status).toBe(403);
  expect((await patch(admin.cookie, science.id)).status).toBe(200);
  expect(await db.auditLog.count({ where: { targetType: "ClassCategory", targetId: science.id } })).toBe(2);
});

test("an arm's category must be a live one of its branch; a category in use cannot be archived", async () => {
  const w = await resultsWorld(home.id);
  const admin = await asRole(Role.ADMIN);
  const theirs = await asRole(Role.ADMIN, other.id);
  const foreign = (await make(theirs.cookie, "Theirs", {}, other.id)).json.data.category as { id: string };
  expect((await setArm(admin.cookie, w.arm.id, foreign.id)).status).toBe(409);
  const science = await category(admin.cookie, "Science");
  expect((await setArm(admin.cookie, w.arm.id, science.id)).status).toBe(200);
  const archive = () => api(`${CATEGORIES}/${science.id}`, { method: "PATCH", cookie: admin.cookie, body: { archived: true } });
  expect((await archive()).status).toBe(409);
  expect((await setArm(admin.cookie, w.arm.id, null)).status).toBe(200);
  expect((await archive()).status).toBe(200);
  expect((await setArm(admin.cookie, w.arm.id, science.id)).status).toBe(409);
});

test("a subject set for a category is studied by its arms only: the mark sheet and teacher assignment refuse the others; marks not published yet hold both changes", async () => {
  const w = await resultsWorld(home.id);
  const admin = await asRole(Role.ADMIN);
  const [science, art] = [await category(admin.cookie, "Science"), await category(admin.cookie, "Art")];
  const forScience = [{ categoryId: science.id, isOptional: false }];

  expect((await setSubject(admin.cookie, w.group.id, w.subject.id, forScience)).status).toBe(200);
  // the arm has no category, so it no longer studies the subject
  expect((await api(sheetUrl(w), { cookie: admin.cookie })).status).toBe(409);
  expect((await mark(w, admin.cookie)).status).toBe(409);
  const record = await db.staffRecord.create({ data: { branchId: home.id, category: "TEACHING", firstName: "Femi", lastName: "Ade" } });
  const assign = () =>
    api(`/api/v1/staff/${record.id}/assignments`, {
      method: "POST",
      cookie: admin.cookie,
      body: { subjectId: w.subject.id, classArmId: w.arm.id },
    });
  expect((await assign()).status).toBe(409);

  expect((await setArm(admin.cookie, w.arm.id, science.id)).status).toBe(200);
  expect((await assign()).status).toBe(201);
  expect((await mark(w, admin.cookie)).status).toBe(200);

  // a draft mark: neither the arm nor the subject may move out from under it, and the refusal names it
  const arm = await setArm(admin.cookie, w.arm.id, art.id);
  expect([arm.status, arm.json.error.message.includes(w.subject.name)]).toEqual([409, true]);
  const subject = await setSubject(admin.cookie, w.group.id, w.subject.id, [{ categoryId: art.id, isOptional: false }]);
  expect([subject.status, subject.json.error.message.includes(w.subject.name)]).toEqual([409, true]);
  expect((await db.classArm.findUniqueOrThrow({ where: { id: w.arm.id } })).categoryId).toBe(science.id);
  expect((await db.subjectOfferingCategory.findMany()).map((c) => c.categoryId)).toEqual([science.id]);
});

test("a required subject that becomes optional for an arm keeps its pupils ticked; one the arm did not study ticks only pupils with marks", async () => {
  const w = await resultsWorld(home.id);
  const admin = await asRole(Role.ADMIN);
  const science = await category(admin.cookie, "Science");
  await setArm(admin.cookie, w.arm.id, science.id);

  const made = await setSubject(admin.cookie, w.group.id, w.subject.id, [{ categoryId: science.id, isOptional: true }]);
  expect([made.status, made.json.data.ticked], made.text).toEqual([200, 1]);
  expect(await ticks(w)).toBe(1);

  // from "not studied" to optional, with no marks: nobody is ticked
  await db.enrollmentOptionalSubject.deleteMany();
  const art = await category(admin.cookie, "Art");
  expect((await setSubject(admin.cookie, w.group.id, w.subject.id, [{ categoryId: art.id, isOptional: true }])).status).toBe(200);
  expect((await setArm(admin.cookie, w.arm.id, art.id)).status).toBe(200);
  expect(await ticks(w)).toBe(0);

  // the class's own optional switch does not apply to a subject set by category
  const switched = await api(`/api/v1/academics/class-groups/${w.group.id}/optional-subjects`, {
    method: "PUT",
    cookie: admin.cookie,
    body: { subjectId: w.subject.id, optional: false },
  });
  expect(switched.status).toBe(409);
});

test("only an administrator of the class's branch sets a subject's categories, with that branch's categories", async () => {
  const w = await resultsWorld(home.id);
  const admin = await asRole(Role.ADMIN);
  const teacher = await asRole(Role.TEACHING_STAFF);
  const theirs = await asRole(Role.ADMIN, other.id);
  const science = await category(admin.cookie, "Science");
  const foreign = (await make(theirs.cookie, "Theirs", {}, other.id)).json.data.category as { id: string };
  const own = [{ categoryId: science.id, isOptional: false }];
  expect((await setSubject(teacher.cookie, w.group.id, w.subject.id, own)).status).toBe(403);
  expect((await setSubject(theirs.cookie, w.group.id, w.subject.id, own)).status).toBe(404);
  expect((await setSubject(admin.cookie, w.group.id, w.subject.id, [{ categoryId: foreign.id, isOptional: false }])).status).toBe(409);
  expect((await setSubject(admin.cookie, w.group.id, w.subject.id, [...own, ...own])).status).toBe(400);
  expect(await db.subjectOfferingCategory.count()).toBe(0);
});

test("the arm's choices come with last session's, how many subjects are required, and the category's fewest and most", async () => {
  const w = await resultsWorld(home.id);
  const admin = await asRole(Role.ADMIN);
  const made = await make(admin.cookie, "Science", { minSubjects: 2, maxSubjects: 3 });
  const science = made.json.data.category as { id: string };
  await setArm(admin.cookie, w.arm.id, science.id);
  const french = await db.subject.create({ data: { branchId: home.id, name: "French" } });
  const gone = await db.subject.create({ data: { branchId: home.id, name: "Latin" } });
  await db.subjectOffering.create({ data: { branchId: home.id, classGroupId: w.group.id, subjectId: french.id, isOptional: true } });
  // two sessions ago the pupil took Latin; last session French and Latin, which this class no longer offers
  const earlier = async (label: string, year: number, subjectIds: string[]) => {
    const session = await db.academicSession.create({
      data: { branchId: home.id, label, startDate: new Date(`${year}-09-01`), endDate: new Date(`${year + 1}-07-31`), status: "CLOSED" },
    });
    const enrolment = await db.studentEnrollment.create({
      data: { branchId: home.id, studentId: w.student.id, sessionId: session.id, className: "Before", status: "ACTIVE" },
    });
    await db.enrollmentOptionalSubject.createMany({
      data: subjectIds.map((subjectId) => ({ branchId: home.id, enrollmentId: enrolment.id, subjectId, byUserId: admin.user.id })),
    });
  };
  await earlier("2024/2025", 2024, [gone.id]);
  await earlier("2025/2026", 2025, [french.id, gone.id]);

  const res = await api(`/api/v1/academics/arms/${w.arm.id}/optional-subjects`, { cookie: admin.cookie });
  expect(res.status, res.text).toBe(200);
  expect(res.json.data.required).toBe(1);
  expect(res.json.data.category).toEqual({ name: "Science", min: 2, max: 3 });
  expect(res.json.data.pupils).toMatchObject([{ id: w.student.id, chosen: [], previous: [french.id] }]);
});
