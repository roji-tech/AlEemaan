import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { mailTo } from "../support/outbox";
import { resultsWorld } from "../support/results-world";

// Task 0153 over real HTTP: a class teacher's new or changed pupil is told to the superadmins and that branch's administrators (not to others, not to the actor, not for an
// administrator's own work); each reads and marks only their own, while they still administer the branch; one e-mail an hour per teacher, naming no pupil, and the branch's switch.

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
const asRole = async (role: Role, branchId = home.id, superAdmin = false) => {
  const user = await createUser({ role: undefined, superAdmin });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const classTeacherOf = async (w: World) => {
  const t = await asRole(Role.TEACHING_STAFF);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: t.user.id, category: "TEACHING", title: "Mrs", firstName: "Tola", lastName: "Ade" },
  });
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: record.id } });
  return t;
};
const add = (armId: string, cookie: string, firstName: string) =>
  api(`/api/v1/academics/arms/${armId}/pupils`, { method: "POST", cookie, body: { firstName, lastName: "Yusuf", gender: "FEMALE" } });
type Item = { id: string; kind: string; read: boolean; actor: string; student: string; className: string; changed: string[] };
const notices = async (cookie: string) => {
  const res = await api("/api/v1/notifications", { cookie });
  expect(res.status, res.text).toBe(200);
  return res.json.data as { unread: number; items: Item[] };
};

test("a new pupil and a correction are told to the branch's administrators and superadmins only, with field names and no values", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await classTeacherOf(w);
  const admin = await asRole(Role.ADMIN);
  const superAdmin = await asRole(Role.ADMIN, other.id, true);
  const theirAdmin = await asRole(Role.ADMIN, other.id);

  const made = await add(w.arm.id, teacher.cookie, "Zeenah");
  expect(made.status, made.text).toBe(201);
  const edit = await api(`/api/v1/students/${made.json.data.id}/details`, {
    method: "PATCH",
    cookie: teacher.cookie,
    body: { middleName: "Secretname", gender: "FEMALE" },
  });
  expect(edit.status, edit.text).toBe(200);

  const mine = await notices(admin.cookie);
  expect(mine.unread).toBe(2);
  expect(mine.items.map((i) => [i.kind, i.actor, i.student, i.changed])).toEqual([
    ["PUPIL_CHANGED", "Mrs Tola Ade", "Zeenah Yusuf", ["middleName"]],
    ["PUPIL_ADDED", "Mrs Tola Ade", "Zeenah Yusuf", []],
  ]);
  expect(mine.items[0].className).toContain(w.group.name);
  expect(JSON.stringify(await db.staffNotification.findMany({ select: { detail: true } }))).not.toContain("Secretname");
  expect((await notices(superAdmin.cookie)).unread).toBe(2);
  expect((await notices(theirAdmin.cookie)).unread).toBe(0);
  expect((await api("/api/v1/notifications", { cookie: teacher.cookie })).status).toBe(403);
  expect((await api("/api/v1/notifications")).status).toBe(401);

  // a save that changes nothing, and an administrator's own work, tell nobody
  await api(`/api/v1/students/${made.json.data.id}/details`, {
    method: "PATCH",
    cookie: teacher.cookie,
    body: { middleName: "Secretname" },
  });
  expect((await add(w.arm.id, admin.cookie, "Bisi")).status).toBe(201);
  expect((await notices(superAdmin.cookie)).unread).toBe(2);

  // one person's marking does not touch another's, and another person's id marks nothing
  const read = (cookie: string, body: unknown) => api("/api/v1/notifications", { method: "PATCH", cookie, body });
  expect((await read(theirAdmin.cookie, { ids: [mine.items[0].id] })).json.data.read).toBe(0);
  expect((await read(superAdmin.cookie, { ids: [mine.items[0].id] })).json.data.read).toBe(0);
  expect((await read(admin.cookie, { ids: [mine.items[0].id] })).json.data.read).toBe(1);
  expect((await notices(admin.cookie)).unread).toBe(1);
  expect((await read(admin.cookie, { all: true })).json.data.read).toBe(1);
  expect((await notices(superAdmin.cookie)).unread).toBe(2);
  expect((await read(admin.cookie, {})).status).toBe(400);

  // an administrator who no longer runs the branch no longer sees them
  await db.membership.updateMany({ where: { userId: admin.user.id }, data: { role: Role.TEACHING_STAFF } });
  await db.membership.create({ data: { userId: admin.user.id, branchId: other.id, role: Role.ADMIN } });
  const after = await notices(cookieHeader((await loginAs(admin.user)).token!));
  expect([after.unread, after.items.length]).toEqual([0, 0]);
});

test("one e-mail an hour for each teacher, naming no pupil; the branch can switch e-mail off and the bell still shows", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await classTeacherOf(w);
  const admin = await asRole(Role.ADMIN);
  await add(w.arm.id, teacher.cookie, "Zeenah");
  await add(w.arm.id, teacher.cookie, "Hauwa");
  await expect.poll(async () => (await mailTo(admin.user.email)).length).toBe(1);
  const [mail] = await mailTo(admin.user.email);
  expect(mail.subject).toContain("class teacher added or changed pupil records");
  expect(mail.text).toContain("Mrs Tola Ade");
  expect(`${mail.subject} ${mail.text}`).not.toMatch(/Zeenah|Hauwa|Yusuf/);

  expect(
    (
      await api("/api/v1/settings/staff-permissions", {
        method: "PUT",
        cookie: admin.cookie,
        body: { branchId: home.id, emailAdminsOfPupilChanges: false },
      })
    ).status,
  ).toBe(200);
  // an hour later
  await db.staffNotification.updateMany({ data: { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
  expect((await add(w.arm.id, teacher.cookie, "Kemi")).status).toBe(201);
  expect((await notices(admin.cookie)).unread).toBe(3);
  expect(await mailTo(admin.user.email)).toHaveLength(1);
});
