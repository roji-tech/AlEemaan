import "../support/env";
import { test, expect } from "@playwright/test";
import { Permission } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0161: the review queue says who entered and who submitted each sheet, and a reviewer can read the saved marks - even after the scheme has been archived. The same people as the queue.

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

const actor = async (role: Role, name: string, branchId = home.id) => {
  const user = await createUser({ name, superAdmin: false });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};

test("who and when on the queue, the saved marks, and who may read them", async () => {
  const w = await resultsWorld(home.id, "sc");
  const admin = await actor(Role.ADMIN, "Ada Admin");
  const put = await api("/api/v1/academics/result-sheets", {
    method: "PUT",
    cookie: admin.cookie,
    body: {
      periodId: w.period.id,
      classArmId: w.arm.id,
      subjectId: w.subject.id,
      entries: [{ studentId: w.student.id, parts: { "Test 1": 15, "Test 2": 10 }, exam: 40 }],
    },
  });
  expect(put.status, put.text).toBe(200);

  const queue = async (cookie: string) =>
    (await api(`/api/v1/academics/results/queue?branchId=${home.id}&periodId=${w.period.id}`, { cookie })).json.data.queue[0];
  const draft = await queue(admin.cookie);
  expect(draft.entered.map((x: { name: string }) => x.name)).toEqual(["Ada Admin"]);
  expect(draft.submitted).toEqual([]);

  const result = await db.result.findFirstOrThrow();
  const sent = await api("/api/v1/academics/results/transition", {
    method: "POST",
    cookie: admin.cookie,
    body: { action: "submit", resultIds: [result.id] },
  });
  expect(sent.status, sent.text).toBe(200);
  const submitted = await queue(admin.cookie);
  expect(submitted.entered).toEqual([]);
  const stored = await db.result.findUniqueOrThrow({ where: { id: result.id } });
  expect(submitted.submitted).toEqual([{ name: "Ada Admin", at: stored.submittedAt!.toISOString() }]);

  // The marks are the saved ones, so an archived scheme does not stop the review.
  await db.assessmentScheme.update({ where: { id: w.scheme.id }, data: { archivedAt: new Date() } });
  const url = (branchId = home.id, classArmId = w.arm.id) =>
    `/api/v1/academics/results/queue/scores?branchId=${branchId}&periodId=${w.period.id}&classArmId=${classArmId}&subjectId=${w.subject.id}`;
  const scores = await api(url(), { cookie: admin.cookie });
  expect(scores.status, scores.text).toBe(200);
  expect(scores.json.data.rows).toEqual([
    {
      resultId: result.id,
      name: "Amina Yusufsc",
      admissionNo: "ADM/sc/1",
      status: "SUBMITTED",
      parts: [
        { name: "Test 1", max: 20, score: 15 },
        { name: "Test 2", max: 20, score: 10 },
      ],
      exam: 40,
      examMax: 60,
      total: 65,
      maxScore: 100,
      gradeLetter: "C",
      gradeRemark: "Credit",
    },
  ]);

  expect((await api(url())).status).toBe(401);
  expect((await api(url(home.id, "nothing"), { cookie: admin.cookie })).status).toBe(404);
  const teacher = await actor(Role.TEACHING_STAFF, "Tola Teacher");
  expect((await api(url(), { cookie: teacher.cookie })).status).toBe(404);
  const outsider = await actor(Role.ADMIN, "Other Admin", other.id);
  expect((await api(url(), { cookie: outsider.cookie })).status).toBe(404);
  expect((await api(url(other.id), { cookie: outsider.cookie })).status).toBe(404); // another branch's id with this arm: nothing

  // An approver reads the arms their scope reaches, and no other.
  const approver = await actor(Role.TEACHING_STAFF, "Ann Approver");
  await db.membership.updateMany({ where: { userId: approver.user.id }, data: { permissions: [Permission.CAN_APPROVE_RESULTS] } });
  expect((await api(url(), { cookie: approver.cookie })).status).toBe(404); // nowhere to approve yet
  const elsewhere = await db.classGroup.create({ data: { branchId: home.id, name: "JSS other" } });
  await db.resultApprovalScope.create({ data: { branchId: home.id, userId: approver.user.id, kind: "CLASS", classGroupId: elsewhere.id } });
  expect((await api(url(), { cookie: approver.cookie })).status).toBe(404);
  await db.resultApprovalScope.create({ data: { branchId: home.id, userId: approver.user.id, kind: "CLASS", classGroupId: w.group.id } });
  expect((await api(url(), { cookie: approver.cookie })).status).toBe(200);
});
