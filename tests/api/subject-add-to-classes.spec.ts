import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Task 0179: POST /api/v1/academics/subjects/[id]/classes puts one subject on several classes. Administrators of the subject's branch; all or nothing; adds only.

let home: { id: string };
let other: { id: string };
const empty = async () => {
  await db.subjectOffering.deleteMany();
  await db.studentEnrollment.updateMany({ data: { classArmId: null } });
  await db.classArm.deleteMany();
  await db.classGroup.deleteMany();
  await db.subject.deleteMany();
};
test.beforeAll(async () => {
  home = await seedInstance();
  other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
});
test.beforeEach(empty);
test.afterAll(empty);

const asRole = async (role: Role, branchId = home.id) => {
  const user = await createUser({ superAdmin: false });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const url = (subjectId: string) => `/api/v1/academics/subjects/${subjectId}/classes`;
const post = (cookie: string | undefined, subjectId: string, body: object) => api(url(subjectId), { method: "POST", cookie, body });
const aClass = (name: string, branchId = home.id, archivedAt: Date | null = null) =>
  db.classGroup.create({ data: { branchId, name, archivedAt } });
const aSubject = (name: string, branchId = home.id) => db.subject.create({ data: { branchId, name } });
const offerings = () => db.subjectOffering.count();

test("only an administrator of the subject's branch may; another branch's subject is the same 404 as an unknown one", async () => {
  const subject = await aSubject("Arabic");
  const one = await aClass("JSS 1");
  const body = { classGroupIds: [one.id] };
  expect((await post(undefined, subject.id, body)).status).toBe(401);
  for (const role of [Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF, Role.PARENT]) {
    const who = await asRole(role);
    expect((await post(who.cookie, subject.id, body)).status, role).toBe(403);
  }
  const elsewhere = await asRole(Role.ADMIN, other.id);
  const foreign = await post(elsewhere.cookie, subject.id, body);
  const unknown = await post(elsewhere.cookie, "no-such-id", body);
  expect([foreign.status, foreign.json]).toEqual([404, unknown.json]);
  expect(await offerings()).toBe(0);
});

test("adds only to the classes that did not have it, at the end of a hand-made order, audited; a second press changes nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  const subject = await aSubject("Arabic");
  const [maths, english] = [await aSubject("Maths"), await aSubject("English")];
  const ordered = await aClass("JSS 1");
  const unordered = await aClass("JSS 2");
  const already = await aClass("JSS 3");
  await db.subjectOffering.createMany({
    data: [
      { branchId: home.id, classGroupId: ordered.id, subjectId: maths.id, sortOrder: 0 },
      { branchId: home.id, classGroupId: ordered.id, subjectId: english.id, sortOrder: 1 },
      { branchId: home.id, classGroupId: unordered.id, subjectId: maths.id },
      { branchId: home.id, classGroupId: already.id, subjectId: subject.id, sortOrder: 0 },
    ],
  });
  const classGroupIds = [ordered.id, unordered.id, already.id, ordered.id];
  const first = await post(admin.cookie, subject.id, { classGroupIds });
  expect(first.status, first.text).toBe(200);
  expect(first.json.data.classGroupIds).toEqual([ordered.id, unordered.id]);
  const placed = await db.subjectOffering.findMany({ where: { subjectId: subject.id } });
  expect(placed.map((o) => [o.classGroupId, o.sortOrder]).sort()).toEqual(
    [
      [ordered.id, 2],
      [unordered.id, null],
      [already.id, 0],
    ].sort(),
  );
  expect(await offerings()).toBe(6); // nothing removed
  const audits = () => db.auditLog.findMany({ where: { actorUserId: admin.user.id, action: "SUBJECT_OFFERINGS_ADDED" } });
  expect((await audits()).map((a) => a.targetId).sort()).toEqual([ordered.id, unordered.id].sort());

  const again = await post(admin.cookie, subject.id, { classGroupIds });
  expect([again.status, again.json.data.classGroupIds]).toEqual([200, []]);
  expect(await offerings()).toBe(6);
  expect(await audits()).toHaveLength(2);
});

test("all or nothing: one class that is unknown, archived or of another branch, or an archived subject, writes nothing", async () => {
  const admin = await asRole(Role.ADMIN);
  const subject = await aSubject("Arabic");
  const good = await aClass("JSS 1");
  const gone = await aClass("JSS old", home.id, new Date());
  const theirs = await aClass("JSS theirs", other.id);
  for (const bad of [gone.id, theirs.id, "no-such-id"]) {
    const reply = await post(admin.cookie, subject.id, { classGroupIds: [good.id, bad] });
    expect([reply.status, reply.json.error.code], bad).toEqual([409, "CONFLICT"]);
  }
  await db.subject.update({ where: { id: subject.id }, data: { archivedAt: new Date() } });
  expect((await post(admin.cookie, subject.id, { classGroupIds: [good.id] })).status).toBe(409);
  for (const body of [{ classGroupIds: [] }, {}, { classGroupIds: [good.id], extra: true }])
    expect((await post(admin.cookie, subject.id, body)).status, JSON.stringify(body)).toBe(400);
  expect(await offerings()).toBe(0);
});
