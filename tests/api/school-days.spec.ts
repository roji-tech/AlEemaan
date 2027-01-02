import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// A branch's school days (task 0200): staff of the branch read them, its administrators change them, every change is audited.

const DAYS = "/api/v1/settings/school-days";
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
  const user = await createUser({ role: Role.NON_TEACHING_STAFF });
  await db.membership.deleteMany({ where: { userId: user.id } });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const read = (cookie?: string, branchId = home.id) => api(`${DAYS}?branchId=${branchId}`, { cookie });
const save = (cookie: string | undefined, days: unknown, branchId = home.id) =>
  api(DAYS, { method: "PUT", cookie, body: { branchId, days } });

test("an administrator of the branch chooses the days; the change is kept and audited once", async () => {
  const admin = await asRole(Role.ADMIN);
  const first = await read(admin.cookie);
  expect(first.status, first.text).toBe(200);
  expect(first.json).toMatchObject({ data: { branchId: home.id, days: [1, 2, 3, 4, 5] } });

  const saved = await save(admin.cookie, [6, 1, 2, 3, 4, 5]);
  expect(saved.status, saved.text).toBe(200);
  expect(saved.json).toMatchObject({ data: { days: [1, 2, 3, 4, 5, 6], changed: true } });
  expect((await save(admin.cookie, [1, 2, 3, 4, 5, 6])).json).toMatchObject({ data: { changed: false } });
  expect((await read(admin.cookie)).json).toMatchObject({ data: { days: [1, 2, 3, 4, 5, 6] } });

  const audit = await db.settingAudit.findMany({ where: { settingKey: "calendar.schoolDays" } });
  expect(audit.map((a) => [a.branchId, a.actorUserId, a.oldValue, a.newValue])).toEqual([
    [home.id, admin.user.id, [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6]],
  ]);
});

test("other staff of the branch read the days and cannot change them; another branch's are not theirs", async () => {
  const teacher = await asRole(Role.TEACHING_STAFF);
  const elsewhere = await asRole(Role.ADMIN, other.id);
  expect((await read(teacher.cookie)).status).toBe(200);
  expect((await save(teacher.cookie, [6])).status).toBe(403);
  expect((await save(elsewhere.cookie, [6])).status).toBe(403);
  expect((await read(elsewhere.cookie)).status).toBe(404);
  expect((await read((await asRole(Role.PARENT)).cookie)).status).toBe(403);
  expect((await read()).status).toBe(401);
  expect((await save(undefined, [6])).status).toBe(401);
  expect(await db.settingValue.count({ where: { key: "calendar.schoolDays" } })).toBe(0);
});

test("at least one real day of the week is needed", async () => {
  const admin = await asRole(Role.ADMIN);
  for (const days of [[], [0], [8], [1.5], "1", undefined]) {
    const refused = await save(admin.cookie, days);
    expect(refused.status, `${JSON.stringify(days)} ${refused.text}`).toBe(400);
  }
});

test("a class keeps its own days: its branch's administrators set and clear them, and they are read with the class", async () => {
  const admin = await asRole(Role.ADMIN);
  const classGroup = await db.classGroup.create({ data: { branchId: home.id, name: "Weekend Class" } });
  const patch = (cookie: string, schoolDays: unknown) =>
    api(`/api/v1/academics/class-groups/${classGroup.id}`, { method: "PATCH", cookie, body: { schoolDays } });
  const listed = async () => {
    const reply = await api(`/api/v1/academics/class-groups?branchId=${home.id}`, { cookie: admin.cookie });
    return (reply.json as { data: { classGroups: { schoolDays: number[] }[] } }).data.classGroups[0].schoolDays;
  };

  expect(await listed()).toEqual([]);
  const set = await patch(admin.cookie, [7, 6, 6]);
  expect(set.status, set.text).toBe(200);
  expect(await listed()).toEqual([6, 7]);
  const audited = await db.auditLog.findFirstOrThrow({ where: { targetId: classGroup.id, action: "CLASS_GROUP_UPDATED" } });
  expect(audited.afterValue).toMatchObject({ schoolDays: [6, 7] });

  expect((await patch((await asRole(Role.TEACHING_STAFF)).cookie, [1])).status).toBe(403);
  expect((await patch((await asRole(Role.ADMIN, other.id)).cookie, [1])).status).toBe(404);
  for (const bad of [[0], [8], [1.5], "6"]) expect((await patch(admin.cookie, bad)).status, JSON.stringify(bad)).toBe(400);
  expect(await listed()).toEqual([6, 7]);

  expect((await patch(admin.cookie, [])).status).toBe(200); // back to the branch's days
  expect(await listed()).toEqual([]);
});
