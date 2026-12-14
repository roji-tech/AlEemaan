import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Tasks 0183 and 0184 over real HTTP: "Show each CA" is a look switch a template may hold, and every saved change of a template's look can be read back and returned to.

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

const T = "/api/v1/results/templates";
const make = async (cookie: string, name: string) => {
  const res = await api(T, { method: "POST", cookie, body: { branchId: home.id, name } });
  expect(res.status).toBe(201);
  return res.json.data.id as string;
};
const look = (cookie: string, id: string, body: Record<string, unknown>) => api(`${T}/${id}`, { method: "PATCH", cookie, body });
const looks = (cookie: string, id: string) => api(`${T}/${id}/looks`, { cookie });
const shape = (e: { look: { layoutCode: string | null; options: Record<string, boolean> } }) => [e.look.layoutCode, e.look.options];

test.describe("the switch", () => {
  test("a template may hold eachCa, and it is stored with the look", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Senior");
    const res = await look(admin.cookie, id, { layoutCode: "SENIOR", layoutOptions: { logo: true, eachCa: true } });
    expect(res.status).toBe(200);
    expect((await db.resultTemplate.findUniqueOrThrow({ where: { id } })).layoutOptions).toEqual({ logo: true, eachCa: true });
  });

  test("a switch that does not exist, or a value that is not true or false, is still refused", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Senior");
    expect((await look(admin.cookie, id, { layoutCode: "SENIOR", layoutOptions: { everyCa: true } })).status).toBe(400);
    expect((await look(admin.cookie, id, { layoutCode: "SENIOR", layoutOptions: { eachCa: "yes" } })).status).toBe(400);
  });
});

test.describe("earlier looks", () => {
  test("lists the looks a template had, newest first, and not the present one", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Primary");
    expect((await looks(admin.cookie, id)).json.data).toMatchObject({ current: { layoutCode: null, options: {} }, earlier: [] });

    await look(admin.cookie, id, { layoutCode: "BASIC", layoutOptions: { logo: true } });
    await look(admin.cookie, id, { layoutCode: "BASIC", layoutOptions: { logo: true, eachCa: true } });
    await look(admin.cookie, id, { name: "Primary school" }); // not a change of look: never listed

    const res = await looks(admin.cookie, id);
    expect(res.status).toBe(200);
    expect(res.json.data.current).toEqual({ layoutCode: "BASIC", options: { logo: true, eachCa: true } });
    expect(res.json.data.earlier.map(shape)).toEqual([
      ["BASIC", { logo: true }],
      [null, {}],
    ]);
    expect(res.json.data.earlier[0]).toMatchObject({ by: expect.any(String), replacedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
  });

  test("going back to one is an ordinary change of the template", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Primary");
    await look(admin.cookie, id, { layoutCode: "BASIC", layoutOptions: { logo: true } });
    await look(admin.cookie, id, { layoutCode: "BASIC", layoutOptions: { logo: true, eachCa: true } });

    const first = (await looks(admin.cookie, id)).json.data.earlier[0];
    const back = await look(admin.cookie, id, { layoutCode: first.look.layoutCode, layoutOptions: first.look.options });
    expect(back.status).toBe(200);
    expect(back.json.data.pending).toBe(false);

    const after = await looks(admin.cookie, id);
    expect(after.json.data.current).toEqual({ layoutCode: "BASIC", options: { logo: true } });
    // The look it just left is now the one to go back to; the present look is never listed.
    expect(after.json.data.earlier.map(shape)).toEqual([
      ["BASIC", { logo: true, eachCa: true }],
      [null, {}],
    ]);
    expect(await db.auditLog.count({ where: { action: "RESULT_TEMPLATE_UPDATED", targetId: id } })).toBeGreaterThanOrEqual(3);
  });

  test("a look that went back to the default card is listed as the branch's standard layout", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Primary");
    await look(admin.cookie, id, { layoutCode: "BASIC", layoutOptions: { logo: true } });
    await look(admin.cookie, id, { layoutCode: null, layoutOptions: null });
    const res = await looks(admin.cookie, id);
    expect(res.json.data.current).toEqual({ layoutCode: null, options: {} });
    expect(res.json.data.earlier.map(shape)).toEqual([["BASIC", { logo: true }]]);
  });
});

test.describe("who may read them", () => {
  test("an administrator of the branch may; a teacher and a signed-out caller may not", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Primary");
    expect((await looks(admin.cookie, id)).status).toBe(200);
    const teacher = await asRole(Role.TEACHING_STAFF);
    expect((await looks(teacher.cookie, id)).status).toBe(403);
    expect((await api(`${T}/${id}/looks`)).status).toBe(401);
  });

  test("another branch's template is a 404, and so is one that does not exist", async () => {
    const admin = await asRole(Role.ADMIN);
    const id = await make(admin.cookie, "Primary");
    const elsewhere = await asRole(Role.ADMIN, other.id);
    expect((await looks(elsewhere.cookie, id)).status).toBe(404);
    expect((await looks(admin.cookie, "does-not-exist")).status).toBe(404);
  });
});
