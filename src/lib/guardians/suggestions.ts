import { GuardianSuggestionStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { classLabel } from "@/lib/academics/class-label";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { teachingArms, type TeachingArm } from "@/lib/academics/teaching";
import { mayAdminister, resolveBranchRole, type AdminScope } from "@/lib/auth/branch-access";
import { namesOf, noticeGuardianSuggestion } from "@/lib/notifications/staff-notices";
import { CURRENT_PLACE, placedIn } from "@/lib/students/visibility";
import { GUARDIAN_NOT_FOUND, GuardianError, cleanName, findOrCreateGuardian, guardianInScope } from "./service";
import { LINK_TRANSACTION, PUPIL_NOT_FOUND, linkChildren } from "./linking";
import { cleanEmail, cleanPhone, phoneKey } from "./rules";
import { noteFor } from "./relationship-note";
import type { DecisionBody, SuggestionBody } from "./suggestion-input";
import {
  OPEN_SUGGESTIONS_PER_TEACHER,
  SEARCH_MIN_LETTERS,
  SEARCH_SHOWN,
  phoneHint,
  type SuggestionPupilView,
  type SuggestionView,
} from "./suggestion-rules";

// Class teachers suggest guardians; an administrator approves (task 0194). Every function here decides who may do what itself, because the routes do not know the pupils' branch until the
// pupils are read: the branch is NEVER taken from the request. A pupil who is unknown, archived, in another branch or not in a class the caller is class teacher of is the same 404.

type Tx = Prisma.TransactionClient;

export const SUGGESTION_NOT_FOUND = "Suggestion not found.";
const SWITCHED_OFF = "Class teachers cannot suggest guardians in this branch. An administrator can turn it on in Settings.";
const FOR_ADMINISTRATORS = "You administer this branch: add the guardian yourself, in Users > Guardians.";
const FOR_CLASS_TEACHERS = "Only a class teacher can suggest a guardian.";

const audit = (tx: Tx, actorUserId: string, action: string, targetId: string, afterValue: Prisma.InputJsonValue) =>
  tx.auditLog.create({ data: { actorUserId, action, targetType: "GuardianSuggestion", targetId, afterValue } });

/// The caller as a class teacher of this branch: the arms they are class teacher of, or why not. Checks the branch's setting last, so a person who is not a class teacher is not told
/// anything about it.
async function teacherInBranch(userId: string, branchId: string): Promise<TeachingArm[]> {
  const role = await resolveBranchRole(userId, branchId);
  if (!role) throw new GuardianError(PUPIL_NOT_FOUND, 404, "NOT_FOUND");
  if (role === Role.ADMIN) throw new GuardianError(FOR_ADMINISTRATORS, 403, "FORBIDDEN");
  const arms = role === Role.TEACHING_STAFF ? (await teachingArms(userId, [branchId])).filter((a) => a.isClassTeacher) : [];
  if (arms.length === 0) throw new GuardianError(FOR_CLASS_TEACHERS, 403, "FORBIDDEN");
  if (!(await staffPermissionsOf(branchId)).classTeacherSuggestGuardians) throw new GuardianError(SWITCHED_OFF, 403, "FORBIDDEN");
  return arms;
}

// --- The class teacher's search for a guardian who is already here ---

export type GuardianHint = { id: string; name: string; phoneHint: string | null };

/// Guardians of this branch whose NAME holds every word typed (at least SEARCH_MIN_LETTERS letters), at most SEARCH_SHOWN, each with only the last 4 digits of their phone. Never the
/// e-mail, never their children, and not searchable by phone or e-mail (that would let a teacher test whether a number is a guardian here).
export async function searchForTeacher(userId: string, branchId: string, q: string): Promise<GuardianHint[]> {
  await teacherInBranch(userId, branchId);
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (words.join("").length < SEARCH_MIN_LETTERS) return [];
  const rows = await prisma.guardian.findMany({
    where: {
      archivedAt: null,
      children: { some: { branchId } },
      AND: words.map((word) => ({ name: { contains: word, mode: Prisma.QueryMode.insensitive } })),
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: SEARCH_SHOWN,
    select: { id: true, name: true, phone: true },
  });
  return rows.map((g) => ({ id: g.id, name: g.name, phoneHint: phoneHint(g.phone) }));
}

// --- Sending ---

/// Sends a suggestion. Answers its id, or throws a `GuardianError` (404 for any pupil that is not the caller's to suggest for; 403 for the setting; 409 for the limits and repeats).
export async function createSuggestion(userId: string, input: SuggestionBody): Promise<{ id: string; branchId: string; pupils: number }> {
  const ids = input.pupils.map((p) => p.studentId);
  const found = await prisma.studentRecord.findMany({ where: { id: { in: ids }, archivedAt: null }, select: { id: true, branchId: true } });
  const branches = new Set(found.map((p) => p.branchId));
  if (found.length !== ids.length || branches.size !== 1) throw new GuardianError(PUPIL_NOT_FOUND, 404, "NOT_FOUND");
  const branchId = [...branches][0];
  const arms = await teacherInBranch(userId, branchId);

  // Every pupil must be placed NOW in a class the caller is class teacher of.
  const placed = await prisma.studentEnrollment.findMany({
    where: { branchId, studentId: { in: ids }, AND: [CURRENT_PLACE, placedIn(arms)] },
    select: { studentId: true },
  });
  if (new Set(placed.map((p) => p.studentId)).size !== ids.length) throw new GuardianError(PUPIL_NOT_FOUND, 404, "NOT_FOUND");

  if (input.guardianId) {
    const guardian = await prisma.guardian.findFirst({
      where: { id: input.guardianId, archivedAt: null, children: { some: { branchId } } },
      select: { id: true },
    });
    if (!guardian) throw new GuardianError(GUARDIAN_NOT_FOUND, 404, "NOT_FOUND");
  }
  const person = input.guardianId
    ? { guardianId: input.guardianId, name: null, phone: null, email: null }
    : { guardianId: null, name: cleanName(input.name ?? ""), phone: cleanPhone(input.phone), email: cleanEmail(input.email) };

  const made = await prisma.$transaction(async (tx) => {
    // One at a time for a teacher, so two sends together cannot both pass the count below.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`guardian-suggest:${userId}`}::text))`;
    const open = await tx.guardianSuggestion.findMany({
      where: { requestedById: userId, status: GuardianSuggestionStatus.PENDING },
      select: { guardianId: true, phone: true, email: true, pupils: { select: { studentId: true } } },
    });
    if (open.length >= OPEN_SUGGESTIONS_PER_TEACHER)
      throw new GuardianError(
        `You have ${OPEN_SUGGESTIONS_PER_TEACHER} suggestions waiting. Wait for an administrator to answer some, or withdraw one.`,
        409,
        "CONFLICT",
      );
    const key = phoneKey(person.phone);
    const repeats = open.some(
      (o) =>
        o.pupils.some((p) => ids.includes(p.studentId)) &&
        (person.guardianId
          ? o.guardianId === person.guardianId
          : o.guardianId === null && ((key !== null && phoneKey(o.phone) === key) || (person.email !== null && o.email === person.email))),
    );
    if (repeats)
      throw new GuardianError("You have already suggested this guardian for one of these pupils. It is waiting.", 409, "CONFLICT");
    if (person.guardianId) {
      const already = await tx.studentGuardian.count({ where: { guardianId: person.guardianId, studentId: { in: ids } } });
      if (already === ids.length)
        throw new GuardianError(
          ids.length === 1
            ? "That guardian is already this pupil's guardian."
            : "That guardian is already the guardian of every pupil you chose.",
          409,
          "CONFLICT",
        );
    }
    const row = await tx.guardianSuggestion.create({
      data: {
        branchId,
        requestedById: userId,
        ...person,
        note: input.note?.trim() || null,
        pupils: {
          create: input.pupils.map((p) => ({
            studentId: p.studentId,
            relationship: p.relationship ?? null,
            relationshipNote: noteFor(p.relationship, p.relationshipNote),
          })),
        },
      },
      select: { id: true },
    });
    await audit(tx, userId, "GUARDIAN_SUGGESTED", row.id, { branchId, pupils: ids.length, existingGuardian: person.guardianId !== null });
    return row;
  });

  // Told to the branch's administrators once it is saved; never fails the suggestion.
  await noticeGuardianSuggestion({ actorUserId: userId, branchId, suggestionId: made.id, pupils: ids.length });
  return { id: made.id, branchId, pupils: ids.length };
}

// --- Reading ---

const fullName = (s: { firstName: string; middleName: string | null; lastName: string }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

const viewSelect = {
  id: true,
  status: true,
  branchId: true,
  requestedById: true,
  decidedById: true,
  guardianId: true,
  name: true,
  phone: true,
  email: true,
  note: true,
  createdAt: true,
  decidedAt: true,
  decisionReason: true,
  branch: { select: { id: true, name: true } },
  guardian: { select: { id: true, name: true, phone: true, email: true } },
  pupils: {
    orderBy: [{ student: { firstName: "asc" as const } }, { student: { lastName: "asc" as const } }, { id: "asc" as const }],
    select: {
      studentId: true,
      relationship: true,
      relationshipNote: true,
      student: {
        select: {
          firstName: true,
          middleName: true,
          lastName: true,
          admissionNo: true,
          enrollments: { orderBy: { enrolledAt: "desc" as const }, take: 1, select: { className: true, arm: true } },
        },
      },
    },
  },
} satisfies Prisma.GuardianSuggestionSelect;

const ALSO_SHOWN = 6;

async function viewsOf(
  rows: Prisma.GuardianSuggestionGetPayload<{ select: typeof viewSelect }>[],
  forAdministrator: boolean,
): Promise<SuggestionView[]> {
  const people = await namesOf(
    rows.flatMap((r) => [
      { branchId: r.branchId, userId: r.requestedById },
      ...(r.decidedById ? [{ branchId: r.branchId, userId: r.decidedById }] : []),
    ]),
  );
  // An administrator deciding about an existing guardian is told who they are already guardian of in this branch.
  const also = new Map<string, string[]>();
  const waiting = rows.filter((r) => forAdministrator && r.guardianId && r.status === GuardianSuggestionStatus.PENDING);
  if (waiting.length > 0) {
    const links = await prisma.studentGuardian.findMany({
      where: { guardianId: { in: waiting.map((r) => r.guardianId!) }, branchId: { in: [...new Set(waiting.map((r) => r.branchId))] } },
      orderBy: { createdAt: "asc" },
      select: { guardianId: true, branchId: true, student: { select: { firstName: true, lastName: true } } },
    });
    for (const l of links) {
      const key = `${l.guardianId}|${l.branchId}`;
      const names = also.get(key) ?? [];
      names.push(`${l.student.firstName} ${l.student.lastName}`);
      also.set(key, names);
    }
  }
  return rows.map((r) => {
    const g = r.guardian;
    const alsoGuardianOf = g ? (also.get(`${g.id}|${r.branchId}`) ?? []) : [];
    return {
      id: r.id,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionReason: r.decisionReason,
      note: r.note,
      branch: r.branch,
      requestedBy: people(r.branchId, r.requestedById),
      decidedBy: r.decidedById ? people(r.branchId, r.decidedById) : null,
      guardian: g
        ? forAdministrator
          ? {
              id: g.id,
              name: g.name,
              phone: g.phone,
              email: g.email,
              isNew: false,
              alsoGuardianOf: alsoGuardianOf
                .slice(0, ALSO_SHOWN)
                .concat(alsoGuardianOf.length > ALSO_SHOWN ? [`${alsoGuardianOf.length - ALSO_SHOWN} more`] : []),
            }
          : { id: g.id, name: g.name, phone: phoneHint(g.phone), email: null, isNew: false, alsoGuardianOf: [] }
        : { id: null, name: r.name ?? "", phone: r.phone, email: r.email, isNew: true, alsoGuardianOf: [] },
      pupils: r.pupils.map((p): SuggestionPupilView => ({
        studentId: p.studentId,
        name: fullName(p.student),
        admissionNo: p.student.admissionNo,
        className: p.student.enrollments[0] ? classLabel(p.student.enrollments[0].className, p.student.enrollments[0].arm) : null,
        relationship: p.relationship,
        relationshipNote: p.relationshipNote,
      })),
    };
  });
}

const LISTED = 100;

/// The caller's own suggestions, newest first, with where each stands. Nobody else's.
export async function mySuggestions(userId: string): Promise<SuggestionView[]> {
  const rows = await prisma.guardianSuggestion.findMany({
    where: { requestedById: userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: LISTED,
    select: viewSelect,
  });
  return viewsOf(rows, false);
}

/// The suggestions of the branches an administrator administers: the waiting ones oldest first (a queue), or the decided ones newest first.
export async function suggestionsToReview(scope: AdminScope, status: "waiting" | "decided"): Promise<SuggestionView[]> {
  const rows = await prisma.guardianSuggestion.findMany({
    where: {
      ...(scope.superAdmin ? {} : { branchId: { in: [...scope.branchIds] } }),
      status:
        status === "waiting"
          ? GuardianSuggestionStatus.PENDING
          : { in: [GuardianSuggestionStatus.APPROVED, GuardianSuggestionStatus.DECLINED] },
    },
    orderBy: status === "waiting" ? [{ createdAt: "asc" }, { id: "asc" }] : [{ decidedAt: "desc" }, { id: "desc" }],
    take: LISTED,
    select: viewSelect,
  });
  return viewsOf(rows, true);
}

/// How many suggestions wait in the branches an administrator administers: the number on the Approvals tab.
export async function waitingSuggestions(scope: AdminScope): Promise<number> {
  return prisma.guardianSuggestion.count({
    where: { status: GuardianSuggestionStatus.PENDING, ...(scope.superAdmin ? {} : { branchId: { in: [...scope.branchIds] } }) },
  });
}

// --- Deciding ---

/// An administrator of the suggestion's branch (or a superadmin) approves or declines the whole suggestion. A suggestion of a branch they do not administer is the same 404 as an unknown one;
/// their own is refused (someone else decides it). The status moves from PENDING with a compare-and-set INSIDE the transaction that does the work, so two administrators cannot both decide it
/// and a failure while linking leaves it waiting. Approving does what Add guardian does: the guardian (a guardian with the same whole phone or e-mail and name is reused) with every pupil.
export async function decideSuggestion(
  scope: AdminScope,
  adminUserId: string,
  id: string,
  input: DecisionBody,
): Promise<{ status: "APPROVED" | "DECLINED"; guardianId: string | null; added: number }> {
  return prisma.$transaction(async (tx) => {
    const s = await tx.guardianSuggestion.findUnique({
      where: { id },
      select: {
        id: true,
        branchId: true,
        requestedById: true,
        status: true,
        guardianId: true,
        name: true,
        phone: true,
        email: true,
        pupils: true,
      },
    });
    if (!s || !mayAdminister(scope, s.branchId)) throw new GuardianError(SUGGESTION_NOT_FOUND, 404, "NOT_FOUND");
    if (s.requestedById === adminUserId) throw new GuardianError("Someone else decides your own suggestion.", 403, "FORBIDDEN");
    const decided = input.decision === "approve" ? GuardianSuggestionStatus.APPROVED : GuardianSuggestionStatus.DECLINED;
    const moved = await tx.guardianSuggestion.updateMany({
      where: { id, status: GuardianSuggestionStatus.PENDING },
      data: { status: decided, decidedById: adminUserId, decidedAt: new Date(), decisionReason: input.reason?.trim() || null },
    });
    if (moved.count === 0) throw new GuardianError("Someone has already answered this suggestion.", 409, "CONFLICT");

    if (input.decision === "decline") {
      await audit(tx, adminUserId, "GUARDIAN_SUGGESTION_DECLINED", id, { branchId: s.branchId, pupils: s.pupils.length });
      return { status: "DECLINED" as const, guardianId: null, added: 0 };
    }

    if (s.pupils.length === 0) throw new GuardianError("None of these pupils is here any more.", 409, "CONFLICT");
    const stillHere = await tx.studentRecord.count({ where: { id: { in: s.pupils.map((p) => p.studentId) }, branchId: s.branchId } });
    if (stillHere !== s.pupils.length)
      throw new GuardianError(
        "A pupil of this suggestion is no longer in this branch. Decline it and add the guardian yourself.",
        409,
        "CONFLICT",
      );

    let guardianId: string;
    if (s.guardianId) {
      const guardian = await tx.guardian.findFirst({
        where: { id: s.guardianId, archivedAt: null, ...guardianInScope(scope) },
        select: { id: true },
      });
      if (!guardian)
        throw new GuardianError("That guardian is not available any more. Decline this and add them yourself.", 409, "CONFLICT");
      guardianId = guardian.id;
    } else {
      guardianId = (await findOrCreateGuardian(tx, scope, { name: s.name ?? "", phone: s.phone, email: s.email }, adminUserId)).id;
    }
    const added = await linkChildren(
      tx,
      scope,
      guardianId,
      s.pupils.map((p) => ({
        studentId: p.studentId,
        relationship: p.relationship ?? undefined,
        relationshipNote: p.relationshipNote,
      })),
      adminUserId,
    );
    await audit(tx, adminUserId, "GUARDIAN_SUGGESTION_APPROVED", id, { branchId: s.branchId, guardianId, pupils: s.pupils.length, added });
    return { status: "APPROVED" as const, guardianId, added };
  }, LINK_TRANSACTION);
}

/// The sender takes a waiting suggestion back. Only their own (another teacher's is the same 404 as an unknown one); one already answered is a 409.
export async function withdrawSuggestion(userId: string, id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const own = await tx.guardianSuggestion.findFirst({ where: { id, requestedById: userId }, select: { id: true, branchId: true } });
    if (!own) throw new GuardianError(SUGGESTION_NOT_FOUND, 404, "NOT_FOUND");
    const moved = await tx.guardianSuggestion.updateMany({
      where: { id, status: GuardianSuggestionStatus.PENDING },
      data: { status: GuardianSuggestionStatus.WITHDRAWN, decidedAt: new Date() },
    });
    if (moved.count === 0) throw new GuardianError("This suggestion has already been answered.", 409, "CONFLICT");
    await audit(tx, userId, "GUARDIAN_SUGGESTION_WITHDRAWN", id, { branchId: own.branchId });
  });
}

/// Whether a class teacher may suggest guardians in this branch right now, for the screen that shows the button. The routes decide again.
export async function maySuggestIn(userId: string, branchId: string): Promise<boolean> {
  try {
    await teacherInBranch(userId, branchId);
    return true;
  } catch (error) {
    if (error instanceof GuardianError) return false;
    throw error;
  }
}
