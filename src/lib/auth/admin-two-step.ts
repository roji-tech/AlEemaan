import { Role, SettingScope, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isSuperAdmin } from "@/lib/auth/branch-access";
import { mfaConfigured } from "@/lib/auth/mfa/secret-box";
import { hasActiveMfa } from "@/lib/auth/mfa/service";

// "Administrators must use two-step verification" (task 0197): one yes/no for the whole school, off unless a superadmin turns it on. While it is on, an administrator (a
// superadmin, or `ADMIN` in any branch) who has not set it up may sign in, set it up on the Account page, and do nothing else. Nobody is signed out and nothing is removed.
// Without a key for two-step verification it cannot be set up at all, so the requirement then has no effect instead of shutting the administrators out.

export const ADMIN_TWO_STEP_KEY = "security.adminTwoStep";
export const ADMIN_TWO_STEP_AUDIT = "ADMIN_TWO_STEP_CHANGED";
export const TWO_STEP_REQUIRED_CODE = "TWO_STEP_REQUIRED";
export const TWO_STEP_REQUIRED_MESSAGE = "Set up two-step verification to continue: open Account.";

/// One row with an id of its own: a school-wide setting has no branch, and a NULL branch does not collide in the unique index, so looking it up by key could meet two rows.
const ROW_ID = "setting:security.adminTwoStep";

async function stored(): Promise<boolean> {
  const row = await prisma.settingValue.findUnique({ where: { id: ROW_ID }, select: { value: true } });
  return row?.value === true;
}

export async function adminTwoStepRequired(): Promise<boolean> {
  return mfaConfigured() && (await stored());
}

async function isAnAdministrator(userId: string): Promise<boolean> {
  if (await isSuperAdmin(userId)) return true;
  return (await prisma.membership.count({ where: { userId, role: Role.ADMIN, deactivatedAt: null } })) > 0;
}

/// Whether this person has to set two-step verification up before they can do anything else. One read while the requirement is off.
export async function twoStepOwed(userId: string): Promise<boolean> {
  if (!(await adminTwoStepRequired())) return false;
  if (!(await isAnAdministrator(userId))) return false;
  return !(await hasActiveMfa(userId));
}

export type AdminTwoStepView = {
  required: boolean;
  /// Two-step verification can be set up on this server at all.
  available: boolean;
  callerEnrolled: boolean;
  /// Administrators who have not set it up: who the requirement will hold.
  administratorsWithout: number;
};

export async function adminTwoStepView(userId: string): Promise<AdminTwoStepView> {
  const [required, callerEnrolled, administratorsWithout] = await Promise.all([
    adminTwoStepRequired(),
    hasActiveMfa(userId),
    prisma.user.count({
      where: {
        AND: [
          {
            OR: [
              { isSuperAdmin: true, memberships: { some: { deactivatedAt: null } } },
              { memberships: { some: { role: Role.ADMIN, deactivatedAt: null } } },
            ],
          },
          { OR: [{ mfaCredential: { is: null } }, { mfaCredential: { is: { confirmedAt: null } } }] },
        ],
      },
    }),
  ]);
  return { required, available: mfaConfigured(), callerEnrolled, administratorsWithout };
}

/// Stores the choice and records it. Saving what is already stored writes nothing. Who may, and the proof they gave, are the route's business.
export async function setAdminTwoStep(actorUserId: string, required: boolean): Promise<void> {
  const before = await stored();
  if (before === required) return;
  await prisma.$transaction([
    prisma.settingValue.upsert({
      where: { id: ROW_ID },
      create: {
        id: ROW_ID,
        scope: SettingScope.GLOBAL,
        branchId: null,
        key: ADMIN_TWO_STEP_KEY,
        value: required,
        status: SettingStatus.APPROVED,
      },
      update: { value: required },
    }),
    prisma.auditLog.create({
      data: {
        actorUserId,
        action: ADMIN_TWO_STEP_AUDIT,
        targetType: "SettingValue",
        targetId: `${ADMIN_TWO_STEP_KEY}:school`,
        beforeValue: { required: before },
        afterValue: { required },
      },
    }),
  ]);
}
