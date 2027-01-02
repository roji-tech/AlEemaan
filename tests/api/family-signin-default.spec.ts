import "../support/env";
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { Gender } from "@prisma/client";
import { Role, createUser, db, resetDatabase, seedInstance, uniqueIp } from "../support/db";
import { api, cookieHeader, loginAs } from "../support/http";

// Family sign-in takes an access code unless the branch chooses otherwise (task 0197). The choice itself (Settings > Sign-in access) is covered in guardians.spec.ts.

const MIGRATION = path.resolve(__dirname, "../../prisma/migrations/20270101120000_family_signin_code_only/migration.sql");
const BORN = "2012-05-15";

test.beforeAll(async () => {
  await resetDatabase();
  await seedInstance();
});

async function superCookie() {
  const admin = await createUser({ role: Role.ADMIN });
  return cookieHeader((await loginAs(admin)).token!);
}

const signIn = (admissionNo: string, secret: string) =>
  api("/api/v1/portal/session", { method: "POST", body: { admissionNo, secret }, ip: uniqueIp() });

test("a new branch does not accept a date of birth until its administrator chooses to", async () => {
  const cookie = await superCookie();
  const made = await api("/api/v1/branches", { method: "POST", cookie, body: { name: "Code Only Branch" } });
  expect(made.status).toBe(201);
  const branch = await db.branch.findUniqueOrThrow({ where: { name: "Code Only Branch" } });
  expect(branch.legacyPortalSecrets).toBe(false);
  await db.branch.update({ where: { id: branch.id }, data: { studentLoginEnabled: true, parentLoginEnabled: true } });
  await db.studentRecord.create({
    data: {
      branchId: branch.id,
      firstName: "Ada",
      lastName: "Codeonly",
      admissionNo: "CO/1",
      gender: Gender.FEMALE,
      dateOfBirth: new Date(BORN),
    },
  });

  const refused = await signIn("CO/1", BORN);
  expect(refused.status).toBe(401);
  expect(refused.setCookies).toEqual([]);

  const chosen = await api("/api/v1/settings/family-secrets", {
    method: "PATCH",
    cookie,
    body: { branchId: branch.id, legacyPortalSecrets: true },
  });
  expect(chosen.status).toBe(200);
  expect((await signIn("CO/1", BORN)).status).toBe(200);
});

test("the migration closes the old way only where family sign-in is closed, so nobody who can sign in today is locked out", async () => {
  const make = (name: string, studentLoginEnabled: boolean, parentLoginEnabled: boolean) =>
    db.branch.create({ data: { name, studentLoginEnabled, parentLoginEnabled, legacyPortalSecrets: true } });
  const closed = await make("Mig closed", false, false);
  const pupils = await make("Mig pupils open", true, false);
  const parents = await make("Mig parents open", false, true);

  const statements = fs
    .readFileSync(MIGRATION, "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) await db.$executeRawUnsafe(statement);

  const now = await db.branch.findMany({ where: { id: { in: [closed.id, pupils.id, parents.id] } } });
  const of = (id: string) => now.find((b) => b.id === id)!.legacyPortalSecrets;
  expect(of(closed.id)).toBe(false);
  expect(of(pupils.id)).toBe(true);
  expect(of(parents.id)).toBe(true);
});
