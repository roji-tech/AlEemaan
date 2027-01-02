import "../support/env";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// The school's choice of whether Arabic names lead (task 0201): a superadmin's, off until switched on, and recorded.
const URL = "/api/v1/settings/arabic-names";
const ROW = "setting:names.arabicFirst";
const as = async (opts: Parameters<typeof createUser>[0]) => cookieHeader((await loginAs(await createUser(opts))).token!);
const clear = () => db.settingValue.deleteMany({ where: { id: ROW } });

test.beforeAll(async () => {
  await seedInstance();
  await clear();
});
test.afterAll(clear);

test("signed out is 401; a branch administrator and a teacher are 403, and nothing is stored", async () => {
  for (const method of ["GET", "PATCH"] as const) {
    const body = method === "PATCH" ? { arabicFirst: true } : undefined;
    expect((await api(URL, { method, body })).status).toBe(401);
    for (const who of [{ role: Role.ADMIN, superAdmin: false }, { role: Role.TEACHING_STAFF }])
      expect((await api(URL, { method, body, cookie: await as(who) })).status).toBe(403);
  }
  expect(await db.settingValue.count({ where: { id: ROW } })).toBe(0);
});

test("a superadmin switches it; saving the same again records nothing", async () => {
  const cookie = await as({ role: Role.ADMIN });
  expect((await api(URL, { cookie })).json.data).toEqual({ arabicFirst: false });
  const before = await db.auditLog.count({ where: { action: "ARABIC_NAMES_FIRST_CHANGED" } });
  for (let attempt = 0; attempt < 2; attempt++)
    expect((await api(URL, { method: "PATCH", body: { arabicFirst: true }, cookie })).status).toBe(200);
  expect((await api(URL, { cookie })).json.data).toEqual({ arabicFirst: true });
  expect(await db.auditLog.count({ where: { action: "ARABIC_NAMES_FIRST_CHANGED" } })).toBe(before + 1);
  expect((await api(URL, { method: "PATCH", body: { arabicFirst: "yes" }, cookie })).status).toBe(400);
});
