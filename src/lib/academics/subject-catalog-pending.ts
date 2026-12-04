import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ConflictError } from "@/lib/academics/structure";
import { CATALOG_HAS_NAME, CATALOG_TAKEN, pendingFrom, sameName, type PendingSubject } from "@/lib/academics/subject-catalog-rules";

// New branch subjects waiting to be approved into the catalogue (task 0157). Nothing is stored about waiting: it is what the subjects and the catalogue say now, so a subject added any way
// (the form, a file, before this existed) is found. The ROUTE decides who may act (a superadmin). A branch subject works in its branch whether or not it is ever approved.

type Db = Prisma.TransactionClient | typeof prisma;

async function waiting(db: Db): Promise<{ pending: PendingSubject[]; catalogueNames: string[] }> {
  const subjects = await db.subject.findMany({
    where: { catalogId: null, archivedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true, code: true, arabicText: true, branchId: true, branch: { select: { name: true } } },
  });
  // Archived entries count too: a rejected name is kept as one, so it is not asked about again.
  const catalogueNames = (await db.subjectCatalog.findMany({ select: { name: true } })).map((e) => e.name);
  const unlinked = subjects.map(({ id, branch, ...s }) => ({ ...s, subjectId: id, branchName: branch.name }));
  return { pending: pendingFrom(unlinked, catalogueNames), catalogueNames };
}

export const listPending = async (): Promise<PendingSubject[]> => (await waiting(prisma)).pending;

/// The item under this name, worked out again inside the caller's transaction (null when nothing waits under it; 409 when the catalogue already has the name).
async function itemNamed(tx: Prisma.TransactionClient, name: string): Promise<PendingSubject | null> {
  const { pending, catalogueNames } = await waiting(tx);
  if (catalogueNames.some((n) => sameName(n, name))) throw new ConflictError(CATALOG_HAS_NAME);
  return pending.find((p) => sameName(p.name, name)) ?? null;
}

const taken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/// The catalogue gets the subject with this code; every waiting branch subject of the name is linked to it and takes the code. A branch that already uses the code on ANOTHER subject keeps
/// its subject's old code (codes are one per branch) and is named in `keptCode`.
export async function approvePending(actorUserId: string, name: string, code: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const item = await itemNamed(tx, name);
      if (!item) return null;
      const entry = await tx.subjectCatalog.create({ data: { name: item.name, code, arabicText: item.arabicText } });
      const keptCode: string[] = [];
      for (const branch of item.branches) {
        const held = await tx.subject.count({
          where: { branchId: branch.branchId, code, archivedAt: null, id: { not: branch.subjectId } },
        });
        if (held > 0) keptCode.push(branch.branchName);
        await tx.subject.update({ where: { id: branch.subjectId }, data: { catalogId: entry.id, ...(held > 0 ? {} : { code }) } });
        await tx.auditLog.create({
          data: {
            actorUserId,
            action: "SUBJECT_UPDATED",
            targetType: "Subject",
            targetId: branch.subjectId,
            beforeValue: { code: branch.code },
            afterValue: { code: held > 0 ? branch.code : code, catalogId: entry.id, via: "catalogue approval" },
          },
        });
      }
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: "SUBJECT_CATALOG_APPROVED",
          targetType: "SubjectCatalog",
          targetId: entry.id,
          afterValue: { name: entry.name, code, branches: item.branches.map((b) => b.branchName), keptCode },
        },
      });
      return { name: entry.name, code, linked: item.branches.length, keptCode };
    });
  } catch (error) {
    if (taken(error)) throw new ConflictError(CATALOG_TAKEN);
    throw error;
  }
}

/// The name goes to the catalogue's archived entries, so it is not asked about again. The branches' subjects are not touched.
export async function rejectPending(actorUserId: string, name: string) {
  return prisma.$transaction(async (tx) => {
    const item = await itemNamed(tx, name);
    if (!item) return null;
    const entry = await tx.subjectCatalog.create({ data: { name: item.name, arabicText: item.arabicText, archivedAt: new Date() } });
    await tx.auditLog.create({
      data: {
        actorUserId,
        action: "SUBJECT_CATALOG_REJECTED",
        targetType: "SubjectCatalog",
        targetId: entry.id,
        afterValue: { name: entry.name, branches: item.branches.map((b) => b.branchName) },
      },
    });
    return { name: entry.name };
  });
}
