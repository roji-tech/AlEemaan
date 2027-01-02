import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient, Role } from "@prisma/client";
import { encryptSecret } from "@/lib/auth/mfa/secret-box";
import { generateRecoveryCodes, hashRecoveryCode, normaliseRecoveryCode } from "@/lib/auth/mfa/recovery-codes";
import { generateTotpSecret, totpAt } from "@/lib/auth/mfa/totp";
import { TEST_DATABASE_NAME, TEST_DATABASE_URL } from "./env";

/// A client that is hard-wired to the TEST database (never the ambient
/// DATABASE_URL), plus a runtime check on every destructive helper.
export const db = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });

async function assertTestDatabase(): Promise<void> {
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  const name = rows[0]?.name;
  if (name !== TEST_DATABASE_NAME || !name.endsWith("_test")) {
    throw new Error(`Refusing to touch database "${name}": tests only run against a *_test database.`);
  }
}

/// Empties every application table (everything except Prisma's own migration
/// ledger), so a spec can start from a true "fresh install". Discovers the
/// tables instead of listing them, so it can't go stale as phases add models.
export async function resetDatabase(): Promise<void> {
  await assertTestDatabase();
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"${t.tablename.replace(/"/g, '""')}"`).join(", ");
  // A request the last test's page left in flight (the notifications bell reads on its own) can hold a lock the TRUNCATE needs, and Postgres ends one side as a deadlock (40P01).
  for (let attempt = 1; ; attempt++) {
    try {
      await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
      return;
    } catch (error) {
      if (attempt >= 5 || !String(error).includes("40P01")) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
    }
  }
}

export const sha256Hex = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

// bcrypt at the real production cost is deliberately slow; hash each distinct
// test password once and reuse it.
const hashCache = new Map<string, string>();
async function hashOnce(password: string): Promise<string> {
  let hash = hashCache.get(password);
  if (!hash) {
    hash = await bcrypt.hash(password, 12);
    hashCache.set(password, hash);
  }
  return hash;
}

let counter = 0;
const runId = crypto.randomBytes(3).toString("hex");
export const uniqueEmail = (label = "user") => `${label}-${runId}-${++counter}@test.example`;

/// One RFC 1918 address per call. Sent as X-Real-IP (the header the servers
/// under test trust), it gives each test its own rate-limit buckets.
export function uniqueIp(): string {
  const n = ++counter + Math.floor(Math.random() * 60_000);
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

export const DEFAULT_PASSWORD = "correct-horse-battery-9";

/// The four legacy sections, seeded once by the real setup wizard (PRD §3).
export const BRANCH_NAMES = ["Secondary (English)", "Primary (English)", "Secondary (Arabic)", "Primary (Arabic)"] as const;

let loginSwitchesManaged = false;
/// A spec about the student and parent sign-in switches sets them itself: `manageLoginSwitches(true)` in its `beforeAll` makes `seedInstance` (and so `createUser`) leave them alone,
/// `manageLoginSwitches(false)` in its `afterAll` gives the other specs their ON again. (Specs run one at a time in one worker, so the flag is never seen by another spec.)
export function manageLoginSwitches(managed: boolean): void {
  loginSwitchesManaged = managed;
}

/// Marks the instance as set up (so /login stops redirecting to /setup) and seeds
/// the four branches exactly as the wizard does. Returns the first branch — the
/// one test memberships are anchored to. Idempotent.
export async function seedInstance() {
  await db.systemSettings.upsert({
    where: { id: "global" },
    update: { setupComplete: true },
    create: { id: "global", setupComplete: true },
  });
  const branches = [];
  for (const name of BRANCH_NAMES) {
    // The specs sign families in with a date of birth or a phone number, which a branch now has to choose (task 0197; tests/api/family-signin-default.spec.ts is about the product's own default).
    branches.push(await db.branch.upsert({ where: { name }, update: {}, create: { name, legacyPortalSecrets: true } }));
  }
  // Student and parent sign-in is OFF by default for every branch in the product (task 0091), so a student or a parent a spec signs in would be refused: the test database has the switches ON for
  // EVERY branch that exists (the four seeded ones and any a spec made before creating its users, since `createUser` calls this) unless a spec is about the switches themselves
  // (`manageLoginSwitches(true)`). Written on every call, not only the first, so a spec that emptied the tables finds them on again.
  if (!loginSwitchesManaged) await db.branch.updateMany({ data: { studentLoginEnabled: true, parentLoginEnabled: true } });
  return branches[0];
}

export type TestUser = { id: string; email: string; name: string; password: string; branchId: string | null };

/// Creates a user with a real bcrypt hash. `role` adds a membership in a
/// (seeded) branch; omit it for a user with no branch. `password: null` makes
/// an invited-but-not-activated account (no passwordHash). `superAdmin` defaults to "is an ADMIN" — exactly what the super-admin migration
/// does to every existing administrator — so a test that wants a branch administrator says `superAdmin: false`.
export async function createUser(
  opts: { email?: string; name?: string; password?: string | null; role?: Role; superAdmin?: boolean } = {},
): Promise<TestUser> {
  const email = opts.email ?? uniqueEmail();
  const password = opts.password === undefined ? DEFAULT_PASSWORD : opts.password;
  const name = opts.name ?? "Amina Yusuf";
  const branch = await seedInstance();

  const user = await db.user.create({
    data: {
      email,
      name,
      passwordHash: password === null ? null : await hashOnce(password),
      isSuperAdmin: opts.superAdmin ?? opts.role === Role.ADMIN,
    },
  });
  if (opts.role) {
    await db.membership.create({ data: { userId: user.id, branchId: branch.id, role: opts.role } });
  }
  return { id: user.id, email, name, password: password ?? "", branchId: opts.role ? branch.id : null };
}

export type TestMfa = { secret: Buffer; recoveryCodes: string[] };

/// Turns two-step verification ON for a user directly in the database — a confirmed credential and ten
/// recovery codes — for tests about SIGN-IN. (The enrolment flow itself is tested through the real routes.)
export async function enableMfa(userId: string): Promise<TestMfa> {
  const secret = generateTotpSecret();
  await db.mfaCredential.create({
    data: { userId, secretEnc: encryptSecret(secret, userId), confirmedAt: new Date() },
  });
  const recoveryCodes = generateRecoveryCodes();
  await db.mfaRecoveryCode.createMany({
    data: recoveryCodes.map((code) => ({ userId, codeHash: hashRecoveryCode(normaliseRecoveryCode(code)!) })),
  });
  return { secret, recoveryCodes };
}

/// The code an authenticator would show right now (`offsetSteps` shifts it by whole 30-second steps).
/// The server accepts the current step ±1, so offset 0 is safe even if a step boundary passes mid-request;
/// API tests that need a code the server must REFUSE use ±3 for the same reason.
export const codeFor = (secret: Buffer, offsetSteps = 0): string => totpAt(secret, Date.now(), offsetSteps);

/// Simulates time passing between sign-ins: forgets which step was last accepted, so the same current code
/// is acceptable again. (Tests about replay itself must NOT call this.)
export const rewindMfa = (userId: string) => db.mfaCredential.update({ where: { userId }, data: { lastUsedStep: null } });

export { Role };
