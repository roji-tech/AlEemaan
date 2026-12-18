import { classLabel } from "@/lib/academics/class-label";
import { codeStatusOf, type CodeStatus } from "@/lib/portal/code-term";
import { currentTerms } from "@/lib/portal/terms";
import { GuardianRelationship, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { AdminScope } from "@/lib/auth/branch-access";
import {
  cleanEmail,
  cleanPhone,
  guardianQuery,
  mayActForGuardian,
  mayManageLink,
  maySeeGuardian,
  mirrorOf,
  phoneKey,
  sameName,
} from "./rules";
import { noteFor } from "./relationship-note";

// Guardians as records of their own (task 0113 D1-D5, D9, D10). Every write that changes who a child's guardians are, or what a guardian's details are, ends with `syncGuardianMirror`
// for each child it touched, so the pupil's old guardian columns (read by broadcasts, programs, exports, finance and the lookup tool) always show the first allowed guardian.
// The caller has checked the authority (routes: withAuth, withBranch, and `mayActForGuardian` / `mayManageLink` from ./rules); these functions do what they are told.

type Tx = Prisma.TransactionClient;

export class GuardianError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409,
    public readonly code: string,
  ) {
    super(message);
  }
}

export const GUARDIAN_NOT_FOUND = "Guardian not found";
export const NOT_EVERY_BRANCH =
  "Only a superadmin, or an administrator of every branch where this guardian has a child, can do this: their access code and details cover all their children.";

/// The guardians an administrator may see: a superadmin all; anyone else those with at least one child in a branch they administer, and (task 0195) those with NO child yet that one of
/// their branches registered. The condition is one `AND` entry on purpose: a caller that adds its own `OR` beside it (a search) cannot replace it, because spreading two objects keeps only the
/// last `OR`. A caller that has its own `AND` must put this inside that list, not spread it next to it.
export const guardianInScope = (scope: AdminScope): Prisma.GuardianWhereInput => {
  if (scope.superAdmin) return {};
  const branches = [...scope.branchIds];
  return {
    AND: [
      { OR: [{ children: { some: { branchId: { in: branches } } } }, { children: { none: {} }, registeredBranchId: { in: branches } }] },
    ],
  };
};

/// How many guardians in reach have no pupil yet (task 0195): what the warning on Users > Guardians counts. A superadmin counts every guardian with no pupil.
export const countUnconnectedGuardians = (scope: AdminScope): Promise<number> =>
  prisma.guardian.count({ where: { archivedAt: null, AND: [guardianInScope(scope), { children: { none: {} } }] } });

/// The links an administrator may see (a branch administrator: their own branches' children only).
const visible = (scope: AdminScope, branchId: string) => scope.superAdmin || scope.branchIds.includes(branchId);

/// The branches a guardian's children are in (every link, blocked or not): what `mayActForGuardian` is asked about.
export async function childBranchIds(db: Tx | typeof prisma, guardianId: string): Promise<string[]> {
  const rows = await db.studentGuardian.findMany({ where: { guardianId }, select: { branchId: true }, distinct: ["branchId"] });
  return rows.map((r) => r.branchId);
}

/// The pupil's old guardian columns, from their links (task 0113 D3). The ONE writer of those columns.
export async function syncGuardianMirror(tx: Tx, studentId: string): Promise<void> {
  const links = await tx.studentGuardian.findMany({
    where: { studentId },
    select: {
      isMain: true,
      createdAt: true,
      blockedAt: true,
      guardian: { select: { name: true, phone: true, email: true, archivedAt: true } },
    },
  });
  await tx.studentRecord.update({ where: { id: studentId }, data: mirrorOf(links) });
}

async function syncMirrorsOfGuardian(tx: Tx, guardianId: string): Promise<void> {
  const links = await tx.studentGuardian.findMany({ where: { guardianId }, select: { studentId: true } });
  for (const link of links) await syncGuardianMirror(tx, link.studentId);
}

const audit = (tx: Tx, actorUserId: string, action: string, targetType: string, targetId: string, afterValue: Prisma.InputJsonValue) =>
  tx.auditLog.create({ data: { actorUserId, action, targetType, targetId, afterValue } });

export type GuardianFields = { name: string; phone?: string | null; email?: string | null };

export const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, 100);

/// The guardian with this whole phone number (or, with no phone, this e-mail) AND the same name, among those the administrator may see; else a new one (task 0113 D9). Two people who
/// share a phone but have different names stay two guardians. Never looks outside the administrator's reach, so it never confirms that someone is a guardian in another branch.
export async function findOrCreateGuardian(
  tx: Tx,
  scope: AdminScope,
  fields: GuardianFields,
  actorUserId: string,
  /// The branch that registers a NEW guardian who has no pupil yet (task 0195); leave out when a pupil is linked straight away.
  registeredBranchId?: string,
): Promise<{ id: string; created: boolean }> {
  const name = cleanName(fields.name);
  const phone = cleanPhone(fields.phone);
  const key = phoneKey(phone);
  const email = cleanEmail(fields.email);
  const by: Prisma.GuardianWhereInput | null = key ? { phoneKey: key } : email ? { email } : null;
  if (by) {
    const candidates = await tx.guardian.findMany({
      where: { ...by, archivedAt: null, ...guardianInScope(scope) },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
      take: 20,
    });
    const same = candidates.find((c) => sameName(c.name, name));
    if (same) return { id: same.id, created: false };
  }
  const made = await tx.guardian.create({
    data: { name, phone, phoneKey: key, email, ...(registeredBranchId ? { registeredBranchId } : {}) },
    select: { id: true },
  });
  await audit(tx, actorUserId, "GUARDIAN_CREATED", "Guardian", made.id, { id: made.id });
  return { id: made.id, created: true };
}

/// Links a guardian to a child, or changes an existing link's relationship or main contact. The first guardian of a child is the main contact unless told otherwise; making one the main
/// contact makes the others not. Ends with the mirror.
export async function linkGuardian(
  tx: Tx,
  input: {
    studentId: string;
    branchId: string;
    guardianId: string;
    relationship?: GuardianRelationship | null;
    /// What "Other" is; stored only with Other, and cleared whenever the relationship is set to anything else.
    relationshipNote?: string | null;
    isMain?: boolean;
    actorUserId: string;
  },
): Promise<{ id: string }> {
  const { studentId, guardianId } = input;
  const existing = await tx.studentGuardian.findUnique({
    where: { studentId_guardianId: { studentId, guardianId } },
    select: { id: true, isMain: true },
  });
  const otherMain = (await tx.studentGuardian.count({ where: { studentId, isMain: true, NOT: { guardianId } } })) > 0;
  const isMain = input.isMain ?? (existing ? existing.isMain : !otherMain);
  if (isMain) await tx.studentGuardian.updateMany({ where: { studentId, isMain: true, NOT: { guardianId } }, data: { isMain: false } });
  const link = existing
    ? await tx.studentGuardian.update({
        where: { id: existing.id },
        data: {
          isMain,
          ...(input.relationship !== undefined
            ? { relationship: input.relationship, relationshipNote: noteFor(input.relationship, input.relationshipNote) }
            : {}),
        },
        select: { id: true },
      })
    : await tx.studentGuardian.create({
        data: {
          studentId,
          guardianId,
          branchId: input.branchId,
          relationship: input.relationship ?? null,
          relationshipNote: noteFor(input.relationship, input.relationshipNote),
          isMain,
        },
        select: { id: true },
      });
  await audit(tx, input.actorUserId, existing ? "GUARDIAN_LINK_CHANGED" : "GUARDIAN_LINKED", "StudentGuardian", link.id, {
    studentId,
    guardianId,
    isMain,
    ...(input.relationship !== undefined
      ? { relationship: input.relationship, relationshipNote: noteFor(input.relationship, input.relationshipNote) }
      : {}),
  });
  await syncGuardianMirror(tx, studentId);
  return link;
}

/// Removes a guardian from a child. When they were the main contact, the earliest other guardian becomes it. The guardian record stays (they may have other children).
export async function unlinkGuardian(tx: Tx, input: { studentId: string; guardianId: string; actorUserId: string }): Promise<boolean> {
  const link = await tx.studentGuardian.findUnique({
    where: { studentId_guardianId: { studentId: input.studentId, guardianId: input.guardianId } },
    select: { id: true, isMain: true, branchId: true },
  });
  if (!link) return false;
  await tx.studentGuardian.delete({ where: { id: link.id } });
  // The guardian's last pupil: keep them where that branch's administrators can still find them, since a guardian with no pupil is otherwise a superadmin's alone (task 0195).
  if ((await tx.studentGuardian.count({ where: { guardianId: input.guardianId } })) === 0)
    await tx.guardian.updateMany({
      where: { id: input.guardianId, registeredBranchId: null },
      data: { registeredBranchId: link.branchId },
    });
  if (link.isMain) {
    const next = await tx.studentGuardian.findFirst({
      where: { studentId: input.studentId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (next) await tx.studentGuardian.update({ where: { id: next.id }, data: { isMain: true } });
  }
  await audit(tx, input.actorUserId, "GUARDIAN_UNLINKED", "StudentGuardian", link.id, {
    studentId: input.studentId,
    guardianId: input.guardianId,
  });
  await syncGuardianMirror(tx, input.studentId);
  return true;
}

/// Blocks or unblocks a guardian from one child (task 0113 D5). Raises the guardian's session version, so an open sign-in ends at its next request. The reason is kept on the link (the
/// audit records that one was given, not the words). Ends with the mirror: a blocked guardian is no longer the child's contact.
export async function setLinkBlocked(
  tx: Tx,
  input: { studentId: string; guardianId: string; blocked: boolean; reason?: string | null; actorUserId: string },
): Promise<boolean> {
  const link = await tx.studentGuardian.findUnique({
    where: { studentId_guardianId: { studentId: input.studentId, guardianId: input.guardianId } },
    select: { id: true, blockedAt: true },
  });
  if (!link) return false;
  if (input.blocked === Boolean(link.blockedAt)) return true;
  await tx.studentGuardian.update({
    where: { id: link.id },
    data: input.blocked
      ? { blockedAt: new Date(), blockedById: input.actorUserId, blockedReason: (input.reason ?? "").trim().slice(0, 500) || null }
      : { blockedAt: null, blockedById: null, blockedReason: null },
  });
  await tx.guardian.update({ where: { id: input.guardianId }, data: { portalVersion: { increment: 1 } } });
  await audit(tx, input.actorUserId, input.blocked ? "GUARDIAN_LINK_BLOCKED" : "GUARDIAN_LINK_UNBLOCKED", "StudentGuardian", link.id, {
    studentId: input.studentId,
    guardianId: input.guardianId,
    sessionsEnded: true,
    ...(input.blocked ? { reasonGiven: Boolean(input.reason?.trim()) } : {}),
  });
  await syncGuardianMirror(tx, input.studentId);
  return true;
}

/// Changes a guardian's details (the caller checked `mayActForGuardian`). One edit for all their children: every child's mirror is refreshed. The audit names the fields, not the values.
export async function updateGuardian(
  tx: Tx,
  guardianId: string,
  patch: { name?: string; phone?: string | null; email?: string | null },
  actorUserId: string,
): Promise<boolean> {
  const before = await tx.guardian.findUnique({ where: { id: guardianId }, select: { name: true, phone: true, email: true } });
  if (!before) return false;
  const next = {
    name: patch.name !== undefined ? cleanName(patch.name) || before.name : before.name,
    phone: patch.phone !== undefined ? cleanPhone(patch.phone) : before.phone,
    email: patch.email !== undefined ? cleanEmail(patch.email) : before.email,
  };
  const fields = (["name", "phone", "email"] as const).filter((f) => next[f] !== before[f]);
  if (fields.length === 0) return true;
  await tx.guardian.update({ where: { id: guardianId }, data: { ...next, phoneKey: phoneKey(next.phone) } });
  await audit(tx, actorUserId, "GUARDIAN_UPDATED", "Guardian", guardianId, { fields });
  await syncMirrorsOfGuardian(tx, guardianId);
  return true;
}

/// The old student form's three guardian fields, as the child's MAIN guardian (task 0113 D9; existing callers and the form keep working):
///   all three empty      the main guardian is unlinked from this child;
///   a main guardian the administrator may act for (`mayActForGuardian`)   changed in place, for all their children;
///   otherwise            the guardian with that phone and name in reach (or a new one) becomes the main contact, and the previous main guardian is unlinked from this child.
/// `undefined` fields keep the main guardian's current value.
export async function applyMainGuardianFields(
  tx: Tx,
  scope: AdminScope,
  input: {
    student: { id: string; branchId: string; firstName: string; lastName: string };
    name?: string | null;
    phone?: string | null;
    email?: string | null;
    relationship?: GuardianRelationship | null;
    relationshipNote?: string | null;
    actorUserId: string;
  },
): Promise<void> {
  const { student, actorUserId } = input;
  const main =
    (await tx.studentGuardian.findFirst({ where: { studentId: student.id, isMain: true }, include: { guardian: true } })) ??
    (await tx.studentGuardian.findFirst({ where: { studentId: student.id }, orderBy: { createdAt: "asc" }, include: { guardian: true } }));
  const target = {
    name: (input.name !== undefined ? input.name : main?.guardian.name) ?? "",
    phone: (input.phone !== undefined ? input.phone : main?.guardian.phone) ?? "",
    email: (input.email !== undefined ? input.email : main?.guardian.email) ?? "",
  };
  const empty = !target.name.trim() && !cleanPhone(target.phone) && !cleanEmail(target.email);
  if (empty) {
    if (main) await unlinkGuardian(tx, { studentId: student.id, guardianId: main.guardianId, actorUserId });
    return;
  }
  const name = target.name.trim() || main?.guardian.name || `Guardian of ${student.firstName} ${student.lastName}`;
  if (main && mayActForGuardian(scope, await childBranchIds(tx, main.guardianId))) {
    await updateGuardian(tx, main.guardianId, { name, phone: target.phone, email: target.email }, actorUserId);
    if (!main.isMain || input.relationship !== undefined)
      await linkGuardian(tx, {
        studentId: student.id,
        branchId: student.branchId,
        guardianId: main.guardianId,
        isMain: true,
        relationship: input.relationship,
        relationshipNote: input.relationshipNote,
        actorUserId,
      });
    return;
  }
  const found = await findOrCreateGuardian(tx, scope, { name, phone: target.phone, email: target.email }, actorUserId);
  await linkGuardian(tx, {
    studentId: student.id,
    branchId: student.branchId,
    guardianId: found.id,
    isMain: true,
    relationship: input.relationship,
    relationshipNote: input.relationshipNote,
    actorUserId,
  });
  if (main && main.guardianId !== found.id) await unlinkGuardian(tx, { studentId: student.id, guardianId: main.guardianId, actorUserId });
}

// --- Reading ---

const childSelect = {
  id: true,
  studentId: true,
  branchId: true,
  relationship: true,
  relationshipNote: true,
  isMain: true,
  blockedAt: true,
  blockedById: true,
  blockedReason: true,
  createdAt: true,
  student: {
    select: {
      firstName: true,
      middleName: true,
      lastName: true,
      admissionNo: true,
      archivedAt: true,
      branch: { select: { name: true } },
      enrollments: { orderBy: { enrolledAt: "desc" as const }, take: 1, select: { className: true, arm: true } },
    },
  },
} satisfies Prisma.StudentGuardianSelect;

type ChildRow = Prisma.StudentGuardianGetPayload<{ select: typeof childSelect }>;

const classOf = (row: ChildRow) => {
  const e = row.student.enrollments[0];
  return e ? classLabel(e.className, e.arm) : null;
};

export type GuardianCard = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  codeAt: string | null;
  /// Whether that code still opens their children (task 0186 D1).
  code: CodeStatus;
  children: number;
  otherBranches: number;
  blocked: number;
  /// No pupil is connected to this guardian yet (task 0195): there is no code to make until one is.
  unconnected: boolean;
  /// The branch that registered a guardian with no pupil yet; null when they have a pupil or were never registered.
  registeredBranch: string | null;
  /// The first few of the children in reach, for the card (task 0185); `children` is how many there are.
  kids: GuardianKid[];
};

export type GuardianKid = {
  studentId: string;
  name: string;
  className: string | null;
  relationship: GuardianRelationship | null;
  relationshipNote: string | null;
  blocked: boolean;
  archived: boolean;
};

export const KIDS_ON_A_CARD = 4;

/// Users > Guardians (task 0113 D10): the guardians in reach, searched by name, phone (the national digits, so any way of writing it) or e-mail, a page at a time. A branch administrator's
/// counts are of their own branches' children, with how many more there are elsewhere (no names).
export async function listGuardians(
  scope: AdminScope,
  args: { q?: string; status?: "blocked" | "nocode" | "unconnected"; skip: number; take: number },
): Promise<{ items: GuardianCard[]; total: number; unconnected: number }> {
  const { text, digits } = guardianQuery(args.q ?? "");
  const mine: Prisma.StudentGuardianWhereInput = scope.superAdmin ? {} : { branchId: { in: [...scope.branchIds] } };
  const terms = await currentTerms();
  // Every condition is an entry of one `AND` list, so the scope can never be replaced by a filter's own `OR`.
  const and: Prisma.GuardianWhereInput[] = [guardianInScope(scope)];
  // "Blocked from a child" counts the viewer's own branches' children only; "No code" is the guardian's.
  if (args.status === "blocked") and.push({ children: { some: { ...mine, blockedAt: { not: null } } } });
  // No code, or one whose terms have all ended (task 0186 D1). A guardian with no pupil cannot have one (task 0195): they are listed under their own filter.
  if (args.status === "nocode")
    and.push({
      children: { some: {} },
      OR: [{ codeHash: null }, { NOT: { codePeriodIds: { hasSome: [...terms.values()].map((t) => t.id) } } }],
    });
  if (args.status === "unconnected") and.push({ children: { none: {} } });
  if (text)
    and.push({
      OR: [
        { name: { contains: text, mode: Prisma.QueryMode.insensitive } },
        { email: { contains: text.toLowerCase() } },
        ...(digits ? [{ phoneKey: { contains: digits } }] : []),
      ],
    });
  const where: Prisma.GuardianWhereInput = { archivedAt: null, AND: and };
  const [rows, total, unconnected] = await Promise.all([
    prisma.guardian.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: args.skip,
      take: args.take,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        codeAt: true,
        codePeriodIds: true,
        registeredBranch: { select: { name: true } },
        children: { select: childSelect, orderBy: { createdAt: "asc" } },
      },
    }),
    prisma.guardian.count({ where }),
    countUnconnectedGuardians(scope),
  ]);
  return {
    items: rows.map((g) => {
      const mine = g.children.filter((c) => visible(scope, c.branchId));
      return {
        id: g.id,
        name: g.name,
        phone: g.phone,
        email: g.email,
        codeAt: g.codeAt?.toISOString() ?? null,
        code: codeStatusOf(
          g.codeAt !== null,
          g.codePeriodIds,
          g.children.map((c) => c.branchId),
          terms,
        ),
        children: mine.length,
        otherBranches: g.children.length - mine.length,
        blocked: mine.filter((c) => c.blockedAt).length,
        unconnected: g.children.length === 0,
        registeredBranch: g.children.length === 0 ? (g.registeredBranch?.name ?? null) : null,
        kids: mine.slice(0, KIDS_ON_A_CARD).map((c) => ({
          studentId: c.studentId,
          name: [c.student.firstName, c.student.middleName, c.student.lastName].filter(Boolean).join(" "),
          className: classOf(c),
          relationship: c.relationship,
          relationshipNote: c.relationshipNote,
          blocked: c.blockedAt !== null,
          archived: c.student.archivedAt !== null,
        })),
      };
    }),
    total,
    unconnected,
  };
}

export type GuardianChild = {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string | null;
  branchId: string;
  branchName: string;
  archived: boolean;
  relationship: GuardianRelationship | null;
  relationshipNote: string | null;
  isMain: boolean;
  blocked: { at: string; by: string | null; reason: string | null } | null;
  canManage: boolean;
};

async function namesOf(ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, email: true } });
  return new Map(users.map((u) => [u.id, u.name?.trim() || u.email || "A former user"]));
}

const childOf = (scope: AdminScope, row: ChildRow, names: Map<string, string>): GuardianChild => ({
  studentId: row.studentId,
  name: [row.student.firstName, row.student.middleName, row.student.lastName].filter(Boolean).join(" "),
  admissionNo: row.student.admissionNo,
  className: classOf(row),
  branchId: row.branchId,
  branchName: row.student.branch.name,
  archived: row.student.archivedAt !== null,
  relationship: row.relationship,
  relationshipNote: row.relationshipNote,
  isMain: row.isMain,
  blocked: row.blockedAt
    ? { at: row.blockedAt.toISOString(), by: row.blockedById ? (names.get(row.blockedById) ?? null) : null, reason: row.blockedReason }
    : null,
  canManage: mayManageLink(scope, row.branchId),
});

/// One guardian as Users > Guardians opens it: details, the children in reach (with who blocked whom and why), how many more elsewhere, and what this administrator may do. Null when
/// unknown or out of reach (the route's 404).
export async function guardianDetail(scope: AdminScope, guardianId: string) {
  const g = await prisma.guardian.findFirst({
    where: { id: guardianId, ...guardianInScope(scope) },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      codeAt: true,
      codePeriodIds: true,
      archivedAt: true,
      registeredBranchId: true,
      registeredBranch: { select: { name: true } },
      children: { select: childSelect, orderBy: { createdAt: "asc" } },
    },
  });
  if (!g) return null;
  const mine = g.children.filter((c) => visible(scope, c.branchId));
  const names = await namesOf(mine.map((c) => c.blockedById));
  const allBranches = [...new Set(g.children.map((c) => c.branchId))];
  const acts = mayActForGuardian(scope, allBranches, g.registeredBranchId);
  const unconnected = g.children.length === 0;
  return {
    guardian: {
      id: g.id,
      name: g.name,
      phone: g.phone,
      email: g.email,
      codeAt: g.codeAt?.toISOString() ?? null,
      code: codeStatusOf(g.codeAt !== null, g.codePeriodIds, allBranches, await currentTerms(allBranches)),
      archived: g.archivedAt !== null,
      unconnected,
      registeredBranch: unconnected ? (g.registeredBranch?.name ?? null) : null,
    },
    children: mine.map((c) => childOf(scope, c, names)),
    otherBranches: g.children.length - mine.length,
    // A code opens the children: with none yet there is nothing to open (task 0195).
    can: { edit: acts, code: acts && !unconnected },
  };
}

/// The guardians in reach with exactly this phone number (any way of writing it) or e-mail: how the student form finds an existing guardian instead of typing them again. Each with the
/// names of their children in reach, so the administrator can tell who it is.
export async function matchGuardians(scope: AdminScope, contact: string) {
  const c = contact.trim();
  const email = c.includes("@") ? cleanEmail(c) : null;
  const key = email ? null : phoneKey(c);
  if (!email && !key) return [];
  const rows = await prisma.guardian.findMany({
    where: { archivedAt: null, ...guardianInScope(scope), ...(email ? { email } : { phoneKey: key }) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 10,
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      children: { select: { branchId: true, student: { select: { firstName: true, lastName: true } } } },
    },
  });
  return rows.map((g) => {
    const mine = g.children.filter((x) => visible(scope, x.branchId));
    return {
      id: g.id,
      name: g.name,
      phone: g.phone,
      email: g.email,
      children: mine.map((x) => `${x.student.firstName} ${x.student.lastName}`),
      otherBranches: g.children.length - mine.length,
    };
  });
}

/// A pupil's guardians, for the pupil's Guardians dialog: every link (blocked ones too), the main contact first, with what this administrator may do about each guardian's details and code.
export async function studentGuardians(scope: AdminScope, studentId: string) {
  const links = await prisma.studentGuardian.findMany({
    where: { studentId },
    orderBy: [{ isMain: "desc" }, { createdAt: "asc" }],
    select: {
      guardianId: true,
      relationship: true,
      relationshipNote: true,
      isMain: true,
      blockedAt: true,
      blockedById: true,
      blockedReason: true,
      guardian: {
        select: { name: true, phone: true, email: true, codeAt: true, codePeriodIds: true, children: { select: { branchId: true } } },
      },
    },
  });
  const names = await namesOf(links.map((l) => l.blockedById));
  // Judged against THIS pupil's branch: the dialog is about opening this pupil.
  const pupil = await prisma.studentRecord.findUnique({ where: { id: studentId }, select: { branchId: true } });
  const branchOfPupil = pupil ? [pupil.branchId] : [];
  const terms = await currentTerms(branchOfPupil);
  return links.map((l) => {
    const branches = [...new Set(l.guardian.children.map((c) => c.branchId))];
    return {
      guardianId: l.guardianId,
      name: l.guardian.name,
      phone: l.guardian.phone,
      email: l.guardian.email,
      codeAt: l.guardian.codeAt?.toISOString() ?? null,
      code: codeStatusOf(l.guardian.codeAt !== null, l.guardian.codePeriodIds, branchOfPupil, terms),
      relationship: l.relationship,
      relationshipNote: l.relationshipNote,
      isMain: l.isMain,
      blocked: l.blockedAt
        ? { at: l.blockedAt.toISOString(), by: l.blockedById ? (names.get(l.blockedById) ?? null) : null, reason: l.blockedReason }
        : null,
      otherChildren: l.guardian.children.length - 1,
      canAct: mayActForGuardian(scope, branches),
    };
  });
}

/// The guardian's branches and whether this administrator may see them, for a route that must answer 404 (not in reach) or 403 (in reach, but not every branch).
export async function guardianAuthority(scope: AdminScope, guardianId: string): Promise<"none" | "see" | "act"> {
  const guardian = await prisma.guardian.findUnique({ where: { id: guardianId }, select: { registeredBranchId: true } });
  if (!guardian) return "none";
  const branches = await childBranchIds(prisma, guardianId);
  if (!maySeeGuardian(scope, branches, guardian.registeredBranchId)) return "none";
  return mayActForGuardian(scope, branches, guardian.registeredBranchId) ? "act" : "see";
}
