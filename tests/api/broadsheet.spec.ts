import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { makeClassTeacher, resultsWorld } from "../support/results-world";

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

const SHEETS = "/api/v1/academics/result-sheets";
const TRANSITION = "/api/v1/academics/results/transition";
const OPTIONS = (branchId: string) => `/api/v1/academics/broadsheet/options?branchId=${branchId}`;
const BROADSHEET = (params: Record<string, string>) => `/api/v1/academics/broadsheet?${new URLSearchParams(params).toString()}`;

test.describe("combined broadsheet API", () => {
  test("admins view and preview unpublished results; class teachers view published results by default until admin disables the setting", async () => {
    const w = await resultsWorld(home.id);
    const otherWorld = await resultsWorld(home.id, "other", true);
    const secondStudent = await db.studentRecord.create({
      data: {
        branchId: home.id,
        firstName: "Zainab",
        lastName: "Bello",
        gender: "FEMALE",
        dateOfBirth: new Date("2012-03-03"),
        admissionNo: "ADM/BS/002",
      },
    });
    await db.studentEnrollment.create({
      data: {
        branchId: home.id,
        studentId: secondStudent.id,
        sessionId: w.session.id,
        className: w.group.name,
        arm: "A",
        classArmId: w.arm.id,
      },
    });

    const a = await asRole(Role.ADMIN);
    const b = await asRole(Role.ADMIN);
    const ct = await asRole(Role.TEACHING_STAFF);
    const otherCt = await asRole(Role.TEACHING_STAFF);
    const parent = await asRole(Role.PARENT);
    const foreign = await asRole(Role.ADMIN, other.id);

    await makeClassTeacher(ct.user.id, home.id, w.arm.id);
    await makeClassTeacher(otherCt.user.id, home.id, otherWorld.arm.id);

    // Unauthenticated & parent & foreign branch checks
    expect((await api(OPTIONS(home.id))).status).toBe(401);
    expect((await api(OPTIONS(home.id), { cookie: parent.cookie })).status).toBe(403);
    expect((await api(OPTIONS(home.id), { cookie: foreign.cookie })).status).toBe(404);

    // Enter draft marks (unpublished)
    await api(SHEETS, {
      method: "PUT",
      cookie: a.cookie,
      body: {
        periodId: w.period.id,
        classArmId: w.arm.id,
        subjectId: w.subject.id,
        entries: [
          { studentId: w.student.id, parts: { "Test 1": 15, "Test 2": 10 }, exam: 40 }, // 65
          { studentId: secondStudent.id, parts: { "Test 1": 20, "Test 2": 20 }, exam: 50 }, // 90
        ],
      },
    });

    // Admin sees unpublished count and can preview unpublished marks
    const adminPublishedOnly = await api(
      BROADSHEET({ branchId: home.id, sessionId: w.session.id, periodId: w.period.id, classArmId: w.arm.id }),
      { cookie: a.cookie },
    );
    expect(adminPublishedOnly.status).toBe(200);
    expect(adminPublishedOnly.json.data.broadsheet.unpublishedCount).toBe(2);
    expect(adminPublishedOnly.json.data.broadsheet.rows.every((r: { total: number | null }) => r.total === null)).toBe(true);

    const adminPreview = await api(
      BROADSHEET({
        branchId: home.id,
        sessionId: w.session.id,
        periodId: w.period.id,
        classArmId: w.arm.id,
        includeUnpublished: "true",
      }),
      { cookie: a.cookie },
    );
    expect(adminPreview.status).toBe(200);
    expect(
      adminPreview.json.data.broadsheet.rows.map((r: { name: string; total: number; position: number; grade: string }) => [
        r.name,
        r.total,
        r.position,
        r.grade,
      ]),
    ).toEqual([
      ["Zainab Bello", 90, 1, "A"],
      [`${w.student.firstName} ${w.student.lastName}`, 65, 2, "C"],
    ]);

    // Class teacher cannot preview unpublished results (403)
    expect(
      (
        await api(
          BROADSHEET({
            branchId: home.id,
            sessionId: w.session.id,
            periodId: w.period.id,
            classArmId: w.arm.id,
            includeUnpublished: "true",
          }),
          { cookie: ct.cookie },
        )
      ).status,
    ).toBe(403);

    // Publish results
    const ids = (await db.result.findMany({ where: { subjectId: w.subject.id, periodId: w.period.id } })).map((r) => r.id);
    await api(TRANSITION, { method: "POST", cookie: a.cookie, body: { action: "submit", resultIds: ids } });
    await api(TRANSITION, { method: "POST", cookie: b.cookie, body: { action: "approve", resultIds: ids } });
    await api(TRANSITION, { method: "POST", cookie: b.cookie, body: { action: "publish", resultIds: ids } });

    // Class teacher sees published broadsheet by default (setting is ON by default)
    const ctOptions = await api(OPTIONS(home.id), { cookie: ct.cookie });
    expect(ctOptions.status).toBe(200);
    expect(ctOptions.json.data).toMatchObject({
      canIncludeUnpublished: false,
      disabledBySetting: false,
      arms: [{ id: w.arm.id }],
    });

    const ctSheet = await api(BROADSHEET({ branchId: home.id, sessionId: w.session.id, periodId: "ALL", classArmId: w.arm.id }), {
      cookie: ct.cookie,
    });
    expect(ctSheet.status).toBe(200);
    expect(ctSheet.json.data.broadsheet.bannerLabel).toBe("Completed All 1 Term");
    expect(
      ctSheet.json.data.broadsheet.rows.map((r: { total: number; average: number; position: number }) => [r.total, r.average, r.position]),
    ).toEqual([
      [90, 90, 1],
      [65, 65, 2],
    ]);

    // Other arm's class teacher is refused
    expect(
      (
        await api(BROADSHEET({ branchId: home.id, sessionId: w.session.id, periodId: w.period.id, classArmId: w.arm.id }), {
          cookie: otherCt.cookie,
        })
      ).status,
    ).toBe(403);

    // Turning setting off hides broadsheets from class teachers while admins keep access
    await api("/api/v1/settings/staff-permissions", {
      method: "PUT",
      cookie: a.cookie,
      body: { branchId: home.id, classTeacherViewBroadsheet: false },
    });
    const ctOptionsOff = await api(OPTIONS(home.id), { cookie: ct.cookie });
    expect(ctOptionsOff.json.data).toMatchObject({ disabledBySetting: true, arms: [] });
    expect(
      (
        await api(BROADSHEET({ branchId: home.id, sessionId: w.session.id, periodId: w.period.id, classArmId: w.arm.id }), {
          cookie: ct.cookie,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(BROADSHEET({ branchId: home.id, sessionId: w.session.id, periodId: w.period.id, classArmId: w.arm.id }), {
          cookie: a.cookie,
        })
      ).status,
    ).toBe(200);
  });
});
