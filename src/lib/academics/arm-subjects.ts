import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Which of a class's subjects an arm studies (task 0162). This is the ONE rule: a class subject with no categories is for every arm, required or optional as the offering says; one with
// categories is for the arms of those categories only, required or optional as each link says. An arm with no category studies the subjects that are for every arm.

type Db = Prisma.TransactionClient | typeof prisma;

/// What to read of an offering to apply the rule.
export const offeringRule = {
  isOptional: true,
  categories: { select: { categoryId: true, isOptional: true } },
} satisfies Prisma.SubjectOfferingSelect;

export type OfferingRule = { isOptional: boolean; categories: { categoryId: string; isOptional: boolean }[] };

/// How an arm of this category takes the subject; null = it does not study it.
export function offeredTo(offering: OfferingRule, categoryId: string | null): { optional: boolean } | null {
  if (offering.categories.length === 0) return { optional: offering.isOptional };
  const own = offering.categories.find((c) => c.categoryId === categoryId);
  return own ? { optional: own.isOptional } : null;
}

export type ArmSubjects = {
  /// subjectId -> optional, for the subjects the arm studies.
  studied: Map<string, boolean>;
  /// Subjects of the class that are not for this arm's category.
  excluded: Set<string>;
};

const nothing = (): ArmSubjects => ({ studied: new Map(), excluded: new Set() });

/// The rule applied to several arms at once. An arm that does not exist gets nothing.
export async function subjectsOfArms(armIds: readonly string[], db: Db = prisma): Promise<Map<string, ArmSubjects>> {
  const found = new Map<string, ArmSubjects>();
  if (armIds.length === 0) return found;
  const arms = await db.classArm.findMany({
    where: { id: { in: [...armIds] } },
    select: { id: true, categoryId: true, classGroupId: true },
  });
  const offerings = await db.subjectOffering.findMany({
    where: { classGroupId: { in: [...new Set(arms.map((a) => a.classGroupId))] } },
    select: { classGroupId: true, subjectId: true, ...offeringRule },
  });
  for (const arm of arms) {
    const own = nothing();
    for (const offering of offerings) {
      if (offering.classGroupId !== arm.classGroupId) continue;
      const how = offeredTo(offering, arm.categoryId);
      if (how) own.studied.set(offering.subjectId, how.optional);
      else own.excluded.add(offering.subjectId);
    }
    found.set(arm.id, own);
  }
  return found;
}

export const subjectsOfArm = async (classArmId: string, db: Db = prisma): Promise<ArmSubjects> =>
  (await subjectsOfArms([classArmId], db)).get(classArmId) ?? nothing();
