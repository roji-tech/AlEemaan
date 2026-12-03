import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";

// Task 0139: a teacher's OWN scheme for a subject marks that teacher's sheets (it was approved and then never used). Waiting for approval it may be used but not published; a sheet
// with marks keeps the scheme they were entered under; a rejected or stopped one is not used; its parts cannot change once marks stand on it.

let home: { id: string };
test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
});

const SHEETS = "/api/v1/academics/result-sheets";
const SCHEMES = "/api/v1/academics/schemes/teacher";
const asRole = async (role: Role) => {
  const user = await createUser();
  await db.membership.create({ data: { userId: user.id, branchId: home.id, role } });
  return { user, cookie: cookieHeader((await loginAs(user)).token!) };
};
type World = Awaited<ReturnType<typeof resultsWorld>>;
const teacherOf = async (w: World) => {
  const who = await asRole(Role.TEACHING_STAFF);
  const record = await db.staffRecord.create({
    data: { branchId: home.id, userId: who.user.id, category: "TEACHING", firstName: "Tola", lastName: "Ade" },
  });
  await db.staffSubjectAssignment.create({
    data: { branchId: home.id, staffRecordId: record.id, subjectId: w.subject.id, classArmId: w.arm.id },
  });
  return { ...who, record };
};

async function world() {
  const w = await resultsWorld(home.id, "own");
  const teacher = await teacherOf(w);
  const admin = await asRole(Role.ADMIN);
  const decider = await asRole(Role.ADMIN);
  const sheet = async (cookie = teacher.cookie) => {
    const res = await api(`${SHEETS}?periodId=${w.period.id}&classArmId=${w.arm.id}&subjectId=${w.subject.id}`, { cookie });
    expect(res.status, res.text).toBe(200);
    return res.json.data.sheet.scheme as {
      name: string;
      own: boolean;
      pending: boolean;
      heldBack: string | null;
      components: { name: string }[];
    };
  };
  const save = (parts: Record<string, number>, exam = 40, cookie = teacher.cookie) =>
    api(SHEETS, {
      method: "PUT",
      cookie,
      body: { periodId: w.period.id, classArmId: w.arm.id, subjectId: w.subject.id, entries: [{ studentId: w.student.id, parts, exam }] },
    });
  const usual = () => save({ "Test 1": 15, "Test 2": 10 });
  const own = () => save({ Practical: 30 });
  const write = async (name = "Practical work") => {
    const res = await api(SCHEMES, {
      method: "POST",
      cookie: teacher.cookie,
      body: {
        branchId: home.id,
        subjectId: w.subject.id,
        name,
        examMax: 60,
        components: [{ name: "Practical", maxScore: 40 }],
        reason: "Half is practical work.",
        submitForApproval: true,
      },
    });
    expect(res.status, res.text).toBe(201);
    return res.json.data.draft as { id: string; approvalId: string };
  };
  const decide = async (approvalId: string, action: "APPROVE" | "REJECT") => {
    const res = await api(`/api/v1/settings/approval/${approvalId}`, {
      method: "PATCH",
      cookie: admin.cookie,
      body: { action, decisionReason: "Checked." },
    });
    expect(res.status, res.text).toBe(200);
  };
  const move = async (cookie: string, action: string) => {
    const ids = (await db.result.findMany({ where: { branchId: home.id } })).map((r) => r.id);
    return api("/api/v1/academics/results/transition", { method: "POST", cookie, body: { action, resultIds: ids } });
  };
  const result = () => db.result.findFirstOrThrow({ where: { studentId: w.student.id }, include: { scheme: true } });
  return { w, teacher, admin, decider, sheet, usual, own, write, decide, move, result };
}

test("waiting for approval it marks the sheet but nothing publishes; approved, the same scheme publishes", async () => {
  const t = await world();
  expect(await t.sheet()).toMatchObject({ own: false, name: t.w.scheme.name });
  // named like the class's own scheme: the branch allows each name once, so the row takes the next free one
  const draft = await t.write(t.w.scheme.name);
  expect(await t.sheet()).toMatchObject({ own: true, pending: true, components: [{ name: "Practical" }] });
  expect(await db.assessmentScheme.count({ where: { hosted: true } })).toBe(0); // no row until a mark is saved

  expect((await t.usual()).status).toBe(400); // the class's parts are not this sheet's
  const saved = await t.own();
  expect(saved.status, saved.text).toBe(200);
  const row = await t.result();
  expect(row.scheme).toMatchObject({ hosted: true, name: `${t.w.scheme.name} (2)` });
  expect(Number(row.total)).toBe(70);
  expect((await db.assessmentSchemeDraft.findUniqueOrThrow({ where: { id: draft.id } })).approvedSchemeId).toBe(row.schemeId);

  expect((await t.move(t.teacher.cookie, "submit")).status).toBe(200);
  expect((await t.move(t.decider.cookie, "approve")).status).toBe(200);
  const early = await t.move(t.decider.cookie, "publish");
  expect(early.status).toBe(409);
  expect(early.json.error.message).toContain("cannot be published until the scheme is approved");

  await t.decide(draft.approvalId, "APPROVE");
  expect(await db.assessmentScheme.count({ where: { hosted: true } })).toBe(1); // the row marks stand on is the approved one
  expect(await t.sheet()).toMatchObject({ own: true, pending: false });
  const published = await t.move(t.decider.cookie, "publish");
  expect(published.status, published.text).toBe(200);
});

test("a sheet that already has marks keeps the scheme they were entered under, and says which one waits", async () => {
  const t = await world();
  expect((await t.usual()).status).toBe(200);
  const draft = await t.write();
  await t.decide(draft.approvalId, "APPROVE");
  expect(await t.sheet()).toMatchObject({ own: false, name: t.w.scheme.name, heldBack: "Practical work" });
  expect((await t.usual()).status).toBe(200);
  expect((await t.result()).schemeId).toBe(t.w.scheme.id);
});

test("rejected, it is not used: the sheet returns to the class's scheme and the marks under it never publish", async () => {
  const t = await world();
  const draft = await t.write();
  expect((await t.own()).status).toBe(200);
  expect((await t.move(t.teacher.cookie, "submit")).status).toBe(200);
  expect((await t.move(t.decider.cookie, "approve")).status).toBe(200);
  await t.decide(draft.approvalId, "REJECT");
  expect((await t.move(t.decider.cookie, "publish")).status).toBe(409);
  // edited back into a draft, still never approved
  const edit = await api(`${SCHEMES}/${draft.id}`, { method: "PATCH", cookie: t.teacher.cookie, body: { reason: "Another reason." } });
  expect(edit.status, edit.text).toBe(200);
  expect((await t.move(t.decider.cookie, "publish")).status).toBe(409);
  expect(await t.sheet()).toMatchObject({ own: false, name: t.w.scheme.name });
  // sent back and entered again under the class's scheme, the marks move to it
  expect((await t.move(t.admin.cookie, "revert")).status).toBe(200);
  expect((await t.move(t.admin.cookie, "return")).status).toBe(200);
  expect((await t.usual()).status).toBe(200);
  expect((await t.result()).schemeId).toBe(t.w.scheme.id);
});

test("its parts cannot change once marks stand on it; only its teacher or an administrator stops an approved one", async () => {
  const t = await world();
  const draft = await t.write();
  expect((await t.own()).status).toBe(200);
  const patch = (body: object, cookie = t.teacher.cookie) => api(`${SCHEMES}/${draft.id}`, { method: "PATCH", cookie, body });
  const changed = await patch({ examMax: 50, components: [{ name: "Practical", maxScore: 50 }] });
  expect(changed.status).toBe(409);
  expect(changed.json.error.message).toContain("Write a new scheme instead");
  expect((await patch({ withdraw: true })).status).toBe(409); // not approved yet

  await t.decide(draft.approvalId, "APPROVE");
  const colleague = await asRole(Role.TEACHING_STAFF);
  expect((await patch({ withdraw: true }, colleague.cookie)).status).toBe(403);
  const stopped = await patch({ withdraw: true });
  expect(stopped.status, stopped.text).toBe(200);
  expect(await t.sheet()).toMatchObject({ own: false, name: t.w.scheme.name });
  const list = await api(`${SCHEMES}?branchId=${home.id}&subjectId=${t.w.subject.id}`, { cookie: t.teacher.cookie });
  expect(list.json.data.drafts[0]).toMatchObject({ status: "APPROVED", inUse: false, mine: true });
});

test("the grading shown names the subject's own scheme; a template or the branch default cannot take it up", async () => {
  const t = await world();
  await t.write();
  expect((await t.own()).status).toBe(200);
  const grading = await api(`${SHEETS}/grading?branchId=${home.id}`, { cookie: t.teacher.cookie });
  const own = (grading.json.data.items as { subject: string | null; pending: boolean; classes: string[] }[]).filter((g) => g.subject);
  expect(own).toEqual([expect.objectContaining({ subject: t.w.subject.name, pending: true, classes: [`${t.w.group.name} A`] })]);
  const made = (await t.result()).schemeId;
  const asDefault = await api(`/api/v1/academics/assessment-schemes/${made}/make-default`, { method: "POST", cookie: t.admin.cookie });
  expect(asDefault.status).toBe(409);
});
