import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminScope, resolveBranchRole } from "@/lib/auth/branch-access";
import { classLabel } from "@/lib/academics/class-label";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { pupilChangesEmail } from "@/lib/email/messages";
import { sendEmailQuietly } from "@/lib/email/transport";
import { CURRENT_PLACE } from "@/lib/students/visibility";

// Telling administrators what a class teacher did to a pupil (task 0153): a notice in the app for every superadmin and administrator of the pupil's branch, and at most one e-mail an hour
// for each teacher and branch, which names no pupil. A notice keeps the names of what changed, never the values. It is written after the change is saved and never fails that change.

export type PupilNoticeKind = "PUPIL_ADDED" | "PUPIL_CHANGED" | "PUPIL_PHOTO";
/// What a notice can be about: a pupil changed by a class teacher, or a guardian a class teacher suggested (task 0194).
export type NoticeKind = PupilNoticeKind | "GUARDIAN_SUGGESTED";

const EMAIL_EVERY_MS = 60 * 60 * 1000;
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
/// A photograph given while the pupil was being added is part of adding them.
const ADDED_COVERS_PHOTO_MS = 10 * 60 * 1000;
const LISTED = 30;

/// Superadmins (who hold an active membership, as signing in needs) and the branch's active administrators, without the person who acted.
const administratorsOf = (branchId: string, except: string) =>
  prisma.user.findMany({
    where: {
      id: { not: except },
      OR: [
        { isSuperAdmin: true, memberships: { some: { deactivatedAt: null } } },
        { memberships: { some: { branchId, role: Role.ADMIN, deactivatedAt: null } } },
      ],
    },
    select: { id: true, email: true },
  });

/// A person's name as the branch knows them: their staff record there, else their account.
export async function namesOf(
  pairs: readonly { branchId: string; userId: string }[],
): Promise<(branchId: string, userId: string) => string> {
  const userIds = [...new Set(pairs.map((p) => p.userId))];
  const [records, users] = await Promise.all([
    prisma.staffRecord.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, branchId: true, title: true, firstName: true, lastName: true },
    }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
  ]);
  return (branchId, userId) => {
    const record = records.find((r) => r.userId === userId && r.branchId === branchId);
    if (record) return [record.title, record.firstName, record.lastName].filter(Boolean).join(" ");
    return users.find((u) => u.id === userId)?.name ?? "A class teacher";
  };
}

/// Writes the notices for something `actorUserId` did to a pupil; nothing when the actor runs the branch themself. Answers what is left to do once the response has gone: sending the
/// e-mails, if any. Never throws.
export async function noticePupilChange(input: {
  actorUserId: string;
  studentId: string;
  kind: PupilNoticeKind;
  /// The names of the fields that changed (never their values).
  changed?: readonly string[];
}): Promise<() => Promise<void>> {
  const nothing = async () => {};
  try {
    const pupil = await prisma.studentRecord.findUnique({
      where: { id: input.studentId },
      select: {
        branchId: true,
        branch: { select: { name: true } },
        enrollments: {
          where: CURRENT_PLACE,
          take: 1,
          select: { classArm: { select: { name: true, isDefault: true, classGroup: { select: { name: true } } } } },
        },
      },
    });
    if (!pupil) return nothing;
    const { branchId } = pupil;
    if ((await resolveBranchRole(input.actorUserId, branchId)) === Role.ADMIN) return nothing;
    const to = await administratorsOf(branchId, input.actorUserId);
    if (to.length === 0) return nothing;

    const arm = pupil.enrollments[0]?.classArm;
    const detail = { className: arm ? classLabel(arm.classGroup.name, arm) : null, changed: [...(input.changed ?? [])] };
    const now = Date.now();
    const mail = await prisma.$transaction(async (tx) => {
      // One at a time for a teacher and branch, so two saves together cannot both decide to send the hour's e-mail.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`staff-notice:${branchId}:${input.actorUserId}`}::text))`;
      const mine = { branchId, actorUserId: input.actorUserId };
      if (
        input.kind === "PUPIL_PHOTO" &&
        (await tx.staffNotification.count({
          where: { ...mine, studentId: input.studentId, kind: "PUPIL_ADDED", createdAt: { gt: new Date(now - ADDED_COVERS_PHOTO_MS) } },
        })) > 0
      )
        return false;
      const recent = await tx.staffNotification.count({ where: { ...mine, createdAt: { gt: new Date(now - EMAIL_EVERY_MS) } } });
      await tx.staffNotification.createMany({
        data: to.map((person) => ({ ...mine, userId: person.id, studentId: input.studentId, kind: input.kind, detail })),
      });
      await tx.staffNotification.deleteMany({ where: { branchId, createdAt: { lt: new Date(now - KEEP_MS) } } });
      return recent === 0;
    });
    if (!mail || !(await staffPermissionsOf(branchId)).emailAdminsOfPupilChanges) return nothing;
    const teacher = (await namesOf([{ branchId, userId: input.actorUserId }]))(branchId, input.actorUserId);
    return async () => {
      for (const person of to)
        if (person.email) await sendEmailQuietly(pupilChangesEmail(person.email, { teacher, branch: pupil.branch.name }));
    };
  } catch (error) {
    console.error("[STAFF_NOTICE_ERROR]", error);
    return nothing;
  }
}

/// Tells the branch's administrators that a class teacher suggested a guardian (task 0194): a notice in the app, none by e-mail. The notice holds the suggestion's id and how many pupils, never a
/// name or a number. Written after the suggestion is saved; never throws.
export async function noticeGuardianSuggestion(input: {
  actorUserId: string;
  branchId: string;
  suggestionId: string;
  pupils: number;
}): Promise<void> {
  try {
    const to = await administratorsOf(input.branchId, input.actorUserId);
    if (to.length === 0) return;
    await prisma.staffNotification.createMany({
      data: to.map((person) => ({
        userId: person.id,
        branchId: input.branchId,
        actorUserId: input.actorUserId,
        kind: "GUARDIAN_SUGGESTED",
        detail: { suggestionId: input.suggestionId, pupils: input.pupils },
      })),
    });
  } catch (error) {
    console.error("[STAFF_NOTICE_ERROR]", error);
  }
}

/// A person's own notices, newest first, for the branches they still administer.
async function mineWhere(userId: string) {
  const scope = await adminScope(userId);
  return { userId, ...(scope.superAdmin ? {} : { branchId: { in: [...scope.branchIds] } }) };
}

export async function noticesFor(userId: string) {
  const where = await mineWhere(userId);
  const [rows, unread] = await Promise.all([
    prisma.staffNotification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: LISTED,
      include: { student: { select: { firstName: true, lastName: true } }, branch: { select: { name: true } } },
    }),
    prisma.staffNotification.count({ where: { ...where, readAt: null } }),
  ]);
  const name = await namesOf(rows.map((r) => ({ branchId: r.branchId, userId: r.actorUserId })));
  return {
    unread,
    items: rows.map((r) => {
      const detail = (r.detail ?? {}) as { className?: string | null; changed?: string[]; pupils?: number };
      return {
        id: r.id,
        kind: r.kind as NoticeKind,
        read: r.readAt !== null,
        at: r.createdAt.toISOString(),
        actor: name(r.branchId, r.actorUserId),
        studentId: r.studentId,
        student: r.student ? `${r.student.firstName} ${r.student.lastName}` : null,
        className: detail.className ?? null,
        changed: detail.changed ?? [],
        pupils: detail.pupils ?? null,
        branch: r.branch.name,
      };
    }),
  };
}

/// Marks the person's own notices read: the named ones, or all of them.
export async function markNoticesRead(userId: string, which: readonly string[] | "all"): Promise<number> {
  const where = await mineWhere(userId);
  const done = await prisma.staffNotification.updateMany({
    where: { ...where, readAt: null, ...(which === "all" ? {} : { id: { in: [...which] } }) },
    data: { readAt: new Date() },
  });
  return done.count;
}
