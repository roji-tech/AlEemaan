import type { Prisma } from "@prisma/client";
import { offeredTo, offeringRule } from "@/lib/academics/arm-subjects";

// "May this subject be taught to this class arm?" in ONE place (task 0172), asked by "Assign" on a staff record and by an invitation that presets teaching (when it is made and when it is
// accepted), so they cannot drift. Everything must be live and of the branch, the arm's class must study the subject (`SubjectOffering`) and, when the subject is set for categories of arm,
// the arm must be of one of them (task 0162).

export type PairProblem = "SUBJECT_MISSING" | "ARM_MISSING" | "NOT_OFFERED" | "NOT_FOR_ARM";

/// The sentences "Assign" has always answered with.
export const PAIR_PROBLEM_TEXT: Record<PairProblem, string> = {
  SUBJECT_MISSING: "That subject does not exist in this branch (or is archived).",
  ARM_MISSING: "That class arm does not exist in this branch (or is archived).",
  NOT_OFFERED: "That class does not study this subject yet; add it to the class first.",
  NOT_FOR_ARM: "That class arm does not study this subject: it is for other categories. Add the arm's category to it first.",
};

export type Pair = { classArmId: string; subjectId: string };
export const pairKey = (pair: Pair) => `${pair.classArmId}:${pair.subjectId}`;

/// The arms among `armIds` that are live (not archived, in a class that is not archived) in the branch, each with its class.
export async function liveArms(db: Prisma.TransactionClient, branchId: string, armIds: readonly string[]): Promise<Map<string, string>> {
  if (armIds.length === 0) return new Map();
  const rows = await db.classArm.findMany({
    where: { id: { in: [...new Set(armIds)] }, branchId, archivedAt: null, classGroup: { archivedAt: null } },
    select: { id: true, classGroupId: true },
  });
  return new Map(rows.map((r) => [r.id, r.classGroupId]));
}

/// What is wrong with each pair, by `pairKey`; a pair that is fine is not in the map. The checks run in the order "Assign" always reported them (subject, arm, offering). A few queries for any
/// number of pairs.
export async function pairProblems(
  db: Prisma.TransactionClient,
  branchId: string,
  pairs: readonly Pair[],
): Promise<Map<string, PairProblem>> {
  const problems = new Map<string, PairProblem>();
  if (pairs.length === 0) return problems;
  const subjects = new Set(
    (
      await db.subject.findMany({
        where: { id: { in: [...new Set(pairs.map((p) => p.subjectId))] }, branchId, archivedAt: null },
        select: { id: true },
      })
    ).map((s) => s.id),
  );
  const arms = await liveArms(
    db,
    branchId,
    pairs.map((p) => p.classArmId),
  );
  const offered = new Map(
    (
      await db.subjectOffering.findMany({
        where: { branchId, classGroupId: { in: [...new Set(arms.values())] }, subjectId: { in: [...subjects] } },
        select: { classGroupId: true, subjectId: true, ...offeringRule },
      })
    ).map((o) => [`${o.classGroupId}:${o.subjectId}`, o]),
  );
  const categories = new Map(
    (await db.classArm.findMany({ where: { id: { in: [...arms.keys()] } }, select: { id: true, categoryId: true } })).map((a) => [
      a.id,
      a.categoryId,
    ]),
  );
  for (const pair of pairs) {
    const group = arms.get(pair.classArmId);
    if (!subjects.has(pair.subjectId)) problems.set(pairKey(pair), "SUBJECT_MISSING");
    else if (!group) problems.set(pairKey(pair), "ARM_MISSING");
    else {
      const offering = offered.get(`${group}:${pair.subjectId}`);
      if (!offering) problems.set(pairKey(pair), "NOT_OFFERED");
      else if (!offeredTo(offering, categories.get(pair.classArmId) ?? null)) problems.set(pairKey(pair), "NOT_FOR_ARM");
    }
  }
  return problems;
}
