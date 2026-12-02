import "../support/env";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { Role, createUser, db, resetDatabase, seedInstance } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Task 0137 against the database and over HTTP: the migration's statement makes the three school-wide templates (and is safe to run again), and a superadmin can add one to a branch; the
// branch's row takes the look only, keeping its own marks scheme and grade scale.

let home: { id: string };
test.beforeEach(async () => {
  await resetDatabase();
  home = await seedInstance();
});
test.afterAll(async () => {
  await resetDatabase();
});

const statement = () =>
  readFileSync(join(process.cwd(), "prisma/migrations/20261202090000_arabic_report_sheets/migration.sql"), "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n")
    .trim()
    .replace(/;$/, "");

test("the migration makes the three masters once; a superadmin adds one to a branch, which takes the look and keeps its own marks", async () => {
  await db.$executeRawUnsafe(statement());
  await db.$executeRawUnsafe(statement()); // again: nothing new
  const masters = await db.schoolResultTemplate.findMany({
    where: { layoutCode: { startsWith: "ARABIC_" } },
    orderBy: { layoutCode: "asc" },
  });
  expect(masters.map((m) => [m.layoutCode, m.name, m.version])).toEqual([
    ["ARABIC_JUNIOR", "Arabic report sheet: Junior secondary", 1],
    ["ARABIC_PRIMARY", "Arabic report sheet: Primary", 1],
    ["ARABIC_SENIOR", "Arabic report sheet: Senior secondary", 1],
  ]);

  const user = await createUser({ superAdmin: true });
  await db.membership.create({ data: { userId: user.id, branchId: home.id, role: Role.ADMIN } });
  const cookie = cookieHeader((await loginAs(user)).token!);
  const list = await api("/api/v1/school-templates", { cookie });
  expect(list.status, list.text).toBe(200);
  expect(list.text).toContain("Arabic report sheet: Primary");

  const primary = masters.find((m) => m.layoutCode === "ARABIC_PRIMARY")!;
  const added = await api(`/api/v1/school-templates/${primary.id}/branches`, { method: "POST", cookie, body: { branchIds: [home.id] } });
  expect(added.status, added.text).toBe(200);
  const row = await db.resultTemplate.findFirstOrThrow({ where: { branchId: home.id, schoolTemplateId: primary.id } });
  expect([row.layoutCode, row.schemeId, row.gradeScaleId, row.isDefault]).toEqual(["ARABIC_PRIMARY", null, null, false]);
});
