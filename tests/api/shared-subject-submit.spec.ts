import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0150: two teachers of one subject in one arm share a sheet. The sheet says which drafts the person reading it may submit and who entered the others, so each submits theirs; the
// rule itself is unchanged (a teacher cannot submit another's), and an administrator may submit all of them.

let home: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
});

const SHEETS = "/api/v1/academics/result-sheets";
const TRANSITION = "/api/v1/academics/results/transition";
type World = Awaited<ReturnType<typeof resultsWorld>>;
type Row = { id: string; result: { id: string; status: string; submittable: boolean; enteredBy: string | null } | null };

const asRole = async (role: Role) => {
  const user = await createUser();
  await db.membership.create({ data: { userId: user.id, branchId: home.id, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const teacherOf = async (w: World, firstName: string) => {
  const t = await asRole(Role.TEACHING_STAFF);
  const staff = await db.staffRecord.create({
    data: { branchId: home.id, userId: t.user.id, category: "TEACHING", firstName, lastName: "Ade" },
  });
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: staff.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  return t;
};
const secondPupil = async (w: World) => {
  const pupil = await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Second", lastName: "Pupil", gender: "FEMALE", admissionNo: `SH/${Math.random()}` },
  });
  await db.studentEnrollment.create({
    data: { branchId: home.id, studentId: pupil.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  return pupil;
};
const save = async (w: World, cookie: string, studentId: string) =>
  expect(
    (
      await api(SHEETS, {
        method: "PUT",
        cookie,
        body: {
          periodId: w.period.id,
          classArmId: w.arm.id,
          subjectId: w.subject.id,
          entries: [{ studentId, parts: { "Test 1": 15, "Test 2": 10 }, exam: 40 }],
        },
      })
    ).status,
  ).toBe(200);
const rows = async (w: World, cookie: string) => {
  const res = await api(`${SHEETS}?periodId=${w.period.id}&classArmId=${w.arm.id}&subjectId=${w.subject.id}`, { cookie });
  expect(res.status, res.text).toBe(200);
  return new Map((res.json.data.sheet.students as Row[]).map((s) => [s.id, s.result!]));
};

test("each teacher of a shared sheet is told what they may submit and submits it; an administrator may submit all", async () => {
  const w = await resultsWorld(home.id);
  const other = await secondPupil(w);
  const tola = await teacherOf(w, "Tola");
  const sade = await teacherOf(w, "Sade");
  await save(w, tola.cookie, w.student.id);
  await save(w, sade.cookie, other.id);

  const seen = await rows(w, tola.cookie);
  expect(seen.get(w.student.id)).toMatchObject({ submittable: true, enteredBy: null });
  expect(seen.get(other.id)).toMatchObject({ submittable: false, enteredBy: "Sade Ade" });

  const admin = await asRole(Role.ADMIN);
  const all = await rows(w, admin.cookie);
  expect([all.get(w.student.id)!.submittable, all.get(other.id)!.submittable]).toEqual([true, true]);
  expect(all.get(other.id)!.enteredBy).toBe("Sade Ade");

  const go = (cookie: string, resultIds: string[]) => api(TRANSITION, { method: "POST", cookie, body: { action: "submit", resultIds } });
  const mine = seen.get(w.student.id)!.id;
  const theirs = seen.get(other.id)!.id;
  // sending both, as the button did before, is still refused whole
  expect((await go(tola.cookie, [mine, theirs])).status).toBe(403);
  expect((await go(tola.cookie, [mine])).status).toBe(200);
  const after = await rows(w, sade.cookie);
  expect(after.get(w.student.id)).toMatchObject({ status: "SUBMITTED", submittable: false, enteredBy: null });
  expect(after.get(other.id)).toMatchObject({ status: "DRAFT", submittable: true });
  expect((await go(sade.cookie, [theirs])).status).toBe(200);
});
