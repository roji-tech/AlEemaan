import "../support/env";
import crypto from "node:crypto";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance, type TestUser } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { tokenFrom, waitForMail } from "../support/outbox";

// The classes and subjects an invitation presets, and the two names of the accept page, over real HTTP (task 0172): who may set a preset, what is refused and how, what the list may say, and what
// accepting does. The service itself is covered in tests/integration/invitation-teaching.spec.ts.

const INVITATIONS = "/api/v1/invitations";
const FRESH = "a-fresh-unseen-passphrase-3";
const unique = (label: string) => `${label}-${crypto.randomBytes(3).toString("hex")}@preset.test`;

let branches: { id: string; name: string }[];
let superAdminCookie: string;
let branchAdminCookie: string; // administers the FIRST branch only
let teacherCookie: string;
let armA: string, armB: string, armOther: string, armArchived: string;
let maths: string, english: string, art: string, mathsOther: string;

async function cookieFor(user: TestUser) {
  const res = await loginAs(user);
  expect(res.status).toBe(200);
  return cookieHeader(res.token!);
}

test.beforeAll(async () => {
  await resetDatabase();
  await seedInstance();
  branches = await db.branch.findMany({ orderBy: { createdAt: "asc" } });
  superAdminCookie = await cookieFor(await createUser({ name: "Ada Admin", role: Role.ADMIN }));
  branchAdminCookie = await cookieFor(await createUser({ name: "Bola Branch", role: Role.ADMIN, superAdmin: false }));
  teacherCookie = await cookieFor(await createUser({ name: "Tola Teacher", role: Role.TEACHING_STAFF }));

  const group = await db.classGroup.create({ data: { branchId: branches[0].id, name: "Primary 4" } });
  armA = (await db.classArm.create({ data: { branchId: branches[0].id, classGroupId: group.id, name: "A" } })).id;
  armB = (await db.classArm.create({ data: { branchId: branches[0].id, classGroupId: group.id, name: "B" } })).id;
  armArchived = (
    await db.classArm.create({ data: { branchId: branches[0].id, classGroupId: group.id, name: "Old", archivedAt: new Date() } })
  ).id;
  maths = (await db.subject.create({ data: { branchId: branches[0].id, name: "Mathematics" } })).id;
  english = (await db.subject.create({ data: { branchId: branches[0].id, name: "English Language" } })).id;
  art = (await db.subject.create({ data: { branchId: branches[0].id, name: "Art" } })).id;
  for (const subjectId of [maths, english])
    await db.subjectOffering.create({ data: { branchId: branches[0].id, classGroupId: group.id, subjectId } });
  const other = await db.classGroup.create({ data: { branchId: branches[1].id, name: "Primary 4" } });
  armOther = (await db.classArm.create({ data: { branchId: branches[1].id, classGroupId: other.id, name: "A" } })).id;
  mathsOther = (await db.subject.create({ data: { branchId: branches[1].id, name: "Mathematics" } })).id;
  await db.subjectOffering.create({ data: { branchId: branches[1].id, classGroupId: other.id, subjectId: mathsOther } });
});

const invite = (cookie: string, body: Record<string, unknown>) => api(INVITATIONS, { method: "POST", cookie, body });
const preset = (arms: { classArmId: string; classTeacher: boolean; subjectIds: string[] }[]) => ({ arms });

test.describe("POST /invitations with a preset", () => {
  test("201; the invitation and the list carry only a summary; the classes themselves are never returned; the stored value is the preset", async () => {
    const to = unique("stored");
    const res = await invite(superAdminCookie, {
      email: to,
      role: "TEACHING_STAFF",
      branchId: branches[0].id,
      teaching: preset([{ classArmId: armA, classTeacher: true, subjectIds: [maths, english] }]),
    });
    expect(res.status).toBe(201);
    expect(res.json.data.invitation.teaching).toEqual({ classTeacherOf: 1, subjects: 2 });
    expect(res.text).not.toContain(armA);
    expect(res.text).not.toContain("staff_info");
    const list = await api(INVITATIONS, { cookie: superAdminCookie });
    const listed = list.json.data.invitations.find((i: { email: string }) => i.email === to);
    expect(listed.teaching).toEqual({ classTeacherOf: 1, subjects: 2 });
    expect(list.text).not.toContain(armA);
    expect(list.text).not.toContain("staff_info");
    expect((await db.invitation.findFirstOrThrow({ where: { email: to } })).staff_info).toEqual(
      preset([{ classArmId: armA, classTeacher: true, subjectIds: [maths, english] }]),
    );
  });

  test("400 on body.teaching, and nothing written, for a class or subject of another branch, an archived class, a subject the class does not study, and a role that is not teaching staff", async () => {
    const cases: [string, Record<string, unknown>][] = [
      [
        "another branch's class",
        { role: "TEACHING_STAFF", teaching: preset([{ classArmId: armOther, classTeacher: true, subjectIds: [] }]) },
      ],
      [
        "another branch's subject",
        { role: "TEACHING_STAFF", teaching: preset([{ classArmId: armA, classTeacher: false, subjectIds: [mathsOther] }]) },
      ],
      [
        "an archived class",
        { role: "TEACHING_STAFF", teaching: preset([{ classArmId: armArchived, classTeacher: true, subjectIds: [] }]) },
      ],
      [
        "a subject the class does not study",
        { role: "TEACHING_STAFF", teaching: preset([{ classArmId: armA, classTeacher: false, subjectIds: [art] }]) },
      ],
      ["a parent", { role: "PARENT", teaching: preset([{ classArmId: armA, classTeacher: true, subjectIds: [] }]) }],
      ["an administrator", { role: "ADMIN", teaching: preset([{ classArmId: armA, classTeacher: true, subjectIds: [] }]) }],
    ];
    for (const [what, extra] of cases) {
      const to = unique("refused");
      const res = await invite(superAdminCookie, { email: to, branchId: branches[0].id, ...extra });
      expect(res.status, what).toBe(400);
      expect(res.json.error.code, what).toBe("VALIDATION");
      expect(res.json.error.details, what).toEqual([{ path: "body.teaching", message: expect.any(String) }]);
      expect(await db.invitation.count({ where: { email: to } }), `${what}: nothing written`).toBe(0);
    }
  });

  test("400 when the preset is damaged, has a key that is not named, or goes with several branches", async () => {
    const base = { email: unique("shape"), role: "TEACHING_STAFF" };
    const arm = { classArmId: armA, classTeacher: true, subjectIds: [] as string[] };
    expect((await invite(superAdminCookie, { ...base, branchId: branches[0].id, teaching: { arms: [] } })).status).toBe(400);
    expect(
      (await invite(superAdminCookie, { ...base, branchId: branches[0].id, teaching: { arms: [{ ...arm, branchId: branches[1].id }] } }))
        .status,
    ).toBe(400);
    expect((await invite(superAdminCookie, { ...base, branchId: branches[0].id, teaching: { arms: [arm, arm] } })).status).toBe(400);
    const several = await invite(superAdminCookie, { ...base, branchIds: [branches[0].id, branches[1].id], teaching: { arms: [arm] } });
    expect(several.status).toBe(400);
    expect(await db.invitation.count({ where: { email: base.email } })).toBe(0);
  });

  test("only an administrator may set one (403 for a teacher); a branch administrator reaches only their own branch's classes, and is refused for another branch before any class is looked at", async () => {
    const arms = preset([{ classArmId: armA, classTeacher: true, subjectIds: [] }]);
    const asTeacher = await invite(teacherCookie, { email: unique("t"), role: "TEACHING_STAFF", branchId: branches[0].id, teaching: arms });
    expect(asTeacher.status).toBe(403);
    // the branch administrator, for their own branch: fine; naming another branch's class: 400; inviting to another branch: 403 whatever the preset says
    expect(
      (await invite(branchAdminCookie, { email: unique("own"), role: "TEACHING_STAFF", branchId: branches[0].id, teaching: arms })).status,
    ).toBe(201);
    const foreignClass = await invite(branchAdminCookie, {
      email: unique("foreign"),
      role: "TEACHING_STAFF",
      branchId: branches[0].id,
      teaching: preset([{ classArmId: armOther, classTeacher: true, subjectIds: [] }]),
    });
    expect(foreignClass.status).toBe(400);
    const otherBranch = await invite(branchAdminCookie, {
      email: unique("elsewhere"),
      role: "TEACHING_STAFF",
      branchId: branches[1].id,
      teaching: preset([{ classArmId: armOther, classTeacher: true, subjectIds: [] }]),
    });
    expect(otherBranch.status).toBe(403);
    expect(otherBranch.json.error.code).toBe("FORBIDDEN");
  });

  test("a draft keeps the preset; sending the draft and accepting it applies it", async () => {
    const to = unique("draft");
    const draft = await invite(superAdminCookie, {
      email: to,
      role: "TEACHING_STAFF",
      branchId: branches[0].id,
      draft: true,
      teaching: preset([{ classArmId: armB, classTeacher: true, subjectIds: [english] }]),
    });
    expect(draft.status).toBe(201);
    expect(draft.json.data.invitation).toMatchObject({ status: "draft", teaching: { classTeacherOf: 1, subjects: 1 } });
    const sent = await api(`${INVITATIONS}/${draft.json.data.invitation.id}/send`, { method: "POST", cookie: superAdminCookie });
    expect(sent.status).toBe(200);
    const token = tokenFrom((await waitForMail(to))[0]);
    const accepted = await api(`${INVITATIONS}/accept`, { body: { token, firstName: "Draft", lastName: "Teacher", password: FRESH } });
    expect(accepted.status).toBe(200);
    const record = await db.staffRecord.findFirstOrThrow({ where: { email: to } });
    expect(await db.staffSubjectAssignment.count({ where: { staffRecordId: record.id, classArmId: armB, subjectId: english } })).toBe(1);
    expect((await db.classArm.findUniqueOrThrow({ where: { id: armB } })).classTeacherId).toBe(record.id);
  });
});

test.describe("the accept page's two names", () => {
  test("a new account needs a first and a last name: each is explained in its own field before the link is spent; the old single `name` is not enough", async () => {
    const to = unique("names");
    const res = await invite(superAdminCookie, { email: to, role: "TEACHING_STAFF", branchId: branches[0].id });
    expect(res.status).toBe(201);
    const token = tokenFrom((await waitForMail(to))[0]);
    const legacy = await api(`${INVITATIONS}/accept`, { body: { token, name: "Mary Okafor", password: FRESH } });
    expect(legacy.status).toBe(400);
    expect(legacy.json.error.details).toEqual([
      { path: "body.firstName", message: "Enter your first name." },
      { path: "body.lastName", message: "Enter your last name." },
    ]);
    const tooLong = await api(`${INVITATIONS}/accept`, { body: { token, firstName: "a".repeat(41), lastName: "Okafor", password: FRESH } });
    expect(tooLong.json.error.details).toEqual([{ path: "body.firstName", message: "Use at most 40 characters." }]);
    expect(await db.user.count({ where: { email: to } })).toBe(0);
    expect((await db.invitation.findFirstOrThrow({ where: { email: to } })).acceptedAt).toBeNull(); // the link is unspent

    const ok = await api(`${INVITATIONS}/accept`, { body: { token, firstName: "  Mary   Ann ", lastName: " Okafor ", password: FRESH } });
    expect(ok.status).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { email: to } })).name).toBe("Mary Ann Okafor");
    expect(await db.staffRecord.findFirstOrThrow({ where: { email: to } })).toMatchObject({ firstName: "Mary Ann", lastName: "Okafor" });
  });

  test("the preview starts the boxes with the record's names, for a person with no account who is not signed in, and for nobody else", async () => {
    const to = unique("prefill");
    const record = await db.staffRecord.create({
      data: { branchId: branches[0].id, category: "TEACHING", firstName: "Amina", lastName: "Yusufu", email: to },
    });
    const res = await invite(superAdminCookie, { email: to, role: "TEACHING_STAFF", branchId: branches[0].id });
    await db.invitation.update({ where: { id: res.json.data.invitation.id }, data: { staffRecordId: record.id } });
    const token = tokenFrom((await waitForMail(to))[0]);
    const anonymous = await api(`${INVITATIONS}/preview`, { body: { token } });
    expect(anonymous.json.data.prefill).toEqual({ firstName: "Amina", lastName: "Yusufu" });
    expect(anonymous.text).not.toContain(to); // the address is still masked
    const signedInAsSomeoneElse = await api(`${INVITATIONS}/preview`, { body: { token }, cookie: teacherCookie });
    expect(signedInAsSomeoneElse.json.data.prefill).toBeNull();

    const plain = unique("plain");
    await invite(superAdminCookie, { email: plain, role: "TEACHING_STAFF", branchId: branches[0].id });
    const typedIn = await api(`${INVITATIONS}/preview`, { body: { token: tokenFrom((await waitForMail(plain))[0]) } });
    expect(typedIn.json.data.prefill).toBeNull();
  });
});
