import { classLabel } from "@/lib/academics/class-label";
import { LIVE_PUPIL } from "@/lib/drafts/live";
import { SessionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { portalBaseFromAppUrl, readPortalConfig } from "@/lib/portals";
import type { AdminScope } from "@/lib/auth/branch-access";
import { mayActForGuardian } from "@/lib/guardians/rules";
import { formatCode, hashAccessCode, newAccessCode } from "./door";
import { codeOpens, codeStatusOf } from "./code-term";
import { currentTerms, type Term } from "./terms";

// Access codes (task 0113 D7, D8; task 0094 D7, D9). A pupil code is the pupil's; a guardian code is the GUARDIAN's (one per parent, whatever the number of children: the maintainer's
// "won't that be stressful?"). A code is shown ONCE, to print or copy; only its hash is kept. A new one stops the old one at once and ends its owner's open sessions (`portalVersion`).
// Audited without the code. The caller has checked the authority (routes: withBranch "administer" for a pupil or a class; `mayActForGuardian` for a guardian).

export const CLASS_SHEET_MAX = 100;

/// A code is made for a term (task 0186 D1): with none marked current there is nothing to make it for. Routes answer 409 with this sentence.
export class NoCurrentTerm extends Error {
  constructor(message = "Set the current term first, under Academics: an access code is for one term.") {
    super(message);
  }
}
export type Which = "pupil" | "guardian" | "both";

export type Slip = {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string | null;
  branchName: string;
  pupilCode?: string;
  /// The term the codes on this slip are for.
  term?: string;
  /// The guardian half: whose it is, the code when one was made now, the other children it opens, or a note saying which code to use.
  guardianName?: string;
  guardianCode?: string;
  family?: string[];
  guardianNote?: string;
};

/// Where each code is used: the student. and parent. sign-in pages of this school (null when that portal is off: the slip then says the school's own address).
export function signInAddresses(appUrl = process.env.APP_URL ?? ""): {
  pupil: string | null;
  guardian: string | null;
  school: string | null;
} {
  const { config } = readPortalConfig();
  const strip = (u: string | null) => (u ? `${u.replace(/^https?:\/\//, "")}/login` : null);
  let school: string | null = null;
  try {
    school = appUrl ? `${new URL(appUrl).host}/portal` : null;
  } catch {
    school = null;
  }
  return {
    pupil: strip(portalBaseFromAppUrl("student", appUrl, config)),
    guardian: strip(portalBaseFromAppUrl("parent", appUrl, config)),
    school,
  };
}

/// A pupil's codes as the Access codes dialog shows them: when the pupil code was made, and each guardian of the pupil with when their code was made, whether they are blocked from this
/// child, and whether this administrator may make their code.
export async function codeStatus(scope: AdminScope, studentId: string) {
  const s = await prisma.studentRecord.findUnique({
    where: { id: studentId },
    select: {
      firstName: true,
      lastName: true,
      pupilCodeAt: true,
      pupilCodePeriodId: true,
      branchId: true,
      branch: { select: { name: true, studentLoginEnabled: true, parentLoginEnabled: true, legacyPortalSecrets: true } },
      guardians: {
        orderBy: [{ isMain: "desc" }, { createdAt: "asc" }],
        select: {
          isMain: true,
          blockedAt: true,
          guardian: { select: { id: true, name: true, codeAt: true, codePeriodIds: true, children: { select: { branchId: true } } } },
        },
      },
    },
  });
  if (!s) return null;
  // Both codes are judged against THIS pupil's branch: the dialog is about opening this pupil.
  const terms = await currentTerms([s.branchId]);
  return {
    name: `${s.firstName} ${s.lastName}`,
    pupil: s.pupilCodeAt?.toISOString() ?? null,
    pupilCode: codeStatusOf(s.pupilCodeAt !== null, [s.pupilCodePeriodId], [s.branchId], terms),
    term: terms.get(s.branchId)?.label ?? null,
    guardians: s.guardians.map((l) => ({
      guardianId: l.guardian.id,
      name: l.guardian.name,
      isMain: l.isMain,
      blocked: l.blockedAt !== null,
      codeAt: l.guardian.codeAt?.toISOString() ?? null,
      code: codeStatusOf(l.guardian.codeAt !== null, l.guardian.codePeriodIds, [s.branchId], terms),
      canAct: mayActForGuardian(scope, [...new Set(l.guardian.children.map((c) => c.branchId))]),
    })),
    branch: {
      name: s.branch.name,
      studentOpen: s.branch.studentLoginEnabled,
      parentOpen: s.branch.parentLoginEnabled,
      legacy: s.branch.legacyPortalSecrets,
    },
    signIn: signInAddresses(),
  };
}

const PUPIL_SELECT = {
  id: true,
  branchId: true,
  firstName: true,
  lastName: true,
  admissionNo: true,
  branch: { select: { name: true } },
  enrollments: { orderBy: { enrolledAt: "desc" as const }, take: 1, select: { className: true, arm: true } },
  guardians: {
    where: { blockedAt: null, guardian: { archivedAt: null } },
    orderBy: [{ isMain: "desc" as const }, { createdAt: "asc" as const }],
    take: 1,
    select: {
      guardian: {
        select: {
          id: true,
          name: true,
          codeAt: true,
          codePeriodIds: true,
          children: {
            select: {
              branchId: true,
              blockedAt: true,
              studentId: true,
              student: { select: { firstName: true, lastName: true, archivedAt: true } },
            },
          },
        },
      },
    },
  },
};
type PupilRow = {
  id: string;
  branchId: string;
  firstName: string;
  lastName: string;
  admissionNo: string;
  branch: { name: string };
  enrollments: { className: string; arm: string | null }[];
  guardians: {
    guardian: {
      id: string;
      name: string;
      codeAt: Date | null;
      codePeriodIds: string[];
      children: {
        branchId: string;
        blockedAt: Date | null;
        studentId: string;
        student: { firstName: string; lastName: string; archivedAt: Date | null };
      }[];
    };
  }[];
};

const slipOf = (p: {
  id: string;
  firstName: string;
  lastName: string;
  admissionNo: string;
  branch: { name: string };
  enrollments: PupilRow["enrollments"];
}): Slip => {
  const e = p.enrollments[0];
  return {
    studentId: p.id,
    name: `${p.firstName} ${p.lastName}`,
    admissionNo: p.admissionNo,
    className: e ? classLabel(e.className, e.arm) : null,
    branchName: p.branch.name,
  };
};

/// The other children a guardian's code opens: their allowed links to live pupils, by name.
const otherChildren = (guardian: PupilRow["guardians"][number]["guardian"], exceptStudentId: string) =>
  guardian.children
    .filter((c) => c.studentId !== exceptStudentId && !c.blockedAt && !c.student.archivedAt)
    .map((c) => `${c.student.firstName} ${c.student.lastName}`);

type PupilWrite = { id: string; hash: string; at: Date; termId: string };
type GuardianWrite = { id: string; hash: string; at: Date; termIds: string[] };

async function commit(actorUserId: string, pupils: PupilWrite[], guardians: GuardianWrite[]) {
  await prisma.$transaction(async (tx) => {
    // One write per owner, raising its version: every session of that pupil or guardian made before ends at its next request.
    for (const p of pupils)
      await tx.studentRecord.update({
        where: { id: p.id },
        data: { pupilCodeHash: p.hash, pupilCodeAt: p.at, pupilCodePeriodId: p.termId, portalVersion: { increment: 1 } },
      });
    for (const g of guardians)
      await tx.guardian.update({
        where: { id: g.id },
        data: { codeHash: g.hash, codeAt: g.at, codePeriodIds: g.termIds, portalVersion: { increment: 1 } },
      });
    const audits = [
      ...pupils.map((p) => ({
        actorUserId,
        action: "ACCESS_CODE_REGENERATED",
        targetType: "StudentRecord",
        targetId: p.id,
        afterValue: { which: "pupil", sessionsEnded: true },
      })),
      ...guardians.map((g) => ({
        actorUserId,
        action: "GUARDIAN_CODE_ISSUED",
        targetType: "Guardian",
        targetId: g.id,
        afterValue: { sessionsEnded: true },
      })),
    ];
    if (audits.length > 0) await tx.auditLog.createMany({ data: audits });
  });
}

/// One pupil's new pupil code, from the Students screen ("forgot the code").
export async function regeneratePupilCode(actorUserId: string, studentId: string): Promise<Slip | null> {
  const pupil = await prisma.studentRecord.findFirst({ where: { id: studentId, ...LIVE_PUPIL }, select: PUPIL_SELECT });
  if (!pupil) return null;
  const term = (await currentTerms([pupil.branchId])).get(pupil.branchId);
  if (!term) throw new NoCurrentTerm();
  const code = newAccessCode();
  await commit(actorUserId, [{ id: pupil.id, hash: hashAccessCode(code, pupil.id, "pupil"), at: new Date(), termId: term.id }], []);
  return { ...slipOf(pupil), pupilCode: formatCode(code), term: term.label };
}

const termLabels = (terms: ReadonlyMap<string, Term>): string => [...new Set([...terms.values()].map((t) => t.label))].join(", ");

/// A guardian's new code (the caller checked `mayActForGuardian`): one code for all their children, named on the slip. Null when the guardian is unknown or archived.
export async function issueGuardianCode(actorUserId: string, guardianId: string) {
  const guardian = await prisma.guardian.findFirst({
    where: { id: guardianId, archivedAt: null },
    select: {
      id: true,
      name: true,
      children: {
        where: { blockedAt: null, student: LIVE_PUPIL },
        orderBy: { createdAt: "asc" },
        select: {
          student: {
            select: {
              id: true,
              branchId: true,
              firstName: true,
              lastName: true,
              admissionNo: true,
              branch: { select: { name: true } },
              enrollments: { orderBy: { enrolledAt: "desc" as const }, take: 1, select: { className: true, arm: true } },
            },
          },
        },
      },
    },
  });
  if (!guardian) return null;
  const terms = await currentTerms(guardian.children.map((c) => c.student.branchId));
  if (terms.size === 0)
    throw new NoCurrentTerm(
      guardian.children.length === 0
        ? "Link a pupil to this guardian first: a code is for the current term of their children's branch."
        : undefined,
    );
  const code = newAccessCode();
  const termIds = [...terms.values()].map((t) => t.id);
  await commit(actorUserId, [], [{ id: guardian.id, hash: hashAccessCode(code, guardian.id, "guardian"), at: new Date(), termIds }]);
  return {
    term: termLabels(terms),
    guardianId: guardian.id,
    guardianName: guardian.name,
    code: formatCode(code),
    children: guardian.children.map((c) => slipOf(c.student)),
  };
}

/// The live pupils of one class (or one arm) of the branch, in the branch's active session (any session when none is active): how many a class sheet would replace.
export async function classPupils(branchId: string, classGroupId: string, classArmId?: string): Promise<PupilRow[]> {
  const active = await prisma.academicSession.findFirst({
    where: { branchId, status: SessionStatus.ACTIVE, archivedAt: null },
    select: { id: true },
  });
  return prisma.studentRecord.findMany({
    where: {
      branchId,
      ...LIVE_PUPIL,
      enrollments: {
        some: { ...(active ? { sessionId: active.id } : {}), classArm: { classGroupId, ...(classArmId ? { id: classArmId } : {}) } },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    take: CLASS_SHEET_MAX + 1,
    select: PUPIL_SELECT,
  });
}

/// A class sheet (task 0113 D8): a new pupil code for every pupil (the dialog said how many it replaces), and for each pupil's main allowed guardian one code across the sheet. Brothers
/// and sisters on the sheet share it; a guardian who already holds a code keeps it (the slip says so); a guardian whose code this administrator may not make (children in a branch they
/// do not run) is left to the school office. So a parent never holds two codes.
export async function regenerateClass(actorUserId: string, scope: AdminScope, pupils: PupilRow[], which: Which): Promise<Slip[]> {
  const now = new Date();
  // Every branch a sheet's code could open: the sheet's pupils and their guardians' other children.
  const terms = await currentTerms(
    pupils.flatMap((p) => [p.branchId, ...(p.guardians[0]?.guardian.children.map((c) => c.branchId) ?? [])]),
  );
  if (pupils.some((p) => !terms.has(p.branchId))) throw new NoCurrentTerm();
  const pupilWrites: PupilWrite[] = [];
  const guardianWrites: GuardianWrite[] = [];
  const madeNow = new Map<string, { code: string; first: string }>();
  const slips: Slip[] = [];
  for (const pupil of pupils) {
    const term = terms.get(pupil.branchId)!;
    const slip: Slip = { ...slipOf(pupil), term: term.label };
    if (which !== "guardian") {
      const code = newAccessCode();
      pupilWrites.push({ id: pupil.id, hash: hashAccessCode(code, pupil.id, "pupil"), at: now, termId: term.id });
      slip.pupilCode = formatCode(code);
    }
    if (which !== "pupil") {
      const guardian = pupil.guardians[0]?.guardian;
      if (!guardian) {
        slip.guardianNote = "No guardian on record. Add one under the pupil's Guardians, then make their code.";
      } else {
        slip.guardianName = guardian.name;
        slip.family = otherChildren(guardian, pupil.id);
        const already = madeNow.get(guardian.id);
        if (already) {
          slip.guardianCode = formatCode(already.code);
          slip.guardianNote = `The same code as on ${already.first}'s slip: one code for all of ${guardian.name}'s children.`;
        } else if (guardian.codeAt && codeOpens(guardian.codePeriodIds, term.id)) {
          slip.guardianNote = "Use the guardian code you already have. Lost it? The school can make a new one.";
        } else if (!mayActForGuardian(scope, [...new Set(guardian.children.map((c) => c.branchId))])) {
          slip.guardianNote = "The school office will give the guardian code.";
        } else {
          const code = newAccessCode();
          madeNow.set(guardian.id, { code, first: `${pupil.firstName} ${pupil.lastName}` });
          const termIds = [...new Set(guardian.children.flatMap((c) => terms.get(c.branchId)?.id ?? []).concat(term.id))];
          guardianWrites.push({ id: guardian.id, hash: hashAccessCode(code, guardian.id, "guardian"), at: now, termIds });
          slip.guardianCode = formatCode(code);
        }
      }
    }
    slips.push(slip);
  }
  await commit(actorUserId, pupilWrites, guardianWrites);
  return slips;
}
