import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

let home: { id: string };
test.beforeAll(async () => {
  home = await seedInstance();
});

test.beforeEach(async () => {
  await db.announcement.deleteMany();
});

const asRole = async (role: Role, branchId = home.id, superAdmin = false) => {
  const user = await createUser({ superAdmin });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};

test.describe("Announcements API", () => {
  test("creates, lists, guards school-wide broadcast, updates, and deletes", async () => {
    const admin = await asRole(Role.ADMIN);
    const teacher = await asRole(Role.TEACHING_STAFF);
    const student = await asRole(Role.STUDENT);

    // 1. Unauthenticated is 401
    const unauth = await api("/api/v1/announcements");
    expect(unauth.status).toBe(401);

    // 2. Student cannot author announcements (403)
    const studentCreate = await api("/api/v1/announcements", {
      method: "POST",
      cookie: student.cookie,
      body: {
        branchId: home.id,
        title: "Student Post",
        body: "Hello",
      },
    });
    expect(studentCreate.status).toBe(403);

    // 3. Regular admin cannot publish school-wide (null branchId) -> 403
    const schoolWideFail = await api("/api/v1/announcements", {
      method: "POST",
      cookie: admin.cookie,
      body: {
        branchId: null,
        title: "School Wide",
        body: "Alert",
      },
    });
    expect(schoolWideFail.status).toBe(403);

    // 4. Teacher creates branch announcement
    const teacherCreate = await api("/api/v1/announcements", {
      method: "POST",
      cookie: teacher.cookie,
      body: {
        branchId: home.id,
        title: "Science Fair Next Week",
        body: "Please submit all project proposals by Friday.",
        targetRoles: [Role.STUDENT, Role.TEACHING_STAFF],
        isPinned: true,
      },
    });
    expect(teacherCreate.status).toBe(201);
    const ann = teacherCreate.json.data;
    expect(ann.title).toBe("Science Fair Next Week");
    expect(ann.isPinned).toBe(true);

    // 5. Student lists announcements and sees it
    const studentList = await api(`/api/v1/announcements?branchId=${home.id}`, {
      cookie: student.cookie,
    });
    expect(studentList.status).toBe(200);
    expect(studentList.json.data).toHaveLength(1);
    expect(studentList.json.data[0].id).toBe(ann.id);

    // 6. Teacher creates a DRAFT announcement
    const draftCreate = await api("/api/v1/announcements", {
      method: "POST",
      cookie: teacher.cookie,
      body: {
        branchId: home.id,
        title: "Exam Schedule Draft",
        body: "Tentative timetable.",
        status: "DRAFT",
      },
    });
    expect(draftCreate.status).toBe(201);

    // 7. Student does NOT see the DRAFT
    const studentListAfterDraft = await api(`/api/v1/announcements?branchId=${home.id}`, {
      cookie: student.cookie,
    });
    expect(studentListAfterDraft.json.data).toHaveLength(1);

    // 8. Teacher (author) CAN see the DRAFT
    const teacherList = await api(`/api/v1/announcements?branchId=${home.id}`, {
      cookie: teacher.cookie,
    });
    expect(teacherList.json.data).toHaveLength(2);

    // 9. Teacher updates the announcement
    const updateRes = await api(`/api/v1/announcements/${ann.id}`, {
      method: "PATCH",
      cookie: teacher.cookie,
      body: {
        title: "Science Fair Next Week - Updated",
      },
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.json.data.title).toBe("Science Fair Next Week - Updated");

    // 10. Teacher deletes the announcement
    const deleteRes = await api(`/api/v1/announcements/${ann.id}`, {
      method: "DELETE",
      cookie: teacher.cookie,
    });
    expect(deleteRes.status).toBe(200);
  });
});

// Found 2026-12-10: the edit route did not repeat the create route's rules, and judged a person by the first branch they ever joined.
test("an edit cannot widen a branch announcement to the whole school, and each branch is judged by the role held there", async () => {
  const away = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } }, orderBy: { name: "asc" } });
  const teacher = await asRole(Role.TEACHING_STAFF);
  const both = await asRole(Role.TEACHING_STAFF); // teaches at home, administers the other branch
  await db.membership.create({ data: { userId: both.user.id, branchId: away.id, role: Role.ADMIN } });
  const post = async (cookie: string, branchId: string, title: string) => {
    const res = await api("/api/v1/announcements", { method: "POST", cookie, body: { branchId, title, body: "x" } });
    expect(res.status, res.text).toBe(201);
    return res.json.data.id as string;
  };
  const patch = (cookie: string, id: string, body: object) => api(`/api/v1/announcements/${id}`, { method: "PATCH", cookie, body });
  const mine = await post(teacher.cookie, home.id, "Mine");

  expect((await patch(teacher.cookie, mine, { branchId: null })).status).toBe(403);
  expect((await patch(teacher.cookie, mine, { branchId: away.id })).status).toBe(403);
  expect((await db.announcement.findUniqueOrThrow({ where: { id: mine } })).branchId).toBe(home.id);
  expect((await patch(teacher.cookie, mine, { title: "Mine, edited" })).status).toBe(200);

  // an administrator of a second branch runs that branch's announcements, and sees both branches without naming one
  const theirs = await asRole(Role.TEACHING_STAFF, away.id);
  const there = await post(theirs.cookie, away.id, "Away");
  expect((await patch(both.cookie, there, { title: "Away, checked" })).status).toBe(200);
  expect((await patch(both.cookie, mine, { title: "no" })).status).toBe(403); // only teaching staff at home, and not the author
  const seen = await api("/api/v1/announcements", { cookie: both.cookie });
  expect(seen.json.data.map((a: { title: string }) => a.title).sort()).toEqual(["Away, checked", "Mine, edited"]);

  // someone with no access left to a branch no longer changes what they wrote there
  await db.membership.updateMany({ where: { userId: theirs.user.id }, data: { deactivatedAt: new Date() } });
  await db.membership.create({ data: { userId: theirs.user.id, branchId: home.id, role: Role.TEACHING_STAFF } });
  expect((await patch(theirs.cookie, there, { title: "back" })).status).toBe(403);
});
