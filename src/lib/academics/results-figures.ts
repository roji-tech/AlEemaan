import { optionalCounts } from "@/lib/academics/optional-subjects";
import { ResultStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { approverScope } from "@/lib/academics/approver-scope";
import { entryOptions } from "@/lib/academics/results";
import { addMarks, marksOf, pupilsByArm, statusRows, termNow, type MarksCount } from "@/lib/academics/staff-overview";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { CURRENT_PLACE } from "@/lib/students/visibility";

// The figures above the tabs of the Results page (task 0140): read only, one branch and its current term, and only what the person may already see there. Marks are counted over the same
// class and subject pairs the entry dropdown offers; where marks stand follows the review queue for an administrator or approver; report cards, the classes whose cards they may read.

export type ResultFigures = {
  term: { label: string; session: string | null } | null;
  /// `null`: nothing for this person to enter.
  marks: MarksCount | null;
  /// The pairs behind `marks` are every one the branch has (an administrator).
  everyPair: boolean;
  /// Where the term's marks stand, and whose: the branch's, those of the classes this person approves, or their own pairs.
  stages: { draft: number; submitted: number; approved: number; published: number } | null;
  stagesOf: "branch" | "approving" | "mine";
  /// Pupils with a published result this term, of the pupils there now; `null` when there is no class whose cards they read.
  reports: { ready: number; pupils: number } | null;
};

const NOTHING: ResultFigures = { term: null, marks: null, everyPair: false, stages: null, stagesOf: "mine", reports: null };
const PUBLISHED: ResultStatus[] = ["PUBLISHED", "LOCKED"];

async function everyArm(branchId: string): Promise<string[]> {
  const arms = await prisma.classArm.findMany({
    where: { branchId, archivedAt: null, classGroup: { archivedAt: null } },
    select: { id: true },
  });
  return arms.map((a) => a.id);
}

/// Where the marks of a term stand in the whole branch, or in the given arms of it.
async function stagesIn(branchId: string, periodId: string, armIds: string[] | null) {
  const found = await prisma.result.groupBy({
    by: ["status"],
    where: { branchId, periodId, student: LIVE_PUPIL, ...(armIds ? { classArmId: { in: armIds } } : {}) },
    _count: { _all: true },
  });
  const of = (...statuses: ResultStatus[]) => found.filter((f) => statuses.includes(f.status)).reduce((n, f) => n + f._count._all, 0);
  return { draft: of("DRAFT"), submitted: of("SUBMITTED"), approved: of("APPROVED"), published: of(...PUBLISHED) };
}

export async function resultsFigures(userId: string, role: Role, branchId: string): Promise<ResultFigures> {
  const { session, term } = await termNow(branchId);
  if (!term) return NOTHING;
  const [options, scope] = await Promise.all([entryOptions(userId, role, branchId), approverScope(branchId, userId)]);
  const cardArms = options.viewableArmIds ?? (await everyArm(branchId));
  const pairArms = [...new Set(options.pairs.map((p) => p.classArmId))];
  const [pupils, rows, optional] = await Promise.all([
    pupilsByArm([...new Set([...pairArms, ...cardArms])]),
    statusRows([term.id], pairArms),
    optionalCounts(pairArms),
  ]);
  const marks =
    options.pairs.length > 0
      ? options.pairs
          .map((p) =>
            // An optional subject expects marks only for the pupils who take it (task 0148).
            marksOf(rows, p.classArmId, p.subjectId, optional.get(`${p.classArmId}|${p.subjectId}`) ?? pupils.get(p.classArmId) ?? 0),
          )
          .reduce(addMarks)
      : null;

  const stagesOf = role === Role.ADMIN || (scope.approver && scope.general) ? "branch" : scope.armIds.size > 0 ? "approving" : "mine";
  const stages =
    stagesOf === "mine"
      ? marks && { draft: marks.draft, submitted: marks.submitted, approved: marks.approved, published: marks.published }
      : await stagesIn(branchId, term.id, stagesOf === "branch" ? null : [...scope.armIds]);

  const reports =
    cardArms.length === 0
      ? null
      : {
          pupils: cardArms.reduce((n, id) => n + (pupils.get(id) ?? 0), 0),
          ready: await prisma.studentEnrollment.count({
            where: {
              ...CURRENT_PLACE,
              classArmId: { in: cardArms },
              student: { ...LIVE_PUPIL, results: { some: { periodId: term.id, status: { in: PUBLISHED } } } },
            },
          }),
        };

  return { term: { label: term.label, session }, marks, everyPair: role === Role.ADMIN, stages, stagesOf, reports };
}
