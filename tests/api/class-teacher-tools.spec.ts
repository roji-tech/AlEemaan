import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0139 over real HTTP: who of the staff may read which pupil, what a class teacher may do (enter marks, add subjects, also from the catalogue) and the branch settings behind each,
// who may change those settings, assigning subject teachers per class or subject, and the guard on archiving an arm.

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
type World = Awaited<ReturnType<typeof resultsWorld>>;
/// A member of staff of the home branch with a record linked to their account.
const staffMember = async (role: Role = Role.TEACHING_STAFF, firstName = "Tola") => {
  const who = await asRole(role);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: who.user.id, category: "TEACHING", firstName, lastName: "Ade" },
  });
  return { ...who, record };
};
const classTeacherOf = async (w: World) => {
  const t = await staffMember();
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: t.record.id } });
  return t;
};
const subjectTeacherOf = async (w: World) => {
  const t = await staffMember(Role.TEACHING_STAFF, "Sade");
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: t.record.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  return t;
};
const set = (cookie: string, patch: Record<string, boolean>, branchId = home.id) =>
  api("/api/v1/settings/staff-permissions", { method: "PUT", cookie, body: { branchId, ...patch } });
const pupilIds = async (cookie: string, extra = "") => {
  const res = await api(`/api/v1/students?branchId=${home.id}${extra}`, { cookie });
  expect(res.status, res.text).toBe(200);
  return (res.json.data.students as { id: string }[]).map((s) => s.id).sort();
};

test.describe("which pupils staff may read", () => {
  test("their own classes only: class teacher and subject teacher see that arm, anyone else on the staff sees none; an administrator sees all", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const theirs = await resultsWorld(home.id, "their", true);
    const admin = await asRole(Role.ADMIN);
    const all = [mine.student.id, theirs.student.id].sort();
    expect(await pupilIds(admin.cookie)).toEqual(all);

    const stranger = await staffMember(Role.TEACHING_STAFF, "Nobody");
    const clerk = await asRole(Role.NON_TEACHING_STAFF);
    expect(await pupilIds(stranger.cookie)).toEqual([]);
    expect(await pupilIds(clerk.cookie)).toEqual([]);
    const klass = await classTeacherOf(mine);
    const subject = await subjectTeacherOf(theirs);
    expect(await pupilIds(klass.cookie)).toEqual([mine.student.id]);
    expect(await pupilIds(subject.cookie)).toEqual([theirs.student.id]);
    // no filter or search widens it
    expect(await pupilIds(klass.cookie, `&q=${theirs.student.lastName}`)).toEqual([]);
    expect(await pupilIds(klass.cookie, `&classGroupId=${theirs.group.id}`)).toEqual([]);
    expect(await pupilIds(klass.cookie, "&status=all")).toEqual([mine.student.id]);
  });

  test("one record, the report card, the ratings sheet, the attendance history, the roster and the search follow the same rule", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const theirs = await resultsWorld(home.id, "their", true);
    const t = await classTeacherOf(mine);
    const get = async (path: string) => (await api(path, { cookie: t.cookie })).status;
    const paths = (w: World, periodId: string) => [
      `/api/v1/students/${w.student.id}`,
      `/api/v1/students/${w.student.id}/report-card?periodId=${periodId}`,
      `/api/v1/students/${w.student.id}/report-traits?periodId=${periodId}`,
      `/api/v1/students/${w.student.id}/attendance`,
      `/api/v1/academics/arms/${w.arm.id}/roster?periodId=${periodId}`,
    ];
    for (const path of paths(mine, mine.period.id)) expect(await get(path), path).toBe(200);
    expect(await Promise.all(paths(theirs, theirs.period.id).map(get))).toEqual([404, 404, 404, 404, 403]);

    const found = async (q: string) => {
      const res = await api(`/api/v1/search?q=${encodeURIComponent(q)}`, { cookie: t.cookie });
      expect(res.status, res.text).toBe(200);
      return JSON.stringify(res.json.data);
    };
    expect(await found(mine.student.lastName)).toContain(mine.student.admissionNo);
    expect(await found(theirs.student.lastName)).not.toContain(theirs.student.admissionNo);
  });

  test("an older record that names the class and arm without linking them counts as theirs; the same names in another branch do not", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const t = await classTeacherOf(mine);
    const named = async (branchId: string, admissionNo: string, arm: string) => {
      const session =
        branchId === home.id
          ? mine.session
          : await db.academicSession.create({
              data: { branchId, label: "older/2027", startDate: new Date("2026-09-01"), endDate: new Date("2027-07-31"), status: "ACTIVE" },
            });
      const pupil = await db.studentRecord.create({
        data: { branchId, firstName: "Older", lastName: "Record", gender: "MALE", dateOfBirth: new Date("2012-01-01"), admissionNo },
      });
      await db.studentEnrollment.create({
        data: { branchId, studentId: pupil.id, sessionId: session.id, className: mine.group.name, arm },
      });
      return pupil;
    };
    const older = await named(home.id, "OLD/1", "A");
    await named(home.id, "OLD/2", "B"); // another arm of the class
    await named(other.id, "OLD/3", "A");
    expect(await pupilIds(t.cookie)).toEqual([mine.student.id, older.id].sort());
    expect((await api(`/api/v1/students/${older.id}`, { cookie: t.cookie })).status).toBe(200);
  });

  test("the setting opens the whole branch; only that branch's administrator or a superadmin changes it, and each change is audited", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const theirs = await resultsWorld(home.id, "their", true);
    const t = await classTeacherOf(mine);
    const theirAdmin = await asRole(Role.ADMIN, other.id);
    expect((await set(t.cookie, { viewAllPupils: true })).status).toBe(403);
    expect((await set(theirAdmin.cookie, { viewAllPupils: true })).status).toBe(403);
    expect((await api(`/api/v1/settings/staff-permissions?branchId=${home.id}`, { cookie: t.cookie })).status).toBe(403);
    expect(await db.settingValue.count({ where: { key: { startsWith: "staff." } } })).toBe(0);

    const admin = await asRole(Role.ADMIN);
    const before = await api(`/api/v1/settings/staff-permissions?branchId=${home.id}`, { cookie: admin.cookie });
    expect(before.json.data.permissions).toEqual({
      viewAllPupils: false,
      classTeacherEditPupils: true,
      classTeacherAddPupils: true,
      classTeacherChooseSubjects: true,
      classTeacherEnterMarks: false,
      classTeacherWriteRemarks: true,
      classTeacherViewBroadsheet: true,
      classTeacherBulkDownloadCards: true,
      classTeacherAddSubjects: true,
      classTeacherAddFromCatalogue: true,
      classTeacherSuggestGuardians: false, // task 0194: off until a branch turns it on
      emailAdminsOfPupilChanges: true,
    });
    const saved = await set(admin.cookie, { viewAllPupils: true });
    expect(saved.status, saved.text).toBe(200);
    expect(saved.json.data.changed).toEqual(["viewAllPupils"]);
    expect(await pupilIds(t.cookie)).toEqual([mine.student.id, theirs.student.id].sort());
    expect((await set(admin.cookie, { viewAllPupils: true })).json.data.changed).toEqual([]);
    expect(await db.settingAudit.count({ where: { settingKey: "staff.viewAllPupils" } })).toBe(1);
    expect(
      (await api("/api/v1/settings/staff-permissions", { method: "PUT", cookie: admin.cookie, body: { branchId: home.id } })).status,
    ).toBe(400);
  });
});

test.describe("what a class teacher may do", () => {
  const SHEETS = "/api/v1/academics/result-sheets";
  const sheet = (w: World, subjectId = w.subject.id) => ({
    periodId: w.period.id,
    classArmId: w.arm.id,
    subjectId,
    entries: [{ studentId: w.student.id, parts: { "Test 1": 15, "Test 2": 10 }, exam: 40 }],
  });
  const options = async (cookie: string) =>
    (await api(`${SHEETS}/options?branchId=${home.id}`, { cookie })).json.data as {
      pairs: { classArmId: string; subjectId: string }[];
      classTeacherOf: string[];
      classTeacherEnterMarks: boolean;
      viewableArmIds: string[] | null;
    };

  test("enter marks only while the setting is on, and only for their own arm", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const theirs = await resultsWorld(home.id, "their", true);
    const t = await classTeacherOf(mine);
    const admin = await asRole(Role.ADMIN);
    expect(await options(t.cookie)).toMatchObject({ pairs: [], classTeacherEnterMarks: false, viewableArmIds: [mine.arm.id] });
    expect((await options(t.cookie)).classTeacherOf).toHaveLength(1);
    expect((await api(SHEETS, { method: "PUT", cookie: t.cookie, body: sheet(mine) })).status).toBe(403);

    expect((await set(admin.cookie, { classTeacherEnterMarks: true })).status).toBe(200);
    expect((await options(t.cookie)).pairs.map((p) => [p.classArmId, p.subjectId])).toEqual([[mine.arm.id, mine.subject.id]]);
    const saved = await api(SHEETS, { method: "PUT", cookie: t.cookie, body: sheet(mine) });
    expect(saved.status, saved.text).toBe(200);
    expect((await api(SHEETS, { method: "PUT", cookie: t.cookie, body: sheet(theirs) })).status).toBe(403);

    expect((await set(admin.cookie, { classTeacherEnterMarks: false })).status).toBe(200);
    expect((await api(SHEETS, { method: "PUT", cookie: t.cookie, body: sheet(mine) })).status).toBe(403);
  });

  test("add the branch's subjects to their class by default, never to another class; the settings switch it off", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const theirs = await resultsWorld(home.id, "their", true);
    const t = await classTeacherOf(mine);
    const subjectOnly = await subjectTeacherOf(mine);
    const admin = await asRole(Role.ADMIN);
    const english = await db.subject.create({ data: { branchId: home.id, name: "English" } });
    const civic = await db.subject.create({ data: { branchId: home.id, name: "Civic" } });
    const foreign = await db.subject.create({ data: { branchId: other.id, name: "Elsewhere" } });
    const add = (who: { cookie: string }, armId: string, body: object) =>
      api(`/api/v1/academics/arms/${armId}/subjects`, { method: "POST", cookie: who.cookie, body });
    const offered = async () =>
      (await db.subjectOffering.findMany({ where: { classGroupId: mine.group.id }, select: { subjectId: true } })).map((o) => o.subjectId);

    expect((await add(subjectOnly, mine.arm.id, { subjectIds: [english.id] })).status).toBe(403);
    expect((await add(t, theirs.arm.id, { subjectIds: [english.id] })).status).toBe(403);
    expect((await add(t, mine.arm.id, { subjectIds: [english.id, foreign.id] })).status).toBe(409);
    expect(await offered()).toEqual([mine.subject.id]);
    const added = await add(t, mine.arm.id, { subjectIds: [english.id, mine.subject.id] });
    expect(added.status, added.text).toBe(200);
    expect(added.json.data.added).toBe(1); // the one it already had is left alone
    expect((await offered()).sort()).toEqual([mine.subject.id, english.id].sort());

    expect((await set(admin.cookie, { classTeacherAddSubjects: false })).status).toBe(200);
    expect((await add(t, mine.arm.id, { subjectIds: [civic.id] })).status).toBe(403);
    expect((await add(admin, mine.arm.id, { subjectIds: [civic.id] })).status).toBe(200);
    expect(await db.auditLog.count({ where: { action: "SUBJECT_OFFERINGS_ADDED" } })).toBe(2);
  });

  test("add from the school's catalogue, which gives the branch the subject once; its own setting switches that off", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const t = await classTeacherOf(mine);
    const admin = await asRole(Role.ADMIN);
    const french = await db.subjectCatalog.create({ data: { name: "French" } });
    const hausa = await db.subjectCatalog.create({ data: { name: "Hausa" } });
    const add = (catalogIds: string[]) =>
      api(`/api/v1/academics/arms/${mine.arm.id}/subjects`, { method: "POST", cookie: t.cookie, body: { catalogIds } });

    const first = await add([french.id]);
    expect(first.status, first.text).toBe(200);
    const made = await db.subject.findMany({ where: { branchId: home.id, catalogId: french.id } });
    expect(made).toHaveLength(1);
    expect(await db.subjectOffering.count({ where: { classGroupId: mine.group.id, subjectId: made[0].id } })).toBe(1);
    expect((await add([french.id])).json.data.added).toBe(0);
    expect(await db.subject.count({ where: { branchId: home.id, catalogId: french.id } })).toBe(1);
    expect((await add(["nothing"])).status).toBe(409);

    expect((await set(admin.cookie, { classTeacherAddFromCatalogue: false })).status).toBe(200);
    expect((await add([hausa.id])).status).toBe(403);
    expect(await db.subject.count({ where: { branchId: home.id, catalogId: hausa.id } })).toBe(0);
  });
});

test.describe("subject teachers by class or by subject, and archiving an arm", () => {
  test("an administrator reads who teaches what either way; a teacher is refused and another branch's administrator gets 404", async () => {
    const w = await resultsWorld(home.id, "mine");
    const t = await subjectTeacherOf(w);
    const admin = await asRole(Role.ADMIN);
    const theirAdmin = await asRole(Role.ADMIN, other.id);
    for (const path of [`/api/v1/academics/arms/${w.arm.id}/teachers`, `/api/v1/academics/subjects/${w.subject.id}/teachers`]) {
      const res = await api(path, { cookie: admin.cookie });
      expect(res.status, res.text).toBe(200);
      expect(res.json.data.rows).toHaveLength(1);
      expect(res.json.data.rows[0]).toMatchObject({ armId: w.arm.id, subjectId: w.subject.id });
      expect(res.json.data.rows[0].teachers.map((p: { staffId: string }) => p.staffId)).toEqual([t.record.id]);
      expect(res.json.data.staff.map((p: { id: string }) => p.id)).toContain(t.record.id);
      expect((await api(path, { cookie: t.cookie })).status).toBe(403);
      expect((await api(path, { cookie: theirAdmin.cookie })).status).toBe(404);
    }
  });

  test("an arm with pupils this session cannot be archived; an empty one can, and comes back", async () => {
    const w = await resultsWorld(home.id, "mine");
    const admin = await asRole(Role.ADMIN);
    const patch = (id: string, archived: boolean) =>
      api(`/api/v1/academics/arms/${id}`, { method: "PATCH", cookie: admin.cookie, body: { archived } });
    const full = await patch(w.arm.id, true);
    expect(full.status).toBe(409);
    expect(full.json.error.message).toContain("1 pupil is in this arm");
    const empty = await db.classArm.create({ data: { branchId: home.id, classGroupId: w.group.id, name: "B" } });
    expect((await patch(empty.id, true)).status).toBe(200);
    expect((await db.classArm.findUniqueOrThrow({ where: { id: empty.id } })).archivedAt).not.toBeNull();
    expect((await patch(empty.id, false)).status).toBe(200);
    expect((await db.classArm.findUniqueOrThrow({ where: { id: empty.id } })).archivedAt).toBeNull();
  });
});

/// A second arm "B" of the same class, with one pupil of its own.
const secondArm = async (w: World) => {
  const arm = await db.classArm.create({ data: { branchId: home.id, classGroupId: w.group.id, name: "B" } });
  const student = await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Bisi", lastName: "Otherarm", gender: "FEMALE", admissionNo: "ADM/B/1" },
  });
  await db.studentEnrollment.create({
    data: { branchId: home.id, studentId: student.id, sessionId: w.session.id, className: w.group.name, arm: "B", classArmId: arm.id },
  });
  return { arm, student };
};

test.describe("the register gives and takes only the pupils whose register a person keeps", () => {
  const today = new Date().toISOString().slice(0, 10);
  const ROUTES = ["/api/v1/attendance", "/api/v1/academics/attendance"];
  const read = (route: string, w: World, cookie: string, arm?: string) =>
    api(`${route}?branchId=${home.id}&className=${encodeURIComponent(w.group.name)}${arm ? `&arm=${arm}` : ""}&date=${today}`, { cookie });
  const ids = (res: Awaited<ReturnType<typeof api>>) => (res.json.data.students as { studentId: string }[]).map((s) => s.studentId);
  const mark = (route: string, cookie: string, studentIds: string[], classArmId?: string) =>
    api(route, {
      method: "POST",
      cookie,
      body: {
        branchId: home.id,
        date: today,
        ...(classArmId ? { classArmId } : {}),
        records: studentIds.map((studentId) => ({ studentId, status: "PRESENT" })),
      },
    });

  test("another arm, the class named without an arm, and a colleague with no arm at all", async () => {
    const w = await resultsWorld(home.id, "mine");
    const b = await secondArm(w);
    const t = await classTeacherOf(w);
    const stranger = await staffMember(Role.TEACHING_STAFF, "Nobody");
    const admin = await asRole(Role.ADMIN);
    for (const route of ROUTES) {
      expect(ids(await read(route, w, t.cookie, "A")), route).toEqual([w.student.id]);
      expect((await read(route, w, t.cookie, "B")).status, route).toBe(403);
      expect(ids(await read(route, w, t.cookie)), `${route} with no arm`).toEqual([w.student.id]);
      expect((await read(route, w, stranger.cookie)).status, route).toBe(403);
      expect(ids(await read(route, w, admin.cookie)).sort(), route).toEqual([w.student.id, b.student.id].sort());
    }
  });

  test("marking reaches only their own arm's pupils, whatever arm the request names", async () => {
    const w = await resultsWorld(home.id, "mine");
    const b = await secondArm(w);
    const t = await classTeacherOf(w);
    for (const route of ROUTES) {
      expect((await mark(route, t.cookie, [b.student.id])).status, route).toBe(403);
      expect((await mark(route, t.cookie, [w.student.id, b.student.id])).status, route).toBe(403);
    }
    expect((await mark("/api/v1/academics/attendance", t.cookie, [b.student.id], w.arm.id)).status).toBe(403);
    expect(await db.attendanceRecord.count()).toBe(0);
    const saved = await mark("/api/v1/academics/attendance", t.cookie, [w.student.id], w.arm.id);
    expect(saved.status, saved.text).toBe(200);
    expect(await db.attendanceRecord.count()).toBe(1);
  });
});

test.describe("coursework names only pupils the reader may see", () => {
  test("hand-ins of an assignment: an administrator, whoever set it and the pupils' teachers; another teacher sees none and cannot mark them", async () => {
    const w = await resultsWorld(home.id, "mine");
    const b = await secondArm(w);
    const outsider = await classTeacherOf(w); // class teacher of arm A, the work is arm B's
    const setter = await staffMember(Role.TEACHING_STAFF, "Setter");
    const subject = await staffMember(Role.TEACHING_STAFF, "Sade");
    await db.staffSubjectAssignment.create({
      data: { branchId: home.id, staffRecordId: subject.record.id, subjectId: w.subject.id, classArmId: b.arm.id },
    });
    const admin = await asRole(Role.ADMIN);
    const assignment = await db.assignment.create({
      data: {
        branchId: home.id,
        subjectId: w.subject.id,
        classGroupId: w.group.id,
        classArmId: b.arm.id,
        title: "Essay",
        status: "PUBLISHED",
        createdById: setter.record.id,
      },
    });
    const handIn = await db.assignmentSubmission.create({
      data: { branchId: home.id, assignmentId: assignment.id, studentId: b.student.id, status: "SUBMITTED" },
    });
    const one = `/api/v1/lms/assignments/${assignment.id}`;
    const list = (cookie: string) => api(`${one}/submissions?branchId=${home.id}`, { cookie });
    const grade = (cookie: string) =>
      api(`${one}/submissions/${handIn.id}/grade`, { method: "PATCH", cookie, body: { branchId: home.id, score: 50 } });

    const hidden = await list(outsider.cookie);
    expect(hidden.json.data).toEqual([]);
    expect(hidden.json.meta.hidden).toBe(1);
    expect(hidden.text).not.toContain("Otherarm");
    expect((await api(`${one}?branchId=${home.id}`, { cookie: outsider.cookie })).text).not.toContain("Otherarm");
    expect((await grade(outsider.cookie)).status).toBe(404);
    expect((await db.assignmentSubmission.findUniqueOrThrow({ where: { id: handIn.id } })).score).toBeNull();

    for (const who of [admin, setter, subject]) {
      expect((await list(who.cookie)).json.data).toHaveLength(1);
    }
    const marked = await grade(subject.cookie);
    expect(marked.status, marked.text).toBe(200);
  });
});

test.describe("the grading in use on the Results page", () => {
  test("a teacher is told about their own classes, an administrator about every class, another branch nothing", async () => {
    const mine = await resultsWorld(home.id, "mine");
    const theirs = await resultsWorld(home.id, "their", true);
    const t = await classTeacherOf(mine);
    const admin = await asRole(Role.ADMIN);
    const outsider = await asRole(Role.TEACHING_STAFF, other.id);
    const read = async (cookie: string) => api(`/api/v1/academics/result-sheets/grading?branchId=${home.id}`, { cookie });

    const own = (await read(t.cookie)).json.data.items as { isDefault: boolean; classes: string[]; scheme: { name: string } }[];
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ isDefault: true, classes: [mine.group.name + " A"], scheme: { name: mine.scheme.name } });

    const all = (await read(admin.cookie)).json.data.items as { isDefault: boolean; classes: string[]; scheme: { name: string } }[];
    expect(all.map((g) => g.scheme.name)).toEqual([mine.scheme.name, theirs.scheme.name]);
    expect(all[1].classes).toEqual([theirs.group.name]);
    expect((await read(outsider.cookie)).status).toBe(404);
  });
});

test.describe("the figures above the Results tabs (task 0140)", () => {
  const url = () => `/api/v1/academics/result-sheets/figures?branchId=${home.id}`;
  const figures = async (cookie: string) => (await api(url(), { cookie })).json.data.figures;

  test("count what each person may enter and read; the branch for its administrator; no class, nothing; another branch is not found", async () => {
    const w = await resultsWorld(home.id, "mine");
    // a second class of the same term, taught by nobody here
    const group = await db.classGroup.create({ data: { branchId: home.id, name: "JSS other" } });
    const arm = await db.classArm.create({ data: { branchId: home.id, classGroupId: group.id, name: "A" } });
    await db.subjectOffering.create({ data: { branchId: home.id, classGroupId: group.id, subjectId: w.subject.id } });
    const pupil = await db.studentRecord.create({
      data: {
        branchId: home.id,
        firstName: "Bola",
        lastName: "Other",
        gender: "MALE",
        dateOfBirth: new Date("2012-01-01"),
        admissionNo: "ADM/other/1",
      },
    });
    await db.studentEnrollment.create({
      data: { branchId: home.id, studentId: pupil.id, sessionId: w.session.id, className: group.name, arm: "A", classArmId: arm.id },
    });
    const teacher = await subjectTeacherOf(w);
    const idle = await staffMember(Role.TEACHING_STAFF, "Idle");
    const admin = await asRole(Role.ADMIN);
    const mark = (studentId: string, classArmId: string, status: "PUBLISHED" | "SUBMITTED") =>
      db.result.create({
        data: {
          branchId: home.id,
          studentId,
          subjectId: w.subject.id,
          periodId: w.period.id,
          classArmId,
          schemeId: w.scheme.id,
          scaleId: w.scale.id,
          componentScores: [{ name: "Test 1", max: 20, score: 15 }],
          examScore: 40,
          examMax: 60,
          caTotal: 25,
          total: 65,
          maxScore: 100,
          gradeLetter: "C",
          gradeRemark: "Credit",
          enteredByUserId: admin.user.id,
          status,
          // what the database requires of each status (Result_status_footprint, Result_token_iff_published)
          submittedAt: new Date(),
          submittedByUserId: admin.user.id,
          ...(status === "PUBLISHED"
            ? {
                approvedAt: new Date(),
                approvedByUserId: admin.user.id,
                publishedAt: new Date(),
                verificationToken: `figures-${studentId}`,
                verificationHash: `figures-${studentId}`,
              }
            : {}),
        },
      });
    await mark(w.student.id, w.arm.id, "PUBLISHED");
    await mark(pupil.id, arm.id, "SUBMITTED");

    expect(await figures(teacher.cookie)).toMatchObject({
      term: { label: "1st Term" },
      marks: { entered: 1, expected: 1, published: 1 },
      everyPair: false,
      stagesOf: "mine",
      stages: { submitted: 0, published: 1 },
      reports: { ready: 1, pupils: 1 },
    });
    expect(await figures(admin.cookie)).toMatchObject({
      marks: { entered: 2, expected: 2 },
      everyPair: true,
      stagesOf: "branch",
      stages: { submitted: 1, published: 1 },
      reports: { ready: 1, pupils: 2 },
    });
    expect(await figures(idle.cookie)).toMatchObject({ marks: null, stages: null, reports: null });

    const outsider = await asRole(Role.TEACHING_STAFF, other.id);
    expect((await api(url(), { cookie: outsider.cookie })).status).toBe(404);
    expect((await api(url())).status).toBe(401);
  });
});
