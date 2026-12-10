import { randomUUID } from "node:crypto";
import { Prisma, Role, StaffCategory } from "@prisma/client";
import { prisma } from "@/lib/db";
import { EVERY_BRANCH } from "@/lib/auth/branch-access";
import { STAFF_ROLES, ensureStaffRecord } from "@/lib/academics/staff-accounts";
import { copyStaffPhoto } from "@/lib/photos/service";
import { changeMemberIn, deactivateMemberIn, reactivateMemberIn, type MemberFailure } from "./service";

// One person's role in every branch, set together (task 0180, the maintainer, 2026-12-10: "an Admin in branch A and branch B and also an ordinary teaching or non-teaching staff in branch C").
// A superadmin's tool: the route lets nobody else in. All the changes happen or none do; each is audited by the same code the one-branch actions use. A pupil's or parent's membership, and a
// suspended or terminated one, are never changed here.

type Tx = Prisma.TransactionClient;

export type StaffRole = "ADMIN" | "TEACHING_STAFF" | "NON_TEACHING_STAFF";
export type BranchRole = {
  branchId: string;
  branchName: string;
  /// The staff role they hold there now; null when they have no active access.
  role: Role | null;
  /// Why this branch can't be changed here: a pupil or parent sign-in, or a suspension or termination (lifted on its own screen).
  locked: "PUPIL_OR_PARENT" | "UNDER_STANDING" | null;
};

const isStaffRole = (role: Role) => STAFF_ROLES.includes(role);

const membershipsOf = (db: Tx | typeof prisma, userId: string) =>
  db.membership.findMany({ where: { userId }, select: { id: true, branchId: true, role: true, deactivatedAt: true, standing: true } });

const lockOf = (m: { role: Role; standing: string }): BranchRole["locked"] =>
  !isStaffRole(m.role) ? "PUPIL_OR_PARENT" : m.standing !== "ACTIVE" ? "UNDER_STANDING" : null;

/// Every branch of the school with the person's role in it. `[membershipId]` is any one of their memberships. `null`: no such member.
export async function branchRolesOf(membershipId: string) {
  const named = await prisma.membership.findUnique({
    where: { id: membershipId },
    select: { userId: true, user: { select: { name: true, email: true, isSuperAdmin: true } } },
  });
  if (!named) return null;
  const [branches, held] = await Promise.all([
    prisma.branch.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
    membershipsOf(prisma, named.userId),
  ]);
  const byBranch = new Map(held.map((m) => [m.branchId, m]));
  return {
    userId: named.userId,
    name: named.user.name ?? named.user.email,
    isSuperAdmin: named.user.isSuperAdmin,
    branches: branches.map((b): BranchRole => {
      const m = byBranch.get(b.id);
      return { branchId: b.id, branchName: b.name, role: m && !m.deactivatedAt ? m.role : null, locked: m ? lockOf(m) : null };
    }),
  };
}

export type SetRolesFailure =
  | MemberFailure
  /// Someone would become an administrator of a branch, and the superadmin has not proven it is them.
  | "PROOF_NEEDED"
  /// A pupil's or parent's membership there.
  | "PUPIL_OR_PARENT";

export type SetRolesResult =
  { ok: true; changed: number; signedOut: boolean } | { ok: false; reason: SetRolesFailure; branchName?: string };

/// Thrown to undo everything done so far in the transaction.
class Refused extends Error {
  constructor(
    readonly reason: SetRolesFailure,
    readonly branchName?: string,
  ) {
    super(reason);
  }
}

/// Puts the person on a branch's staff list: their own record there already, an unlisted record with the same e-mail (linked), a copy of their record in another branch (task 0114's way, so
/// nothing is typed again), or a new one from the account. Returns the record a photograph should be copied from and to, when one was copied.
async function onStaffList(tx: Tx, actorUserId: string, userId: string, branchId: string, role: Role) {
  if ((await tx.staffRecord.count({ where: { branchId, userId } })) > 0) return null;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
  const there = user?.email
    ? await tx.staffRecord.count({
        where: { branchId, archivedAt: null, email: { equals: user.email, mode: Prisma.QueryMode.insensitive } },
      })
    : 0;
  const source = there
    ? null
    : await tx.staffRecord.findFirst({
        where: { userId, branchId: { not: null }, archivedAt: null, isDraft: false },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          personId: true,
          category: true,
          title: true,
          firstName: true,
          middleName: true,
          lastName: true,
          gender: true,
          dateOfBirth: true,
          phone: true,
          email: true,
          address: true,
          designation: true,
          qualification: true,
          corpsMember: true,
          role: true,
          employmentDate: true,
          nextOfKinName: true,
          nextOfKinRelationship: true,
          nextOfKinPhone: true,
          nextOfKinAddress: true,
        },
      });
  if (!source) {
    await ensureStaffRecord(tx, { userId, branchId, role, actorUserId, why: "branches and roles" });
    return null;
  }
  const { id, personId: known, category, ...details } = source;
  const personId = known ?? randomUUID();
  if (!known) await tx.staffRecord.update({ where: { id }, data: { personId } });
  const created = await tx.staffRecord.create({
    data: {
      ...details,
      // An administrator keeps the kind they are; a staff role says which kind they are here.
      category: role === Role.ADMIN ? category : role === Role.TEACHING_STAFF ? StaffCategory.TEACHING : StaffCategory.NON_TEACHING,
      branchId,
      userId,
      personId,
    },
    select: { id: true },
  });
  await tx.auditLog.create({
    data: {
      actorUserId,
      action: "STAFF_ADDED_TO_BRANCH",
      targetType: "StaffRecord",
      targetId: id,
      afterValue: { toBranchId: branchId, newRecordId: created.id, personId, why: "branches and roles" },
    },
  });
  return { from: id, to: created.id };
}

/// Sets the person's role in the branches named (`role: null` takes their access away there); branches not named are left alone. `proven`: the superadmin has just proven it is them.
export async function setBranchRoles(
  actorUserId: string,
  membershipId: string,
  wanted: { branchId: string; role: StaffRole | null }[],
  proven: boolean,
): Promise<SetRolesResult> {
  const photos: { from: string; to: string }[] = [];
  try {
    const done = await prisma.$transaction(async (tx) => {
      const named = await tx.membership.findUnique({ where: { id: membershipId }, select: { userId: true } });
      if (!named) throw new Refused("NOT_FOUND");
      const { userId } = named;
      if (userId === actorUserId) throw new Refused("SELF");
      // Two superadmins saving the same person at once queue here.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`branch-roles:${userId}`}::text))`;
      const branches = new Map(
        (await tx.branch.findMany({ where: { id: { in: wanted.map((w) => w.branchId) } }, select: { id: true, name: true } })).map((b) => [
          b.id,
          b.name,
        ]),
      );
      const held = new Map((await membershipsOf(tx, userId)).map((m) => [m.branchId, m]));
      const changes = wanted.flatMap((w) => {
        const branchName = branches.get(w.branchId);
        if (branchName === undefined) throw new Refused("INVALID_BRANCH");
        const m = held.get(w.branchId);
        const now = m && !m.deactivatedAt ? m.role : null;
        if (now === w.role) return [];
        const locked = m && lockOf(m);
        if (locked) throw new Refused(locked, branchName);
        return [{ ...w, branchName, membership: m, now }];
      });
      if (!proven && changes.some((c) => c.role === Role.ADMIN)) throw new Refused("PROOF_NEEDED");

      // Access is given before it is taken away, so a person moved from one branch to another is never signed out in between, nor counted as having none.
      changes.sort((a, b) => Number(a.role === null) - Number(b.role === null));
      let signedOut = false;
      for (const { branchId, role, membership, branchName } of changes) {
        const ensure = (result: Awaited<ReturnType<typeof changeMemberIn>>) => {
          if (!result.ok) throw new Refused(result.reason, branchName);
          return result;
        };
        if (role === null) {
          signedOut = ensure(await deactivateMemberIn(tx, actorUserId, membership!.id, EVERY_BRANCH)).signedOut ?? false;
          continue;
        }
        if (!membership) {
          const made = await tx.membership.create({ data: { userId, branchId, role }, select: { id: true } });
          await tx.auditLog.create({
            data: { actorUserId, action: "MEMBER_ADDED", targetType: "Membership", targetId: made.id, afterValue: { branchId, role } },
          });
        } else {
          if (membership.deactivatedAt) ensure(await reactivateMemberIn(tx, actorUserId, membership.id, EVERY_BRANCH));
          if (membership.role !== role) ensure(await changeMemberIn(tx, actorUserId, membership.id, { role }, EVERY_BRANCH));
        }
        const copied = await onStaffList(tx, actorUserId, userId, branchId, role);
        if (copied) photos.push(copied);
      }
      return { ok: true as const, changed: changes.length, signedOut };
    });
    // Photographs go along after the change itself: they must never be able to undo it.
    for (const p of photos) await copyStaffPhoto(p.from, p.to);
    return done;
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason, branchName: error.branchName };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "BRANCH_TAKEN" };
    throw error;
  }
}
