import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError } from "@/lib/academics/structure";
import { LIVE_STAFF } from "@/lib/drafts/live";

// The class teachers of an arm (task 0152): any number, all with the same rights; at most one of them signs the arm's report cards (`ClassArm.classTeacherId`), the others are
// `ClassArmCoTeacher` rows. Set as a whole by an administrator (the route checks), in one transaction with the arm locked, and audited.

export const classTeachersInput = z.strictObject({
  branchId: z.string().min(1, "branchId is required"),
  staffRecordIds: z.array(z.string().min(1)).max(10, "A class can have at most 10 class teachers."),
  /// Whose signature the arm's report cards carry; null = none.
  signerStaffRecordId: z.string().min(1).nullable(),
});

/// `null` when there is no such live arm in the branch.
export async function setClassTeachers(actorUserId: string, classArmId: string, input: z.infer<typeof classTeachersInput>) {
  const { branchId, signerStaffRecordId: signer } = input;
  const ids = [...new Set(input.staffRecordIds)];
  if (signer && !ids.includes(signer)) throw new ConflictError("Choose who signs the report cards from the class teachers.");
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "ClassArm" WHERE "id" = ${classArmId} AND "branchId" = ${branchId} AND "archivedAt" IS NULL FOR UPDATE`;
    if (locked.length === 0) return null;
    if ((await tx.staffRecord.count({ where: { id: { in: ids }, branchId, ...LIVE_STAFF } })) !== ids.length)
      throw new ConflictError("Some of those people are not live staff records of this branch.");
    const before = await tx.classArm.findUniqueOrThrow({
      where: { id: classArmId },
      select: { classTeacherId: true, coTeachers: { select: { staffRecordId: true } } },
    });
    const others = ids.filter((id) => id !== signer);
    await tx.classArm.update({ where: { id: classArmId }, data: { classTeacherId: signer } });
    await tx.classArmCoTeacher.deleteMany({ where: { classArmId, staffRecordId: { notIn: others } } });
    await tx.classArmCoTeacher.createMany({
      data: others.map((staffRecordId) => ({ branchId, classArmId, staffRecordId })),
      skipDuplicates: true,
    });
    await tx.auditLog.create({
      data: {
        actorUserId,
        action: "CLASS_TEACHERS_SET",
        targetType: "ClassArm",
        targetId: classArmId,
        beforeValue: { signer: before.classTeacherId, others: before.coTeachers.map((c) => c.staffRecordId) },
        afterValue: { signer, others },
      },
    });
    return { classArmId, signerStaffRecordId: signer, staffRecordIds: ids };
  });
}
