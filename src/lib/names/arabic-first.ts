import { SettingScope, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

// Which of a name's two forms leads on screen (task 0201). One choice for the school, off unless a superadmin turns it on; a branch may keep its own (`Branch.arabicLeads`, null to
// follow the school). It changes only the order and size of names that have an Arabic form: printed documents keep their own layouts.

export const ARABIC_FIRST_KEY = "names.arabicFirst";
export const ARABIC_FIRST_AUDIT = "ARABIC_NAMES_FIRST_CHANGED";

/// One row with an id of its own, as for the other school-wide settings: a NULL branch does not collide in the unique index.
const ROW_ID = "setting:names.arabicFirst";

export type NameOrder = { school: boolean; branches: Record<string, boolean> };

export async function schoolArabicFirst(): Promise<boolean> {
  const row = await prisma.settingValue.findUnique({ where: { id: ROW_ID }, select: { value: true } });
  return row?.value === true;
}

/// The school's choice and the branches that keep their own.
export async function nameOrder(): Promise<NameOrder> {
  const [school, own] = await Promise.all([
    schoolArabicFirst(),
    prisma.branch.findMany({ where: { arabicLeads: { not: null } }, select: { id: true, arabicLeads: true } }),
  ]);
  return { school, branches: Object.fromEntries(own.map((branch) => [branch.id, branch.arabicLeads === true])) };
}

/// Stores the school's choice and records it. Saving what is already stored writes nothing. Who may is the route's business.
export async function setSchoolArabicFirst(actorUserId: string, arabicFirst: boolean): Promise<void> {
  const before = await schoolArabicFirst();
  if (before === arabicFirst) return;
  await prisma.$transaction([
    prisma.settingValue.upsert({
      where: { id: ROW_ID },
      create: {
        id: ROW_ID,
        scope: SettingScope.GLOBAL,
        branchId: null,
        key: ARABIC_FIRST_KEY,
        value: arabicFirst,
        status: SettingStatus.APPROVED,
      },
      update: { value: arabicFirst },
    }),
    prisma.auditLog.create({
      data: {
        actorUserId,
        action: ARABIC_FIRST_AUDIT,
        targetType: "SettingValue",
        targetId: `${ARABIC_FIRST_KEY}:school`,
        beforeValue: { arabicFirst: before },
        afterValue: { arabicFirst },
      },
    }),
  ]);
}
