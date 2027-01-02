import { Prisma, SettingScope, SettingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { resolveSchoolDays } from "./school-days-rules";

// A branch's school days in the database (task 0200): one `SettingValue` row per branch (scope BRANCH, key `calendar.schoolDays`) holding the day numbers. No row, or a damaged
// one, is Monday to Friday. Every change is audited in `SettingAudit` in the same transaction.

export const SCHOOL_DAYS_KEY = "calendar.schoolDays";

const rowOf = (branchId: string) => ({ scope_branchId_key: { scope: SettingScope.BRANCH, branchId, key: SCHOOL_DAYS_KEY } });

export async function schoolDaysOf(branchId: string): Promise<number[]> {
  const row = await prisma.settingValue.findUnique({ where: rowOf(branchId), select: { value: true } });
  return resolveSchoolDays(row?.value);
}

export type SchoolDaysChange = { before: number[]; after: number[]; changed: boolean };

/// Stores the days and audits the change. Nothing is written when nothing changes.
export async function setSchoolDays(branchId: string, days: readonly number[], actorUserId: string): Promise<SchoolDaysChange> {
  const after = resolveSchoolDays(days);
  return prisma.$transaction(async (tx) => {
    const where = rowOf(branchId);
    const existing = await tx.settingValue.findUnique({ where, select: { value: true } });
    const before = resolveSchoolDays(existing?.value);
    if (before.join() === after.join()) return { before, after, changed: false };
    await tx.settingValue.upsert({
      where,
      create: { scope: SettingScope.BRANCH, branchId, key: SCHOOL_DAYS_KEY, value: after, status: SettingStatus.APPROVED },
      update: { value: after, status: SettingStatus.APPROVED },
    });
    await tx.settingAudit.create({
      data: {
        settingKey: SCHOOL_DAYS_KEY,
        scope: SettingScope.BRANCH,
        branchId,
        actorUserId,
        oldValue: before as Prisma.InputJsonValue,
        newValue: after as Prisma.InputJsonValue,
        action: "CHANGED",
      },
    });
    return { before, after, changed: true };
  });
}
