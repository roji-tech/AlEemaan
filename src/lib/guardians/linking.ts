import { classLabel } from "@/lib/academics/class-label";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { mayAdminister, type AdminScope } from "@/lib/auth/branch-access";
import { withPhotos } from "@/lib/photos/service";
import { GuardianError, linkGuardian, type GuardianCard } from "./service";
import { mayManageLink } from "./rules";
import type { ChildLink } from "./link-input";

// Connecting pupils to a guardian from Users > Guardians (task 0185): several at once, all or nothing. Unlike the pupil-side routes there is no one branch to guard at the door, so EVERY pupil
// named is checked here against the caller's scope before anything is written.

type Tx = Prisma.TransactionClient;

export const PUPIL_NOT_FOUND = "No such pupil.";
/// Enough for a slow database: up to MAX_CHILDREN_AT_ONCE pupils, several statements each.
export const LINK_TRANSACTION = { maxWait: 10_000, timeout: 30_000 };

const fullName = (s: { firstName: string; middleName: string | null; lastName: string }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

/// Links every pupil in `children` to the guardian, or throws (and so, inside a transaction, writes nothing): a pupil who is unknown or in a branch the caller does not administer is the same
/// 404 (naming neither), an archived one a 409. A pupil already linked is left as they are unless a relationship or the main contact was chosen; a block is never lifted here.
/// Answers how many were newly linked.
export async function linkChildren(
  tx: Tx,
  scope: AdminScope,
  guardianId: string,
  children: readonly ChildLink[],
  actorUserId: string,
): Promise<number> {
  const ids = children.map((c) => c.studentId);
  const pupils = await tx.studentRecord.findMany({
    where: { id: { in: ids } },
    select: { id: true, branchId: true, archivedAt: true, firstName: true, middleName: true, lastName: true },
  });
  if (pupils.length !== ids.length || pupils.some((p) => !mayManageLink(scope, p.branchId)))
    throw new GuardianError(PUPIL_NOT_FOUND, 404, "NOT_FOUND");
  const archived = pupils.find((p) => p.archivedAt);
  if (archived) throw new GuardianError(`Restore ${fullName(archived)} before changing their guardians.`, 409, "CONFLICT");

  const linked = new Set(
    (await tx.studentGuardian.findMany({ where: { guardianId, studentId: { in: ids } }, select: { studentId: true } })).map(
      (l) => l.studentId,
    ),
  );
  const branchOf = new Map(pupils.map((p) => [p.id, p.branchId]));
  for (const child of children) {
    if (linked.has(child.studentId) && child.relationship === undefined && !child.isMain) continue;
    await linkGuardian(tx, {
      studentId: child.studentId,
      branchId: branchOf.get(child.studentId)!,
      guardianId,
      relationship: child.relationship,
      relationshipNote: child.relationshipNote,
      isMain: child.isMain,
      actorUserId,
    });
  }
  return ids.length - linked.size;
}

export type PupilChoiceRow = {
  id: string;
  name: string;
  admissionNo: string;
  className: string | null;
  branchName: string;
  /// Who their guardians are already, the main contact first.
  guardians: string[];
  /// Already a child of the guardian asked about.
  linked: boolean;
};

export const PUPIL_CHOICES = 10;

/// The pupil search of the Guardians tab: live pupils in the branches the caller ADMINISTERS (not those they only teach in), whose names or admission number hold every word typed.
export async function pupilChoices(scope: AdminScope, q: string, guardianId?: string, branchId?: string): Promise<PupilChoiceRow[]> {
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (words.join("").length < 2) return [];
  // One branch asked for (task 0189): only if the caller administers it, else nothing is found (a branch that is not theirs is not told apart from one that does not exist).
  if (branchId && !mayAdminister(scope, branchId)) return [];
  const rows = await prisma.studentRecord.findMany({
    where: {
      archivedAt: null,
      ...(branchId ? { branchId } : scope.superAdmin ? {} : { branchId: { in: [...scope.branchIds] } }),
      AND: words.map((word) => ({
        OR: [
          { firstName: { contains: word, mode: Prisma.QueryMode.insensitive } },
          { middleName: { contains: word, mode: Prisma.QueryMode.insensitive } },
          { lastName: { contains: word, mode: Prisma.QueryMode.insensitive } },
          { admissionNo: { contains: word, mode: Prisma.QueryMode.insensitive } },
          { arabicText: { contains: word } },
        ],
      })),
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
    take: PUPIL_CHOICES,
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      admissionNo: true,
      branch: { select: { name: true } },
      enrollments: { orderBy: { enrolledAt: "desc" }, take: 1, select: { className: true, arm: true } },
      guardians: {
        orderBy: [{ isMain: "desc" }, { createdAt: "asc" }],
        select: { guardianId: true, guardian: { select: { name: true } } },
      },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    name: fullName(s),
    admissionNo: s.admissionNo,
    className: s.enrollments[0] ? classLabel(s.enrollments[0].className, s.enrollments[0].arm) : null,
    branchName: s.branch.name,
    guardians: s.guardians.filter((g) => g.guardianId !== guardianId).map((g) => g.guardian.name),
    linked: s.guardians.some((g) => g.guardianId === guardianId),
  }));
}

/// The branches the caller administers, for the branch filter of the pupil search (task 0189): every branch for a superadmin.
export async function administeredBranches(scope: AdminScope): Promise<{ id: string; name: string }[]> {
  return prisma.branch.findMany({
    where: scope.superAdmin ? {} : { id: { in: [...scope.branchIds] } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

/// The tab's cards with each named child's picture (one look-up for the whole page).
export async function withKidPhotos(cards: GuardianCard[]) {
  const children = await withPhotos(
    "student",
    cards.flatMap((g) => g.kids),
    (k) => k.studentId,
  );
  const pictures = new Map(children.map((k) => [k.studentId, k.photoUrl]));
  return cards.map((g) => ({ ...g, kids: g.kids.map((k) => ({ ...k, photoUrl: pictures.get(k.studentId) ?? null })) }));
}
