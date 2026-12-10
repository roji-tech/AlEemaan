import crypto from "node:crypto";
import { test, expect } from "@playwright/test";
import { EVERY_BRANCH } from "@/lib/auth/branch-access";
import { prisma } from "@/lib/db";
import { Role as R, BRANCH_NAMES, createUser, db, seedInstance } from "../support/db";
import { hashPassword } from "@/lib/auth/password";
import { acceptInvitation, createInvitation, previewInvitation, saveDraftIn, updateDraftInvitation } from "@/lib/invitations/service";
import { PresetRefused } from "@/lib/invitations/teaching";
import type { TeachingPreset } from "@/lib/invitations/teaching-rules";

// The classes and subjects an invitation presets, and the names the person gives when they accept (task 0172), against the real test database: what is checked when the invitation is made,
// what is given when it is accepted, what is skipped and recorded, and what an administrator can never smuggle in.

const run = crypto.randomBytes(3).toString("hex");
const email = (label: string) => `${label}-${crypto.randomBytes(3).toString("hex")}@preset.test`;
const strongHash = () => hashPassword("a-Strong-passphrase-2026");

let north: { id: string };
let south: { id: string };
let admin: { id: string };
// north: one class with two arms and two subjects it studies, one subject it does not study; south: its own class, arm and subject
let armA: string, armB: string, armC: string, armArchived: string;
let maths: string, english: string, art: string, southArm: string, southSubject: string, archivedSubject: string;

test.beforeAll(async () => {
  north = await seedInstance();
  south = await db.branch.findUniqueOrThrow({ where: { name: BRANCH_NAMES[1] } });
  admin = await createUser({ name: "Ada Admin", role: R.ADMIN });
  const group = await db.classGroup.create({ data: { branchId: north.id, name: `Preset ${run}` } });
  armA = (await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "A" } })).id;
  armB = (await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "B" } })).id;
  armC = (await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "C" } })).id;
  armArchived = (await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "Old", archivedAt: new Date() } }))
    .id;
  maths = (await db.subject.create({ data: { branchId: north.id, name: `Maths ${run}` } })).id;
  english = (await db.subject.create({ data: { branchId: north.id, name: `English ${run}` } })).id;
  art = (await db.subject.create({ data: { branchId: north.id, name: `Art ${run}` } })).id;
  archivedSubject = (await db.subject.create({ data: { branchId: north.id, name: `Gone ${run}`, archivedAt: new Date() } })).id;
  for (const subjectId of [maths, english, archivedSubject])
    await db.subjectOffering.create({ data: { branchId: north.id, classGroupId: group.id, subjectId } });
  const southGroup = await db.classGroup.create({ data: { branchId: south.id, name: `Preset south ${run}` } });
  southArm = (await db.classArm.create({ data: { branchId: south.id, classGroupId: southGroup.id, name: "A" } })).id;
  southSubject = (await db.subject.create({ data: { branchId: south.id, name: `Maths south ${run}` } })).id;
  await db.subjectOffering.create({ data: { branchId: south.id, classGroupId: southGroup.id, subjectId: southSubject } });
});

async function invite(to: string, teaching?: TeachingPreset, opts: { role?: R; branchId?: string } = {}) {
  const result = await createInvitation(
    admin.id,
    { email: to, role: opts.role ?? R.TEACHING_STAFF, branchId: opts.branchId ?? north.id, ...(teaching ? { teaching } : {}) },
    EVERY_BRANCH,
  );
  if (!result.ok) throw new Error(`invite failed: ${result.reason}`);
  return result;
}

const acceptNew = async (token: string, firstName = "Mary Ann", lastName = "Okafor") =>
  acceptInvitation({ token, viewerUserId: null, newAccount: { firstName, lastName, passwordHash: await strongHash() } });

const recordOf = async (userId: string, branchId = north.id) => db.staffRecord.findFirstOrThrow({ where: { userId, branchId } });
const userOf = (to: string) => db.user.findUniqueOrThrow({ where: { email: to } });

test.describe("making an invitation with a preset", () => {
  test("is stored on the invitation and shown as a summary; nothing is applied yet", async () => {
    const to = email("stored");
    const { invitation } = await invite(to, {
      arms: [
        { classArmId: armA, classTeacher: true, subjectIds: [maths, english] },
        { classArmId: armB, classTeacher: false, subjectIds: [maths] },
      ],
    });
    expect(invitation.teaching).toEqual({ classTeacherOf: 1, subjects: 3 });
    const row = await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(row.staff_info).toMatchObject({ arms: [{ classArmId: armA }, { classArmId: armB }] });
    expect(await db.staffSubjectAssignment.count({ where: { staffRecord: { email: to } } })).toBe(0);
    expect(await db.auditLog.findFirstOrThrow({ where: { action: "INVITATION_CREATED", targetId: invitation.id } })).toMatchObject({
      afterValue: { presetTeaching: { classTeacherOf: 1, subjects: 3 } },
    });
  });

  test("an invitation with no preset has none, as before", async () => {
    const { invitation } = await invite(email("plain"));
    expect(invitation.teaching).toBeNull();
    expect((await db.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).staff_info).toBeNull();
  });

  test("a class or subject that is not a live one of THIS branch, a subject the class does not study, and any role but teaching staff are refused, and nothing is written", async () => {
    const refusals: [string, TeachingPreset, { role?: R }?][] = [
      ["another branch's class", { arms: [{ classArmId: southArm, classTeacher: true, subjectIds: [] }] }],
      ["another branch's subject", { arms: [{ classArmId: armA, classTeacher: false, subjectIds: [southSubject] }] }],
      ["an archived class", { arms: [{ classArmId: armArchived, classTeacher: true, subjectIds: [] }] }],
      ["an archived subject", { arms: [{ classArmId: armA, classTeacher: false, subjectIds: [archivedSubject] }] }],
      ["a subject the class does not study", { arms: [{ classArmId: armA, classTeacher: false, subjectIds: [art] }] }],
      ["an unknown class", { arms: [{ classArmId: "nope", classTeacher: true, subjectIds: [] }] }],
      ["a non-teaching role", { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [] }] }, { role: R.NON_TEACHING_STAFF }],
      ["an administrator", { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [] }] }, { role: R.ADMIN }],
      ["a pupil", { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [] }] }, { role: R.STUDENT }],
    ];
    for (const [what, teaching, opts] of refusals) {
      const to = email("refused");
      await expect(invite(to, teaching, opts ?? {}), what).rejects.toBeInstanceOf(PresetRefused);
      expect(await db.invitation.count({ where: { email: to } }), `${what}: nothing written`).toBe(0);
      expect(await db.auditLog.count({ where: { action: "INVITATION_CREATED", afterValue: { path: ["email"], equals: to } } })).toBe(0);
    }
  });

  test("a branch administrator of ANOTHER branch cannot reach this branch's classes: the authority is asked first", async () => {
    const outsider = { superAdmin: false, branchIds: [south.id] };
    const result = await createInvitation(
      admin.id,
      {
        email: email("outsider"),
        role: R.TEACHING_STAFF,
        branchId: north.id,
        teaching: { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [] }] },
      },
      outsider,
    );
    expect(result).toEqual({ ok: false, reason: "OUT_OF_SCOPE" }); // not "the class does not exist": nothing about the branch is learnt
  });
});

test.describe("accepting an invitation with a preset", () => {
  test("gives the subjects and the class teacher to the new staff record, and the names the person typed to the account and the record; audits all of it", async () => {
    const to = email("gives");
    const { invitation, token } = await invite(to, {
      arms: [
        { classArmId: armA, classTeacher: true, subjectIds: [maths, english] },
        { classArmId: armB, classTeacher: false, subjectIds: [maths] },
      ],
    });
    const result = await acceptNew(token, "Mary Ann", "Okafor");
    expect(result).toMatchObject({
      ok: true,
      newAccount: true,
      teaching: { assignments: 3, classTeacherOf: 1, otherClassTeacherOf: 0, skipped: [] },
    });

    const user = await userOf(to);
    expect(user.name).toBe("Mary Ann Okafor");
    const record = await recordOf(user.id);
    expect(record).toMatchObject({ firstName: "Mary Ann", lastName: "Okafor", category: "TEACHING", email: to });
    const assigned = await db.staffSubjectAssignment.findMany({ where: { staffRecordId: record.id } });
    expect(assigned.map((a) => `${a.classArmId}:${a.subjectId}`).sort()).toEqual(
      [`${armA}:${maths}`, `${armA}:${english}`, `${armB}:${maths}`].sort(),
    );
    expect((await db.classArm.findUniqueOrThrow({ where: { id: armA } })).classTeacherId).toBe(record.id);
    expect((await db.classArm.findUniqueOrThrow({ where: { id: armB } })).classTeacherId).toBeNull(); // not asked to be its class teacher

    expect(await db.auditLog.count({ where: { action: "STAFF_ASSIGNED", actorUserId: user.id } })).toBe(3);
    expect(await db.auditLog.findFirstOrThrow({ where: { action: "CLASS_TEACHERS_SET", targetId: armA } })).toMatchObject({
      actorUserId: user.id,
      afterValue: { signer: record.id, byInvitation: invitation.id },
    });
    expect(await db.auditLog.findFirstOrThrow({ where: { action: "INVITATION_ACCEPTED", targetId: invitation.id } })).toMatchObject({
      afterValue: { teaching: { assignments: 3, classTeacherOf: 1 } },
    });
  });

  test("an arm that already has a class teacher who signs keeps them: the new teacher joins as one of the others", async () => {
    // (armC is used by this test alone)
    const holder = await db.staffRecord.create({
      data: { branchId: north.id, category: "TEACHING", firstName: "Hadiza", lastName: "Holder", email: email("holder") },
    });
    await db.classArm.update({ where: { id: armC }, data: { classTeacherId: holder.id } });
    const to = email("joins");
    const { token } = await invite(to, { arms: [{ classArmId: armC, classTeacher: true, subjectIds: [] }] });
    expect(await acceptNew(token)).toMatchObject({ ok: true, teaching: { classTeacherOf: 0, otherClassTeacherOf: 1 } });
    const record = await recordOf((await userOf(to)).id);
    expect((await db.classArm.findUniqueOrThrow({ where: { id: armC } })).classTeacherId).toBe(holder.id); // never replaced
    expect(await db.classArmCoTeacher.count({ where: { classArmId: armC, staffRecordId: record.id } })).toBe(1);
  });

  test("a class that already has the most class teachers a class may have is skipped, not failed", async () => {
    const group = await db.classGroup.create({ data: { branchId: north.id, name: `Full ${run}` } });
    const full = await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "Full" } });
    const records = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        db.staffRecord.create({
          data: { branchId: north.id, category: "TEACHING", firstName: `T${i}`, lastName: "Full", email: email(`full${i}`) },
        }),
      ),
    );
    await db.classArm.update({ where: { id: full.id }, data: { classTeacherId: records[0].id } });
    await db.classArmCoTeacher.createMany({
      data: records.slice(1).map((r) => ({ branchId: north.id, classArmId: full.id, staffRecordId: r.id })),
    });
    const to = email("late");
    const { token } = await invite(to, { arms: [{ classArmId: full.id, classTeacher: true, subjectIds: [] }] });
    const result = await acceptNew(token);
    expect(result).toMatchObject({ ok: true, teaching: { classTeacherOf: 0, otherClassTeacherOf: 0 } });
    if (result.ok) expect(result.teaching?.skipped).toEqual([{ classArmId: full.id, why: "the class already has 10 class teachers" }]);
    expect(await db.membership.count({ where: { user: { email: to } } })).toBe(1); // the person still joined
  });

  test("a line that is no longer valid when the link is used is skipped and recorded: the person still joins", async () => {
    const group = await db.classGroup.create({ data: { branchId: north.id, name: `Stale ${run}` } });
    const stale = await db.classArm.create({ data: { branchId: north.id, classGroupId: group.id, name: "S" } });
    const subject = await db.subject.create({ data: { branchId: north.id, name: `Stale subject ${run}` } });
    const offering = await db.subjectOffering.create({ data: { branchId: north.id, classGroupId: group.id, subjectId: subject.id } });
    const to = email("stale");
    const { invitation, token } = await invite(to, {
      arms: [
        { classArmId: stale.id, classTeacher: true, subjectIds: [subject.id] },
        { classArmId: armB, classTeacher: false, subjectIds: [maths] },
      ],
    });
    // After the invitation was made: the class is archived and its subject is no longer studied.
    await db.classArm.update({ where: { id: stale.id }, data: { archivedAt: new Date() } });
    await db.subjectOffering.delete({ where: { id: offering.id } });
    const result = await acceptNew(token);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.teaching).toMatchObject({ assignments: 1, classTeacherOf: 0 }); // only the valid line (armB maths) was given
    expect(result.teaching?.skipped.map((s) => s.classArmId)).toEqual([stale.id, stale.id]);
    expect(await db.staffSubjectAssignment.count({ where: { classArmId: stale.id } })).toBe(0);
    expect((await db.classArm.findUniqueOrThrow({ where: { id: stale.id } })).classTeacherId).toBeNull();
    expect(await db.auditLog.findFirstOrThrow({ where: { action: "INVITATION_ACCEPTED", targetId: invitation.id } })).toMatchObject({
      afterValue: { teaching: { skipped: [{ classArmId: stale.id }, { classArmId: stale.id }] } },
    });
  });

  test("a stored value that has been tampered with is ignored: the person joins and nothing is given", async () => {
    const to = email("tampered");
    const { invitation, token } = await invite(to);
    await db.invitation.update({
      where: { id: invitation.id },
      data: { staff_info: { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [], extra: "x" }] } },
    });
    expect(await acceptNew(token)).toEqual({ ok: true, userId: expect.any(String), newAccount: true });
    expect(await db.staffSubjectAssignment.count({ where: { staffRecord: { userId: (await userOf(to)).id } } })).toBe(0);
  });

  test("a preset on an invitation whose role is not teaching staff is never applied (a row written around the rules)", async () => {
    const to = email("nonteaching");
    const { invitation, token } = await invite(to, undefined, { role: R.NON_TEACHING_STAFF });
    await db.invitation.update({
      where: { id: invitation.id },
      data: { staff_info: { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [maths] }] } },
    });
    const result = await acceptNew(token);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.teaching).toBeUndefined();
    const record = await recordOf((await userOf(to)).id);
    expect(await db.staffSubjectAssignment.count({ where: { staffRecordId: record.id } })).toBe(0);
  });

  test("a person who already has an account is not asked for names and is not renamed, and still gets the preset", async () => {
    const existing = await createUser({ name: "Existing Person", role: R.TEACHING_STAFF }); // (a member of the first branch; joining the south one)
    const { token } = await invite(
      existing.email,
      { arms: [{ classArmId: southArm, classTeacher: true, subjectIds: [southSubject] }] },
      { branchId: south.id },
    );
    const result = await acceptInvitation({ token, viewerUserId: existing.id });
    expect(result).toMatchObject({ ok: true, newAccount: false, teaching: { assignments: 1, classTeacherOf: 1 } });
    expect((await db.user.findUniqueOrThrow({ where: { id: existing.id } })).name).toBe("Existing Person");
    const record = await recordOf(existing.id, south.id);
    expect(record).toMatchObject({ firstName: "Existing", lastName: "Person" }); // made from the account's name, as before
    expect((await db.classArm.findUniqueOrThrow({ where: { id: southArm } })).classTeacherId).toBe(record.id);
  });
});

test.describe("the names the person gives when they accept", () => {
  test("replace the first and last name on the record the invitation was sent from; the title, the middle name and the rest stay", async () => {
    const to = email("fromrecord");
    const record = await db.staffRecord.create({
      data: {
        branchId: north.id,
        category: "TEACHING",
        title: "Mrs",
        firstName: "Amina",
        middleName: "Bola",
        lastName: "Yusufu",
        email: to,
        phone: "08000000000",
      },
    });
    const { invitation, token } = await invite(to);
    await db.invitation.update({ where: { id: invitation.id }, data: { staffRecordId: record.id } });

    // The page offers the record's names as the starting point, to a person with no account who is not signed in.
    expect(await previewInvitation(token)).toMatchObject({ prefill: { firstName: "Amina", lastName: "Yusufu" } });

    expect(await acceptNew(token, "Amina", "Yusuf")).toMatchObject({ ok: true });
    const after = await db.staffRecord.findUniqueOrThrow({ where: { id: record.id } });
    expect(after).toMatchObject({
      firstName: "Amina",
      lastName: "Yusuf",
      title: "Mrs",
      middleName: "Bola",
      phone: "08000000000",
      userId: (await userOf(to)).id,
    });
    expect(await db.auditLog.findFirstOrThrow({ where: { action: "STAFF_UPDATED", targetId: record.id } })).toMatchObject({
      beforeValue: { firstName: "Amina", lastName: "Yusufu" },
      afterValue: { changed: ["firstName", "lastName"], lastName: "Yusuf", byInvitation: invitation.id },
    });
  });

  test("replace the names on an unlinked record that holds the same e-mail (linked on accepting)", async () => {
    const to = email("byemail");
    const record = await db.staffRecord.create({
      data: { branchId: north.id, category: "TEACHING", firstName: "Old", lastName: "Typo", email: to },
    });
    const { token } = await invite(to);
    expect(await acceptNew(token, "Correct", "Spelling")).toMatchObject({ ok: true });
    expect(await db.staffRecord.findUniqueOrThrow({ where: { id: record.id } })).toMatchObject({
      firstName: "Correct",
      lastName: "Spelling",
      userId: (await userOf(to)).id,
    });
  });

  test("a record made for the person gets the names as typed, not the account's name split in two", async () => {
    const to = email("made");
    const { token } = await invite(to);
    await acceptNew(token, "Mary Ann", "Okafor Bello");
    expect(await recordOf((await userOf(to)).id)).toMatchObject({ firstName: "Mary Ann", lastName: "Okafor Bello" });
  });

  test("a record that already has the same names is left alone (no audit entry for nothing)", async () => {
    const to = email("same");
    const record = await db.staffRecord.create({
      data: { branchId: north.id, category: "TEACHING", firstName: "Same", lastName: "Names", email: to },
    });
    const { token } = await invite(to);
    await acceptNew(token, "Same", "Names");
    expect(await db.auditLog.count({ where: { action: "STAFF_UPDATED", targetId: record.id } })).toBe(0);
  });

  test("the preview offers no names to anyone but a person with no account who is not signed in; a typed-in invitation has none to offer", async () => {
    const to = email("noprefill");
    const { token } = await invite(to);
    expect(await previewInvitation(token)).toMatchObject({ prefill: null });
    const someone = await createUser({ role: R.TEACHING_STAFF });
    expect(await previewInvitation(token, someone.id)).toMatchObject({ prefill: null });
  });

  test("an invitation to someone who already has an account does not offer names either (a record's names are not shown to the link holder)", async () => {
    const existing = await createUser({ name: "Has Account", role: R.TEACHING_STAFF });
    const record = await db.staffRecord.create({
      data: { branchId: south.id, category: "TEACHING", firstName: "Has", lastName: "Account", email: existing.email },
    });
    const { invitation, token } = await invite(existing.email, undefined, { branchId: south.id });
    await db.invitation.update({ where: { id: invitation.id }, data: { staffRecordId: record.id } });
    expect(await previewInvitation(token)).toMatchObject({ accountExists: true, prefill: null });
  });
});

test.describe("drafts", () => {
  const asDraft = (to: string, teaching?: TeachingPreset, role: R = R.TEACHING_STAFF) =>
    prisma.$transaction((tx) =>
      saveDraftIn(tx, admin.id, { email: to, role, branchId: north.id, ...(teaching ? { teaching } : {}) }, EVERY_BRANCH),
    );

  test("a draft keeps its preset; saving it again replaces what it held; a refused preset writes no draft", async () => {
    const to = email("draft");
    const first = await asDraft(to, { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [maths] }] });
    expect(first).toMatchObject({ ok: true, created: true, invitation: { status: "draft", teaching: { classTeacherOf: 1, subjects: 1 } } });
    const again = await asDraft(to, { arms: [{ classArmId: armB, classTeacher: false, subjectIds: [english] }] });
    expect(again).toMatchObject({ ok: true, created: false, invitation: { teaching: { classTeacherOf: 0, subjects: 1 } } });
    const plain = await asDraft(to);
    expect(plain).toMatchObject({ ok: true, created: false, invitation: { teaching: null } });
    expect(await db.invitation.count({ where: { email: to } })).toBe(1);

    const refused = email("draftrefused");
    await expect(asDraft(refused, { arms: [{ classArmId: southArm, classTeacher: true, subjectIds: [] }] })).rejects.toBeInstanceOf(
      PresetRefused,
    );
    expect(await db.invitation.count({ where: { email: refused } })).toBe(0);
  });

  test("a draft made into another role loses its preset", async () => {
    const to = email("draftrole");
    const saved = await asDraft(to, { arms: [{ classArmId: armA, classTeacher: true, subjectIds: [] }] });
    if (!saved.ok) throw new Error("draft failed");
    const changed = await updateDraftInvitation(admin.id, saved.invitation.id, { role: R.NON_TEACHING_STAFF }, EVERY_BRANCH);
    expect(changed).toMatchObject({ ok: true, invitation: { role: "NON_TEACHING_STAFF", teaching: null } });
    expect((await db.invitation.findUniqueOrThrow({ where: { id: saved.invitation.id } })).staff_info).toBeNull();
  });
});
