import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultFootprint } from "../support/result-footprint";
import { resultsWorld } from "../support/results-world";
import { nextTerm } from "../support/terms";

// Task 0186 over real HTTP: an access code is made for the current term and stops when the school makes the next one current; earlier terms' results follow a portal setting.

let home: { id: string };
let cookie: string;
let adminId: string;
let world: Awaited<ReturnType<typeof resultsWorld>>;

test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  const admin = await createUser({ role: Role.ADMIN });
  adminId = admin.id;
  cookie = cookieHeader((await loginAs(admin)).token!);
  world = await resultsWorld(home.id, "TERM");
});

const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const signIn = (admissionNo: string, secret: string) => api("/api/v1/portal/session", { method: "POST", body: { admissionNo, secret } });
const cookieOf = (res: { setCookies: string[] }) => res.setCookies[0]!.split(";")[0]!;
const family = async () => {
  const g = await db.guardian.create({ data: { name: "Mrs Term", phone: "08031112222", phoneKey: "8031112222" } });
  await db.studentGuardian.create({ data: { studentId: world.student.id, branchId: home.id, guardianId: g.id, isMain: true } });
  return g;
};
const guardianCode = async (id: string) => {
  const res = await api(`/api/v1/guardians/${id}/access-code`, { method: "POST", cookie, body: {} });
  expect(res.status, res.text).toBe(200);
  return dto(res) as { code: string; term: string };
};

test("a guardian's code is for the current term: it says so, opens the portal, and stops with its sessions at the next term; a new code works", async () => {
  const g = await family();
  const { code, term } = await guardianCode(g.id);
  expect(term).toContain("1st Term");
  expect(code.replace("-", "")).toMatch(/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]{8}$/);
  const res = await signIn(world.student.admissionNo, code);
  expect(res.status, res.text).toBe(200);
  const session = cookieOf(res);
  expect((await api("/api/v1/portal/session", { cookie: session })).status).toBe(200);
  expect(dto(await api(`/api/v1/guardians/${g.id}`, { cookie })).guardian.code.state).toBe("CURRENT");

  await nextTerm(home.id);
  expect((await api("/api/v1/portal/session", { cookie: session })).status).toBe(401);
  expect((await api(`/api/v1/portal/students/${world.student.id}/results`, { cookie: session })).status).toBe(401);
  const ended = await signIn(world.student.admissionNo, code);
  expect(ended.status).toBe(401);
  expect(ended.text).toContain("earlier term");
  // A wrong code learns nothing about terms.
  expect((await signIn(world.student.admissionNo, "ABCD-2345")).text).not.toContain("earlier term");
  expect(dto(await api(`/api/v1/guardians/${g.id}`, { cookie })).guardian.code.state).toBe("ENDED");
  const nocode = await api("/api/v1/guardians?status=nocode", { cookie });
  expect(nocode.text).toContain("Mrs Term"); // an ended code counts as no code for this term

  const fresh = await guardianCode(g.id);
  expect(fresh.term).toContain("2nd Term");
  expect((await signIn(world.student.admissionNo, fresh.code)).status).toBe(200);
});

test("a pupil's code ends with the term too, and the old secrets are not affected by terms", async () => {
  await family();
  const made = await api(`/api/v1/students/${world.student.id}/access-codes`, { method: "POST", cookie, body: { which: "pupil" } });
  expect(made.status, made.text).toBe(200);
  const code = dto(made).slip.pupilCode as string;
  expect((await signIn(world.student.admissionNo, code)).status).toBe(200);
  await nextTerm(home.id);
  expect((await signIn(world.student.admissionNo, code)).text).toContain("earlier term");
  // The guardian's phone (allowed by the branch's own switch) is not a code.
  expect((await signIn(world.student.admissionNo, "08031112222")).status).toBe(200);
});

test("no current term: no code is made, with a sentence saying why", async () => {
  const g = await family();
  await db.academicPeriod.updateMany({ where: { branchId: home.id }, data: { isCurrent: false } });
  for (const [path, body] of [
    [`/api/v1/guardians/${g.id}/access-code`, {}],
    [`/api/v1/students/${world.student.id}/access-codes`, { which: "pupil" }],
  ] as const) {
    const res = await api(path, { method: "POST", cookie, body });
    expect(res.status, res.text).toBe(409);
    expect(res.text).toContain("current term");
  }
  expect((await db.guardian.findUniqueOrThrow({ where: { id: g.id } })).codeHash).toBeNull();
});

test("a child who joins another branch after the code was made is not opened by it until a new code is made", async () => {
  const g = await family();
  const { code } = await guardianCode(g.id);
  const other = await db.branch.findFirstOrThrow({ where: { id: { not: home.id } } });
  const away = await resultsWorld(other.id, "AWAY");
  await db.studentGuardian.create({ data: { studentId: away.student.id, branchId: other.id, guardianId: g.id } });
  expect((await signIn(away.student.admissionNo, code)).status).toBe(401);
  const mine = await signIn(world.student.admissionNo, code);
  expect(mine.status).toBe(200);
  expect(dto(mine).siblingStudents.map((s: { id: string }) => s.id)).toEqual([world.student.id]);
  expect(dto(await api(`/api/v1/guardians/${g.id}`, { cookie })).guardian.code.state).toBe("PARTLY");
  const fresh = await guardianCode(g.id);
  expect((await signIn(away.student.admissionNo, fresh.code)).status).toBe(200);
});

test("results of past terms: shown by default; off, the current term only, for the guardian and not the pupil when so set", async () => {
  const g = await family();
  const publish = (periodId: string) =>
    db.result.create({
      data: {
        branchId: home.id,
        studentId: world.student.id,
        periodId,
        subjectId: world.subject.id,
        classArmId: world.arm.id,
        schemeId: world.scheme.id,
        scaleId: world.scale.id,
        ...resultFootprint("PUBLISHED", adminId),
        componentScores: [],
        examMax: 60,
        enteredByUserId: adminId,
        caTotal: 30,
        examScore: 40,
        total: 70,
        maxScore: 100,
        gradeLetter: "A",
        gradeRemark: "Good",
      },
    });
  await publish(world.period.id);
  const { period } = await nextTerm(home.id);
  await publish(period.id);
  const labels = async () => {
    const res = await signIn(world.student.admissionNo, (await guardianCode(g.id)).code);
    const results = await api(`/api/v1/portal/students/${world.student.id}/results`, { cookie: cookieOf(res) });
    expect(results.status, results.text).toBe(200);
    return dto(results).reportCards.map((c: { period: { label: string } }) => c.period.label);
  };
  expect(await labels()).toEqual(["2nd Term", "1st Term"]);

  const read = await api(`/api/v1/settings/portal-access?branchId=${home.id}`, { cookie });
  const access = dto(read).access;
  expect(access.guardian.pastResults).toBe(true);
  const saved = await api("/api/v1/settings/portal-access", {
    method: "PATCH",
    cookie,
    body: { branchId: home.id, access: { ...access, guardian: { ...access.guardian, pastResults: false } } },
  });
  expect(saved.status, saved.text).toBe(200);
  expect(await labels()).toEqual(["2nd Term"]);
});
