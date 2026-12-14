import "../support/env";
import { test, expect } from "@playwright/test";
import { PORTALS_PORT, PORTALS_URL } from "../support/env";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";
import { resultsWorld } from "../support/results-world";
import { nextTerm } from "../support/terms";

// Task 0188 over real HTTP: a guardian signs in with their phone or e-mail and their access code, and reaches their children; nothing but the code opens anything this way.

let home: { id: string };
let cookie: string;
let world: Awaited<ReturnType<typeof resultsWorld>>;

test.afterAll(async () => {
  await resetDatabase();
});
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
  cookie = cookieHeader((await loginAs(await createUser({ role: Role.ADMIN }))).token!);
  world = await resultsWorld(home.id, "TERM");
});

const dto = (res: { json: { data: unknown } }) => res.json.data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const signIn = (who: string, secret: string) => api("/api/v1/portal/session", { method: "POST", body: { admissionNo: who, secret } });
const cookieOf = (res: { setCookies: string[] }) => res.setCookies[0]!.split(";")[0]!;
const guardian = async (name: string, data: { phone?: string; phoneKey?: string; email?: string }, studentIds: string[]) => {
  const g = await db.guardian.create({ data: { name, ...data } });
  for (const studentId of studentIds)
    await db.studentGuardian.create({ data: { studentId, branchId: home.id, guardianId: g.id, isMain: false } });
  return g;
};
const codeFor = async (id: string) => {
  const res = await api(`/api/v1/guardians/${id}/access-code`, { method: "POST", cookie, body: {} });
  expect(res.status, res.text).toBe(200);
  return dto(res).code as string;
};
const second = () =>
  db.studentRecord.create({
    data: { branchId: home.id, firstName: "Second", lastName: "Child", gender: "MALE", admissionNo: "CONTACT/2" },
  });
const names = (res: { json: { data: unknown } }) =>
  dto(res)
    .siblingStudents.map((s: { id: string }) => s.id)
    .sort();
const mum = { phone: "08030001111", phoneKey: "8030001111", email: "Mrs.Yusuf@example.com" };

test("phone or e-mail with the code opens every child, however the phone is written", async () => {
  const other = await second();
  const g = await guardian("Mrs Yusuf", mum, [world.student.id, other.id]);
  const code = await codeFor(g.id);
  for (const who of ["08030001111", "+234 803 000 1111", "mrs.yusuf@EXAMPLE.com"]) {
    const res = await signIn(who, code);
    expect(res.status, `${who}: ${res.text}`).toBe(200);
    expect(dto(res).actor).toBe("GUARDIAN");
    expect(names(res)).toEqual([world.student.id, other.id].sort());
    expect((await api("/api/v1/portal/session", { cookie: cookieOf(res) })).status).toBe(200);
  }
  // The admission number still works.
  expect((await signIn("CONTACT/2", code)).status).toBe(200);
});

test("nothing but the code: a wrong one, an unknown phone, and a phone or e-mail as the secret all get one answer", async () => {
  const g = await guardian("Mrs Yusuf", mum, [world.student.id]);
  const code = await codeFor(g.id);
  const answers = [
    await signIn("08030001111", "ABCD-2345"),
    await signIn("08099999999", code),
    await signIn("nobody@example.com", code),
    await signIn("08030001111", "08030001111"),
    await signIn("08030001111", "mrs.yusuf@example.com"),
    await signIn("mrs.yusuf@example.com", "08030001111"),
  ];
  for (const res of answers) {
    expect(res.status, res.text).toBe(401);
    expect(res.text).toBe(answers[0]!.text);
    expect(res.setCookies).toEqual([]);
  }
});

test("two guardians on one phone: each code is its owner's, and reaches only their own children", async () => {
  const other = await second();
  const one = await guardian("Father", { phone: mum.phone, phoneKey: mum.phoneKey }, [world.student.id]);
  const two = await guardian("Mother", { phone: mum.phone, phoneKey: mum.phoneKey }, [other.id]);
  const [a, b] = [await codeFor(one.id), await codeFor(two.id)];
  expect(names(await signIn(mum.phone, a))).toEqual([world.student.id]);
  expect(names(await signIn(mum.phone, b))).toEqual([other.id]);
});

test("a blocked child is left out, an archived guardian has no way in, and an ended or closed sign-in says so", async () => {
  const other = await second();
  const g = await guardian("Mrs Yusuf", mum, [world.student.id, other.id]);
  const code = await codeFor(g.id);
  await db.studentGuardian.updateMany({ where: { guardianId: g.id, studentId: other.id }, data: { blockedAt: new Date() } });
  expect(names(await signIn(mum.phone, code))).toEqual([world.student.id]);

  await db.branch.update({ where: { id: home.id }, data: { parentLoginEnabled: false } });
  const closed = await signIn(mum.phone, code);
  expect(closed.status).toBe(403);
  await db.branch.update({ where: { id: home.id }, data: { parentLoginEnabled: true } });

  await nextTerm(home.id);
  const ended = await signIn(mum.phone, code);
  expect(ended.status).toBe(401);
  expect(ended.text).toContain("earlier term");

  const fresh = await codeFor(g.id);
  await db.guardian.update({ where: { id: g.id }, data: { archivedAt: new Date() } });
  expect((await signIn(mum.phone, fresh)).status).toBe(401);
});

test("the parent address takes a phone and code; the student address does not", async () => {
  const g = await guardian("Mrs Yusuf", mum, [world.student.id]);
  const code = await codeFor(g.id);
  const at = (portal: string) => {
    const host = `${portal}.localhost:${PORTALS_PORT}`;
    return api("/api/v1/portal/session", {
      baseUrl: PORTALS_URL,
      method: "POST",
      body: { admissionNo: mum.phone, secret: code },
      origin: `http://${host}`,
      headers: { "x-forwarded-host": host },
    });
  };
  expect((await at("parent")).status).toBe(200);
  expect((await at("student")).status).toBe(401);
});
