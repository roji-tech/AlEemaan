import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0194 over real HTTP: a class teacher suggests a guardian for pupils of their own class, an administrator approves, and nothing is linked before that. The switch is off unless an
// administrator turns it on; a teacher finds an existing guardian by name only and sees the last 4 digits of the phone; every pupil must be the caller's; the limits; the decision is
// all or nothing and cannot be made twice.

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
  const user = await createUser({ role: undefined, superAdmin });
  await db.membership.create({ data: { userId: user.id, branchId, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
const staff = async (branchId = home.id) => {
  const who = await asRole(Role.TEACHING_STAFF, branchId);
  const record = await db.staffRecord.create({
    data: { branchId, userId: who.user.id, category: "TEACHING", title: "Mrs", firstName: "Tola", lastName: "Ade" },
  });
  return { ...who, record };
};
const allow = (cookie: string, on: boolean) =>
  api("/api/v1/settings/staff-permissions", { method: "PUT", cookie, body: { branchId: home.id, classTeacherSuggestGuardians: on } });

/// A class with two pupils (Amina and Bola), its class teacher, and an administrator of the branch who has turned the switch ON.
async function world() {
  const w = await resultsWorld(home.id);
  const bola = await db.studentRecord.create({
    data: { branchId: home.id, firstName: "Bola", lastName: "Yusuf", gender: "MALE", admissionNo: "ADM/B/2" },
  });
  await db.studentEnrollment.create({
    data: { branchId: home.id, studentId: bola.id, sessionId: w.session.id, className: w.group.name, arm: "A", classArmId: w.arm.id },
  });
  const teacher = await staff();
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: teacher.record.id } });
  const admin = await asRole(Role.ADMIN);
  expect((await allow(admin.cookie, true)).status).toBe(200);
  return { w, amina: w.student, bola, teacher, admin };
}

/// A guardian of this branch (a pupil of the branch is their child), found by name.
async function guardianHere(name: string, phone: string | null, email: string | null = null, branchId = home.id) {
  const kid = await db.studentRecord.create({
    data: {
      branchId,
      firstName: "Sibling",
      lastName: name.split(" ").at(-1)!,
      gender: "MALE",
      admissionNo: `K/${Math.random().toString(36).slice(2, 8)}`,
    },
  });
  const key = phone ? phone.replace(/\D/g, "").replace(/^0+/, "") : null;
  const guardian = await db.guardian.create({ data: { name, phone, phoneKey: key, email } });
  await db.studentGuardian.create({ data: { studentId: kid.id, branchId, guardianId: guardian.id, isMain: true } });
  return { guardian, kid };
}

const suggest = (cookie: string, body: Record<string, unknown>) => api("/api/v1/guardian-suggestions", { method: "POST", cookie, body });
const decide = (cookie: string, id: string, body: Record<string, unknown>) =>
  api(`/api/v1/guardian-suggestions/${id}/decision`, { method: "POST", cookie, body });
const search = (cookie: string, q: string, branchId = home.id) =>
  api(`/api/v1/guardian-suggestions/guardians?branchId=${branchId}&q=${encodeURIComponent(q)}`, { cookie });
const review = (cookie: string, status = "waiting") => api(`/api/v1/guardian-suggestions?as=review&status=${status}`, { cookie });
const mine = (cookie: string) => api("/api/v1/guardian-suggestions?as=mine", { cookie });
const NEW = { name: "Hajiya Zainab Bello", phone: "0803 111 2222", email: "zainab@example.com" };

test("a teacher suggests a new guardian for two pupils; nothing is linked until an administrator approves, and then all of it is", async () => {
  const { amina, bola, teacher, admin } = await world();
  const sent = await suggest(teacher.cookie, {
    ...NEW,
    note: "Met at the gate",
    pupils: [
      { studentId: amina.id, relationship: "MOTHER" },
      { studentId: bola.id, relationship: "OTHER", relationshipNote: "Aunt" },
    ],
  });
  expect(sent.status, sent.text).toBe(201);
  const id = sent.json.data.id as string;

  // Waiting: nothing exists yet.
  expect(await db.guardian.count()).toBe(0);
  expect(await db.studentGuardian.count()).toBe(0);
  const row = await db.guardianSuggestion.findUniqueOrThrow({ where: { id }, include: { pupils: true } });
  expect([row.status, row.branchId, row.requestedById, row.phone, row.pupils.length]).toEqual([
    "PENDING",
    home.id,
    teacher.user.id,
    "08031112222",
    2,
  ]);
  const logged = await db.auditLog.findFirstOrThrow({ where: { action: "GUARDIAN_SUGGESTED", targetId: id } });
  expect(logged.actorUserId).toBe(teacher.user.id);
  expect(JSON.stringify(logged.afterValue)).not.toContain("0803");

  // The administrator sees it whole, and is told in the bell.
  const queue = await review(admin.cookie);
  expect(queue.status, queue.text).toBe(200);
  const card = (
    queue.json.data.suggestions as {
      id: string;
      guardian: Record<string, unknown>;
      requestedBy: string;
      pupils: { name: string; relationship: string }[];
    }[]
  )[0];
  expect([card.id, card.guardian.name, card.guardian.phone, card.guardian.email, card.guardian.isNew, card.requestedBy]).toEqual([
    id,
    "Hajiya Zainab Bello",
    "08031112222",
    "zainab@example.com",
    true,
    "Mrs Tola Ade",
  ]);
  expect(card.pupils.map((p) => [p.name, p.relationship]).sort()).toEqual([
    [`${amina.firstName} ${amina.lastName}`, "MOTHER"],
    ["Bola Yusuf", "OTHER"],
  ]);
  const bell = await api("/api/v1/notifications", { cookie: admin.cookie });
  const notice = (bell.json.data.items as { kind: string; pupils: number | null; actor: string }[]).find(
    (n) => n.kind === "GUARDIAN_SUGGESTED",
  );
  expect([notice?.pupils, notice?.actor]).toEqual([2, "Mrs Tola Ade"]);
  expect(JSON.stringify(await db.staffNotification.findMany({ select: { detail: true } }))).not.toContain("0803");

  const approved = await decide(admin.cookie, id, { decision: "approve" });
  expect(approved.status, approved.text).toBe(200);
  expect([approved.json.data.status, approved.json.data.added]).toEqual(["APPROVED", 2]);
  const guardian = await db.guardian.findFirstOrThrow({ where: { name: "Hajiya Zainab Bello" } });
  expect([guardian.phone, guardian.email]).toEqual(["08031112222", "zainab@example.com"]);
  const links = await db.studentGuardian.findMany({ where: { guardianId: guardian.id }, orderBy: { studentId: "asc" } });
  expect(links.map((l) => [l.studentId, l.relationship, l.relationshipNote, l.isMain]).sort()).toEqual(
    [
      [amina.id, "MOTHER", null, true],
      [bola.id, "OTHER", "Aunt", true],
    ].sort(),
  );
  const mirrored = await db.studentRecord.findUniqueOrThrow({ where: { id: bola.id } });
  expect(mirrored.guardianName).toBe("Hajiya Zainab Bello");
  const done = await db.guardianSuggestion.findUniqueOrThrow({ where: { id } });
  expect([done.status, done.decidedById]).toEqual(["APPROVED", admin.user.id]);
  const actions = (await db.auditLog.findMany({ where: { actorUserId: admin.user.id }, select: { action: true } })).map((a) => a.action);
  expect(actions).toEqual(expect.arrayContaining(["GUARDIAN_SUGGESTION_APPROVED", "GUARDIAN_CREATED", "GUARDIAN_LINKED"]));

  // Decided: out of the waiting list, in the decided one; and it cannot be decided again.
  expect(((await review(admin.cookie)).json.data.suggestions as unknown[]).length).toBe(0);
  expect(((await review(admin.cookie, "decided")).json.data.suggestions as unknown[]).length).toBe(1);
  expect((await decide(admin.cookie, id, { decision: "approve" })).status).toBe(409);
  expect((await decide(admin.cookie, id, { decision: "decline", reason: "No" })).status).toBe(409);
  expect(await db.studentGuardian.count()).toBe(2);
});

test("a teacher finds an existing guardian by name only, sees the last 4 digits of the phone, and never the list", async () => {
  const { teacher } = await world();
  const { guardian, kid } = await guardianHere("Alhaji Musa Okafor", "08031112222", "musa.private@example.com");
  await guardianHere("Mrs Elsewhere Okafor", "08090000000", null, other.id);
  const archived = await guardianHere("Mr Gone Okafor", "08070000000");
  await db.guardian.update({ where: { id: archived.guardian.id }, data: { archivedAt: new Date() } });

  expect(((await search(teacher.cookie, "ok")).json.data.guardians as unknown[]).length).toBe(0); // fewer than 3 letters
  expect(((await search(teacher.cookie, "   ")).json.data.guardians as unknown[]).length).toBe(0);
  const found = await search(teacher.cookie, "okafor musa");
  expect(found.status, found.text).toBe(200);
  expect(found.json.data.guardians).toEqual([{ id: guardian.id, name: "Alhaji Musa Okafor", phoneHint: "••• 2222" }]);
  for (const secret of ["08031112222", "8031112222", "musa.private", kid.firstName, "Elsewhere", "Gone"])
    expect(found.text, secret).not.toContain(secret);
  // The branch's other guardians by the same surname: only this branch's, none archived.
  const all = await search(teacher.cookie, "okafor");
  expect((all.json.data.guardians as { name: string }[]).map((g) => g.name)).toEqual(["Alhaji Musa Okafor"]);
  // Not by phone or e-mail: that would tell a teacher whether a number is a guardian here.
  expect(((await search(teacher.cookie, "0803111")).json.data.guardians as unknown[]).length).toBe(0);
  expect(((await search(teacher.cookie, "musa.private")).json.data.guardians as unknown[]).length).toBe(0);
  expect(((await search(teacher.cookie, "example.com")).json.data.guardians as unknown[]).length).toBe(0);
});

test("the search shows at most 10, and answers only a class teacher of that branch while the switch is on", async () => {
  const { teacher, admin } = await world();
  for (let i = 0; i < 12; i++) await guardianHere(`Parent Number${String(i).padStart(2, "0")} Adebayo`, `0803000${String(1000 + i)}`);
  expect(((await search(teacher.cookie, "adebayo")).json.data.guardians as unknown[]).length).toBe(10);

  const subjectTeacher = await staff();
  const outsider = await staff(other.id);
  const parent = await asRole(Role.PARENT);
  expect((await search("", "adebayo")).status).toBe(401);
  expect((await search(parent.cookie, "adebayo")).status).toBe(403);
  expect((await search(subjectTeacher.cookie, "adebayo")).status).toBe(403); // not a class teacher
  expect((await search(admin.cookie, "adebayo")).status).toBe(403); // administrators use the real list
  expect((await search(outsider.cookie, "adebayo")).status).toBe(404); // a branch that is not theirs
  expect((await api(`/api/v1/guardian-suggestions/guardians?q=adebayo`, { cookie: teacher.cookie })).status).toBe(400);

  expect((await allow(admin.cookie, false)).status).toBe(200);
  expect((await search(teacher.cookie, "adebayo")).status).toBe(403);
  expect((await allow(admin.cookie, true)).status).toBe(200);
  expect((await search(teacher.cookie, "adebayo")).status).toBe(200);
});

test("an existing guardian is suggested by id, shown to the teacher masked and to the administrator whole, and approving adds the pupils to them", async () => {
  const { amina, bola, teacher, admin } = await world();
  const { guardian, kid } = await guardianHere("Alhaji Musa Okafor", "08031112222", "musa.private@example.com");
  const sent = await suggest(teacher.cookie, {
    guardianId: guardian.id,
    pupils: [{ studentId: amina.id, relationship: "FATHER" }, { studentId: bola.id }],
  });
  expect(sent.status, sent.text).toBe(201);
  const id = sent.json.data.id as string;

  const own = await mine(teacher.cookie);
  const seen = (own.json.data.suggestions as { guardian: Record<string, unknown> }[])[0].guardian;
  expect([seen.name, seen.phone, seen.email, seen.isNew]).toEqual(["Alhaji Musa Okafor", "••• 2222", null, false]);
  for (const secret of ["08031112222", "musa.private", kid.firstName]) expect(own.text, secret).not.toContain(secret);

  const queue = (await review(admin.cookie)).json.data.suggestions as {
    guardian: { phone: string; email: string; alsoGuardianOf: string[] };
  }[];
  expect([queue[0].guardian.phone, queue[0].guardian.email, queue[0].guardian.alsoGuardianOf]).toEqual([
    "08031112222",
    "musa.private@example.com",
    [`${kid.firstName} ${kid.lastName}`],
  ]);

  // The same guardian for a pupil already waiting is a repeat.
  const again = await suggest(teacher.cookie, { guardianId: guardian.id, pupils: [{ studentId: amina.id }] });
  expect([again.status, again.json.error?.code]).toEqual([409, "CONFLICT"]);

  expect((await decide(admin.cookie, id, { decision: "approve" })).status).toBe(200);
  expect(await db.guardian.count()).toBe(1); // no second Musa
  expect(await db.studentGuardian.count({ where: { guardianId: guardian.id } })).toBe(3);
  const link = await db.studentGuardian.findFirstOrThrow({ where: { guardianId: guardian.id, studentId: amina.id } });
  expect([link.relationship, link.isMain]).toEqual(["FATHER", true]);

  // Every pupil already has them now: nothing left to suggest.
  const nothing = await suggest(teacher.cookie, { guardianId: guardian.id, pupils: [{ studentId: amina.id }, { studentId: bola.id }] });
  expect([nothing.status, nothing.json.error?.code]).toEqual([409, "CONFLICT"]);
  // A guardian of another branch is not found.
  const away = await guardianHere("Mrs Elsewhere Okafor", "08090000000", null, other.id);
  expect((await suggest(teacher.cookie, { guardianId: away.guardian.id, pupils: [{ studentId: amina.id }] })).status).toBe(404);
});

test("only the class teacher of the pupils' class may suggest, and a pupil that is not theirs is the same 404 as one that does not exist", async () => {
  const { w, amina, teacher, admin } = await world();
  const theirs = await resultsWorld(home.id, "their", true);
  const subjectTeacher = await staff();
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: subjectTeacher.record.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  const otherTeacher = await staff();
  await db.classArm.update({ where: { id: theirs.arm.id }, data: { classTeacherId: otherTeacher.record.id } });
  const outsider = await staff(other.id);
  const parent = await asRole(Role.PARENT);
  const awayAdmin = await asRole(Role.ADMIN, other.id);
  const body = { ...NEW, pupils: [{ studentId: amina.id }] };

  expect((await suggest("", body)).status).toBe(401);
  expect((await suggest(parent.cookie, body)).status).toBe(403);
  expect((await suggest(subjectTeacher.cookie, body)).status).toBe(403); // teaches the class, is not its class teacher
  expect((await suggest(otherTeacher.cookie, body)).status).toBe(404); // class teacher of another class
  expect((await suggest(outsider.cookie, body)).status).toBe(404); // another branch
  expect((await suggest(awayAdmin.cookie, body)).status).toBe(404);
  const asAdmin = await suggest(admin.cookie, body);
  expect(asAdmin.status).toBe(403); // an administrator adds the guardian directly
  expect(asAdmin.text).toContain("Users > Guardians");
  expect((await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: "nope" }] })).status).toBe(404);
  expect((await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }, { studentId: theirs.student.id }] })).status).toBe(404); // one is not theirs
  const away = await db.studentRecord.create({
    data: { branchId: other.id, firstName: "Far", lastName: "Away", gender: "MALE", admissionNo: "FAR/1" },
  });
  expect((await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }, { studentId: away.id }] })).status).toBe(404);
  // A pupil who left the class (no longer placed in it) is no longer theirs.
  await db.studentEnrollment.updateMany({ where: { studentId: amina.id }, data: { status: "WITHDRAWN" } });
  expect((await suggest(teacher.cookie, body)).status).toBe(404);
  expect(await db.guardianSuggestion.count()).toBe(0);

  await db.studentEnrollment.updateMany({ where: { studentId: amina.id }, data: { status: "ACTIVE" } });
  expect((await suggest(teacher.cookie, body)).status).toBe(201);
});

test("the switch is off until an administrator turns it on, is audited, and does not stop a waiting suggestion being decided", async () => {
  const w = await resultsWorld(home.id);
  const teacher = await staff();
  await db.classArm.update({ where: { id: w.arm.id }, data: { classTeacherId: teacher.record.id } });
  const admin = await asRole(Role.ADMIN);
  const body = { ...NEW, pupils: [{ studentId: w.student.id }] };

  const off = await suggest(teacher.cookie, body);
  expect([off.status, off.json.error?.code]).toEqual([403, "FORBIDDEN"]);
  expect(off.text).toContain("Settings");
  expect((await search(teacher.cookie, "anyone")).status).toBe(403);
  expect(await db.guardianSuggestion.count()).toBe(0);
  const read = await api(`/api/v1/settings/staff-permissions?branchId=${home.id}`, { cookie: admin.cookie });
  expect(read.json.data.permissions.classTeacherSuggestGuardians).toBe(false);

  expect((await allow(admin.cookie, true)).status).toBe(200);
  expect(
    (await db.settingAudit.findMany({ where: { settingKey: "classTeacher.suggestGuardians" } })).map((a) => [a.oldValue, a.newValue]),
  ).toEqual([[false, true]]);
  const sent = await suggest(teacher.cookie, body);
  expect(sent.status, sent.text).toBe(201);

  expect((await allow(admin.cookie, false)).status).toBe(200);
  expect((await suggest(teacher.cookie, body)).status).toBe(403);
  expect(((await mine(teacher.cookie)).json.data.suggestions as unknown[]).length).toBe(1); // still theirs to read
  expect((await decide(admin.cookie, sent.json.data.id, { decision: "approve" })).status).toBe(200);
});

test("what a teacher may send is checked: a guardian or a new one, not both; a way to reach them; at most 20 pupils; no main contact", async () => {
  const { amina, bola, teacher } = await world();
  const pupils = [{ studentId: amina.id }];
  const bad = async (body: Record<string, unknown>) => (await suggest(teacher.cookie, body)).status;
  expect(await bad({ pupils })).toBe(400); // nobody named
  expect(await bad({ name: "Zainab Bello", pupils })).toBe(400); // no phone or e-mail
  expect(await bad({ name: "Z", phone: "0803", pupils })).toBe(400);
  expect(await bad({ ...NEW, email: "not an address", pupils })).toBe(400);
  expect(await bad({ guardianId: "g1", name: "Zainab Bello", pupils })).toBe(400); // both
  expect(await bad({ ...NEW, pupils: [] })).toBe(400);
  expect(await bad({ ...NEW, pupils: [{ studentId: amina.id }, { studentId: amina.id }] })).toBe(400); // listed twice
  expect(await bad({ ...NEW, pupils: Array.from({ length: 21 }, (_, i) => ({ studentId: `p${i}` })) })).toBe(400);
  expect(await bad({ ...NEW, pupils: [{ studentId: amina.id, isMain: true }] })).toBe(400); // the main contact is the administrator's
  expect(await bad({ ...NEW, pupils: [{ studentId: amina.id, relationship: "COUSIN" }] })).toBe(400);
  expect(await bad({ ...NEW, pupils: [{ studentId: amina.id, relationship: "OTHER", relationshipNote: "x" }] })).toBe(400);
  expect(await bad({ ...NEW, note: "x".repeat(301), pupils })).toBe(400);
  expect(await bad({ ...NEW, branchId: other.id, pupils })).toBe(400); // the branch is read from the pupils, never from the request
  expect(await bad({ ...NEW, extra: 1, pupils })).toBe(400);
  expect(await db.guardianSuggestion.count()).toBe(0);
  // E-mail alone is enough, and a pupil's relationship may be left unsaid.
  expect((await suggest(teacher.cookie, { name: "Zainab Bello", email: "Z@Example.com", pupils: [{ studentId: bola.id }] })).status).toBe(
    201,
  );
  expect((await db.guardianSuggestion.findFirstOrThrow()).email).toBe("z@example.com");
});

test("at most 20 wait at once, a repeat is refused, withdrawing frees a place, and too many sends are slowed down", async () => {
  const { amina, bola, teacher } = await world();
  const first = await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }] });
  expect(first.status, first.text).toBe(201);
  // The same new guardian (the same phone written another way) for the same pupil again.
  const repeat = await suggest(teacher.cookie, { name: "Someone Else", phone: "+234 803 111 2222", pupils: [{ studentId: amina.id }] });
  expect([repeat.status, repeat.json.error?.code]).toEqual([409, "CONFLICT"]);
  // The same guardian for ANOTHER pupil is a new suggestion.
  expect((await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: bola.id }] })).status).toBe(201);

  const rows = Array.from({ length: 18 }, (_, i) => ({
    branchId: home.id,
    requestedById: teacher.user.id,
    name: `Filler ${i}`,
    phone: `0809000${1000 + i}`,
  }));
  await db.guardianSuggestion.createMany({ data: rows });
  const full = await suggest(teacher.cookie, { name: "One More", phone: "08099999999", pupils: [{ studentId: amina.id }] });
  expect([full.status, full.json.error?.code]).toEqual([409, "CONFLICT"]);
  expect(full.text).toContain("20");
  const own = (await mine(teacher.cookie)).json.data.suggestions as { id: string; guardian: { name: string } }[];
  const one = own.find((s) => s.guardian.name === "Filler 0")!;
  expect((await api(`/api/v1/guardian-suggestions/${one.id}/withdraw`, { method: "POST", cookie: teacher.cookie })).status).toBe(200);
  expect((await suggest(teacher.cookie, { name: "One More", phone: "08099999999", pupils: [{ studentId: amina.id }] })).status).toBe(201);

  // Sends are counted whether or not they succeed: 30 in the window, then 429.
  let last = 0;
  for (let i = 0; i < 40 && last !== 429; i++)
    last = (await suggest(teacher.cookie, { name: "One More", phone: "08099999999", pupils: [{ studentId: amina.id }] })).status;
  expect(last).toBe(429);
});

test("declining needs a reason the teacher can read; it links nothing and cannot be repeated", async () => {
  const { amina, teacher, admin } = await world();
  const id = (await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }] })).json.data.id as string;
  expect((await decide(admin.cookie, id, { decision: "decline" })).status).toBe(400);
  expect((await decide(admin.cookie, id, { decision: "decline", reason: "   " })).status).toBe(400);
  expect((await decide(admin.cookie, id, { decision: "maybe" })).status).toBe(400);
  expect((await decide(admin.cookie, id, { decision: "approve", extra: 1 })).status).toBe(400);
  const declined = await decide(admin.cookie, id, { decision: "decline", reason: "We have her number already" });
  expect(declined.status, declined.text).toBe(200);
  expect(await db.guardian.count()).toBe(0);
  expect(await db.studentGuardian.count()).toBe(0);
  const seen = (await mine(teacher.cookie)).json.data.suggestions as { status: string; decisionReason: string; decidedBy: string }[];
  expect([seen[0].status, seen[0].decisionReason, seen[0].decidedBy]).toEqual(["DECLINED", "We have her number already", admin.user.name]);
  expect((await decide(admin.cookie, id, { decision: "approve" })).status).toBe(409);
  expect((await db.auditLog.findFirstOrThrow({ where: { action: "GUARDIAN_SUGGESTION_DECLINED", targetId: id } })).actorUserId).toBe(
    admin.user.id,
  );
});

test("who may decide: an administrator of that branch, never the sender, never a teacher or another branch's administrator", async () => {
  const { amina, teacher, admin } = await world();
  const id = (await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }] })).json.data.id as string;
  const awayAdmin = await asRole(Role.ADMIN, other.id);
  const parent = await asRole(Role.PARENT);
  const superAdmin = await asRole(Role.ADMIN, other.id, true);
  expect((await decide("", id, { decision: "approve" })).status).toBe(401);
  expect((await decide(teacher.cookie, id, { decision: "approve" })).status).toBe(403);
  expect((await decide(parent.cookie, id, { decision: "approve" })).status).toBe(403);
  expect((await decide(awayAdmin.cookie, id, { decision: "approve" })).status).toBe(404); // the same as unknown
  expect((await decide(admin.cookie, "nope", { decision: "approve" })).status).toBe(404);
  // Another branch's administrator sees nothing of it; a teacher cannot read the queue.
  expect(((await review(awayAdmin.cookie)).json.data.suggestions as unknown[]).length).toBe(0);
  expect((await review(teacher.cookie)).status).toBe(403);
  expect((await review(parent.cookie)).status).toBe(403);
  expect(await db.guardian.count()).toBe(0);

  // Their own: a suggestion whose sender is the administrator is decided by someone else.
  const own = await db.guardianSuggestion.create({
    data: {
      branchId: home.id,
      requestedById: admin.user.id,
      name: "Own Guardian",
      phone: "08011112222",
      pupils: { create: [{ studentId: amina.id }] },
    },
  });
  const refused = await decide(admin.cookie, own.id, { decision: "approve" });
  expect(refused.status).toBe(403);
  expect(refused.text).toContain("Someone else");
  // A superadmin decides for every branch.
  expect((await decide(superAdmin.cookie, id, { decision: "approve" })).status).toBe(200);
});

test("two administrators answering together: one decides, the other is told it is done, and the pupils are linked once", async () => {
  const { amina, bola, teacher, admin } = await world();
  const second = await asRole(Role.ADMIN);
  const id = (await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }, { studentId: bola.id }] })).json.data.id as string;
  const answers = await Promise.all([
    decide(admin.cookie, id, { decision: "approve" }),
    decide(second.cookie, id, { decision: "approve" }),
  ]);
  expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  expect(await db.guardian.count()).toBe(1);
  expect(await db.studentGuardian.count()).toBe(2);
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_SUGGESTION_APPROVED" } })).toBe(1);
});

test("approving is all or nothing: an archived pupil, a missing guardian or a moved pupil leaves it waiting and nothing made", async () => {
  const { amina, bola, teacher, admin } = await world();
  const fresh = (ids: string[]) =>
    suggest(teacher.cookie, {
      name: `New ${Math.random().toString(36).slice(2, 6)}`,
      phone: `0802${Math.floor(1000000 + Math.random() * 8999999)}`,
      pupils: ids.map((studentId) => ({ studentId })),
    });

  const a = (await fresh([amina.id, bola.id])).json.data.id as string;
  await db.studentRecord.update({ where: { id: bola.id }, data: { archivedAt: new Date() } });
  const archived = await decide(admin.cookie, a, { decision: "approve" });
  expect([archived.status, archived.json.error?.code]).toEqual([409, "CONFLICT"]);
  expect(await db.guardian.count()).toBe(0); // the guardian made on the way was rolled back
  expect(await db.studentGuardian.count()).toBe(0);
  expect((await db.guardianSuggestion.findUniqueOrThrow({ where: { id: a } })).status).toBe("PENDING");
  await db.studentRecord.update({ where: { id: bola.id }, data: { archivedAt: null } });

  // A pupil that moved to another branch.
  await db.studentRecord.update({ where: { id: bola.id }, data: { branchId: other.id } });
  const moved = await decide(admin.cookie, a, { decision: "approve" });
  expect(moved.status).toBe(409);
  expect(moved.text).toContain("no longer in this branch");
  await db.studentRecord.update({ where: { id: bola.id }, data: { branchId: home.id } });

  // An existing guardian archived meanwhile.
  const { guardian } = await guardianHere("Alhaji Musa Okafor", "08031112222");
  const b = (await suggest(teacher.cookie, { guardianId: guardian.id, pupils: [{ studentId: amina.id }] })).json.data.id as string;
  await db.guardian.update({ where: { id: guardian.id }, data: { archivedAt: new Date() } });
  const gone = await decide(admin.cookie, b, { decision: "approve" });
  expect([gone.status, gone.json.error?.code]).toEqual([409, "CONFLICT"]);
  expect((await db.guardianSuggestion.findUniqueOrThrow({ where: { id: b } })).status).toBe("PENDING");
  // It can still be declined.
  expect((await decide(admin.cookie, b, { decision: "decline", reason: "They have left" })).status).toBe(200);
});

test("a new guardian with the phone and name of one already here is that guardian, not a second", async () => {
  const { amina, teacher, admin } = await world();
  const { guardian } = await guardianHere("Hajiya Zainab Bello", "08031112222");
  const id = (await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }] })).json.data.id as string;
  expect((await decide(admin.cookie, id, { decision: "approve" })).status).toBe(200);
  expect(await db.guardian.count()).toBe(1);
  expect(await db.studentGuardian.count({ where: { guardianId: guardian.id } })).toBe(2);
});

test("a teacher withdraws their own waiting suggestion, no one else's, and an answered one cannot be withdrawn", async () => {
  const { amina, bola, teacher, admin } = await world();
  const second = await staff();
  const spare = await resultsWorld(home.id, "spare", true);
  await db.classArm.update({ where: { id: spare.arm.id }, data: { classTeacherId: second.record.id } });
  const id = (await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }] })).json.data.id as string;
  const other2 = (
    await suggest(second.cookie, { name: "Mr Other Teacher", phone: "08055555555", pupils: [{ studentId: spare.student.id }] })
  ).json.data.id as string;
  const withdraw = (cookie: string, sid: string) => api(`/api/v1/guardian-suggestions/${sid}/withdraw`, { method: "POST", cookie });

  expect((await withdraw("", id)).status).toBe(401);
  expect((await withdraw(second.cookie, id)).status).toBe(404); // not theirs
  expect((await withdraw(admin.cookie, id)).status).toBe(404); // an administrator declines instead
  // Each teacher reads only their own.
  expect(((await mine(teacher.cookie)).json.data.suggestions as { id: string }[]).map((s) => s.id)).toEqual([id]);
  expect(((await mine(second.cookie)).json.data.suggestions as { id: string }[]).map((s) => s.id)).toEqual([other2]);

  expect((await withdraw(teacher.cookie, id)).status).toBe(200);
  expect((await db.guardianSuggestion.findUniqueOrThrow({ where: { id } })).status).toBe("WITHDRAWN");
  expect((await withdraw(teacher.cookie, id)).status).toBe(409);
  expect((await decide(admin.cookie, id, { decision: "approve" })).status).toBe(409);
  expect(await db.auditLog.count({ where: { action: "GUARDIAN_SUGGESTION_WITHDRAWN", targetId: id } })).toBe(1);
  // The queue no longer shows it (the other teacher's is still waiting); it was never decided, so the decided list does not either.
  expect(((await review(admin.cookie)).json.data.suggestions as { id: string }[]).map((s) => s.id)).toEqual([other2]);
  expect(((await review(admin.cookie, "decided")).json.data.suggestions as unknown[]).length).toBe(0);

  // An answered suggestion cannot be withdrawn.
  const done = (await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: bola.id }] })).json.data.id as string;
  expect((await decide(admin.cookie, done, { decision: "approve" })).status).toBe(200);
  expect((await withdraw(teacher.cookie, done)).status).toBe(409);
});

test("the bell tells this branch's administrators and superadmins, with the number of pupils and no name or phone, and no one else", async () => {
  const { amina, bola, teacher, admin } = await world();
  const awayAdmin = await asRole(Role.ADMIN, other.id);
  const superAdmin = await asRole(Role.ADMIN, other.id, true);
  const sent = await suggest(teacher.cookie, { ...NEW, pupils: [{ studentId: amina.id }, { studentId: bola.id }] });
  expect(sent.status, sent.text).toBe(201);
  const items = async (cookie: string) =>
    (
      (await api("/api/v1/notifications", { cookie })).json.data.items as {
        kind: string;
        pupils: number | null;
        actor: string;
        student: string | null;
      }[]
    ).filter((n) => n.kind === "GUARDIAN_SUGGESTED");
  expect((await items(admin.cookie)).map((n) => [n.kind, n.pupils, n.actor, n.student])).toEqual([
    ["GUARDIAN_SUGGESTED", 2, "Mrs Tola Ade", null],
  ]);
  expect((await items(superAdmin.cookie)).length).toBe(1);
  expect((await items(awayAdmin.cookie)).length).toBe(0);
  const stored = JSON.stringify(await db.staffNotification.findMany({ select: { detail: true, studentId: true } }));
  for (const secret of ["0803", "Zainab", "example.com"]) expect(stored, secret).not.toContain(secret);
  // The sender is not told about their own suggestion.
  expect(await db.staffNotification.count({ where: { userId: teacher.user.id } })).toBe(0);
});
