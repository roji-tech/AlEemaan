import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0152 over real HTTP: an arm with several class teachers, all with the same rights, one of whom signs the report cards; set only by administrators; ended with a staff move and
// blocking a staff deletion.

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

const asRole = async (role: Role, branchId = home.id, superAdmin = false) => {
  const user = await createUser({ superAdmin });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const staffMember = async (firstName: string, branchId = home.id) => {
  const who = await asRole(Role.TEACHING_STAFF, branchId);
  const record = await db.staffRecord.create({
    data: { branchId, userId: who.user.id, category: "TEACHING", firstName, lastName: "Ade" },
  });
  return { ...who, record };
};

test("every class teacher of an arm has the same rights; only an administrator sets them; removal ends the rights", async () => {
  const w = await resultsWorld(home.id);
  const first = await staffMember("Tola");
  const second = await staffMember("Sade");
  const outsiderStaff = await staffMember("Else", other.id);
  const admin = await asRole(Role.ADMIN);
  const set = (cookie: string, staffRecordIds: string[], signerStaffRecordId: string | null, branchId = home.id) =>
    api(`/api/v1/academics/arms/${w.arm.id}/class-teachers`, {
      method: "PUT",
      cookie,
      body: { branchId, staffRecordIds, signerStaffRecordId },
    });
  const add = (cookie: string, firstName: string) =>
    api(`/api/v1/academics/arms/${w.arm.id}/pupils`, { method: "POST", cookie, body: { firstName, lastName: "New", gender: "MALE" } });
  const roster = (cookie: string) => api(`/api/v1/academics/arms/${w.arm.id}/roster?periodId=${w.period.id}`, { cookie });
  const remarks = (cookie: string) =>
    api(`/api/v1/students/${w.student.id}/report-attendance`, {
      method: "PUT",
      cookie,
      body: { periodId: w.period.id, timesOpen: 10, timesPresent: 9, timesAbsent: 1 },
    });

  expect((await set(first.cookie, [first.record.id], first.record.id)).status).toBe(403);
  expect((await set(admin.cookie, [first.record.id], second.record.id)).status).toBe(409); // the signer must be one of them
  expect((await set(admin.cookie, [outsiderStaff.record.id], null)).status).toBe(409);
  expect((await set(admin.cookie, [first.record.id, second.record.id], first.record.id)).status).toBe(200);
  expect(await db.classArm.findUniqueOrThrow({ where: { id: w.arm.id } })).toMatchObject({ classTeacherId: first.record.id });
  expect(await db.classArmCoTeacher.findMany({ select: { staffRecordId: true } })).toEqual([{ staffRecordId: second.record.id }]);

  for (const [i, teacher] of [first, second].entries()) {
    expect((await add(teacher.cookie, `Pupil${i}`)).status).toBe(201);
    expect((await roster(teacher.cookie)).status).toBe(200);
    expect((await remarks(teacher.cookie)).status).toBe(200);
  }
  const list = await api(`/api/v1/academics/class-groups?branchId=${home.id}`, { cookie: admin.cookie });
  const arm = (list.json.data.classGroups as { arms: { id: string; classTeachers: { name: string; signs: boolean }[] }[] }[])
    .flatMap((g) => g.arms)
    .find((a) => a.id === w.arm.id)!;
  expect(arm.classTeachers.map((t) => [t.name, t.signs])).toEqual([
    ["Tola Ade", true],
    ["Sade Ade", false],
  ]);

  // the second one signs instead; then is removed altogether
  expect((await set(admin.cookie, [first.record.id, second.record.id], second.record.id)).status).toBe(200);
  expect(await db.classArmCoTeacher.findMany({ select: { staffRecordId: true } })).toEqual([{ staffRecordId: first.record.id }]);
  expect((await set(admin.cookie, [second.record.id], second.record.id)).status).toBe(200);
  expect((await add(first.cookie, "After")).status).toBe(403);
  expect((await remarks(first.cookie)).status).toBe(403);
});

test("a staff record that is a class teacher cannot be deleted, and a move ends the place", async () => {
  const w = await resultsWorld(home.id);
  const t = await staffMember("Tola");
  const signer = await staffMember("Sade");
  const superAdmin = await asRole(Role.ADMIN, home.id, true);
  await db.membership.create({ data: { userId: superAdmin.user.id, branchId: other.id, role: Role.ADMIN } });
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: signer.record.id } });
  await db.classArmCoTeacher.create({ data: { branchId: home.id, classArmId: w.arm.id, staffRecordId: t.record.id } });

  const refused = await api(`/api/v1/staff/${t.record.id}`, { method: "DELETE", cookie: superAdmin.cookie });
  expect(refused.status, refused.text).toBe(409);
  expect(refused.json.error.message).toContain("is a class teacher of 1 class arm");

  const moved = await api(`/api/v1/staff/${t.record.id}/transfer`, {
    method: "POST",
    cookie: superAdmin.cookie,
    body: { toBranchId: other.id, mode: "move" },
  });
  expect(moved.status, moved.text).toBeLessThan(300);
  expect(await db.classArmCoTeacher.count()).toBe(0);
  expect(await db.classArm.findUniqueOrThrow({ where: { id: w.arm.id } })).toMatchObject({ classTeacherId: signer.record.id });
});
