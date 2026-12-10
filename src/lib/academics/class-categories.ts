import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { arabicText } from "@/lib/arabic-text";
import { ConflictError, audit } from "@/lib/academics/structure";
import { offeredTo, type OfferingRule } from "@/lib/academics/arm-subjects";
import { classLabel } from "@/lib/academics/class-label";
import { NOT_DRAFT } from "@/lib/drafts/live";

// Class categories (task 0162, release 2): a branch's own kinds of arm ("Science", "Art", anything). Nothing here decides WHO may act: the route does (administrators of the branch).
// Archived, never deleted. The rule for which subjects an arm studies is `arm-subjects.ts`; this file keeps the categories, sets them on arms and class subjects, and refuses a change that
// would leave marks that are not published yet outside the arm's subjects.

export const TONES = ["brand", "ok", "info", "warn", "danger", "neutral"] as const;
const categoryName = z.string().trim().min(1, "Give the category a name.").max(60, "Keep the name to 60 characters.");
const limit = z.number().int().min(0).max(30).nullable().optional();
const ordered = (v: { minSubjects?: number | null; maxSubjects?: number | null }) =>
  v.minSubjects == null || v.maxSubjects == null || v.minSubjects <= v.maxSubjects;

export const categoryInput = z
  .strictObject({
    branchId: z.string().min(1),
    name: categoryName,
    arabicText: arabicText.optional(),
    colour: z.enum(TONES).optional(),
    minSubjects: limit,
    maxSubjects: limit,
  })
  .refine(ordered, "The fewest subjects cannot be more than the most.");
export const categoryPatch = z
  .strictObject({
    name: categoryName.optional(),
    arabicText: arabicText.optional(),
    colour: z.enum(TONES).optional(),
    minSubjects: limit,
    maxSubjects: limit,
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to change.")
  .refine(ordered, "The fewest subjects cannot be more than the most.");

/// A class subject's categories: empty = every arm (as before); otherwise only arms of these categories, required or optional for each.
export const subjectCategoriesInput = z.strictObject({
  subjectId: z.string().min(1),
  categories: z
    .array(z.strictObject({ categoryId: z.string().min(1), isOptional: z.boolean() }))
    .max(50)
    .refine((list) => new Set(list.map((c) => c.categoryId)).size === list.length, "A category is named twice."),
});

export const categoryBranchId = async (id: string) =>
  (await prisma.classCategory.findUnique({ where: { id }, select: { branchId: true } }))?.branchId ?? null;

const SAME_NAME = "This branch already has a category with that name.";
const duplicate = (error: unknown): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictError(SAME_NAME);
  // The live-name rule is a partial unique index made in SQL.
  if (error instanceof Prisma.PrismaClientKnownRequestError && /unique/i.test(error.message)) throw new ConflictError(SAME_NAME);
  throw error;
};

export async function listCategories(branchId: string, includeArchived = false) {
  const rows = await prisma.classCategory.findMany({
    where: { branchId, ...(includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { arms: { where: { archivedAt: null } }, offerings: true } } },
  });
  return rows.map((c) => ({
    id: c.id,
    branchId: c.branchId,
    name: c.name,
    arabicText: c.arabicText,
    colour: c.colour,
    sortOrder: c.sortOrder,
    minSubjects: c.minSubjects,
    maxSubjects: c.maxSubjects,
    archivedAt: c.archivedAt,
    arms: c._count.arms,
    subjects: c._count.offerings,
  }));
}

export async function createCategory(actorUserId: string, input: z.infer<typeof categoryInput>) {
  try {
    const last = await prisma.classCategory.aggregate({ where: { branchId: input.branchId }, _max: { sortOrder: true } });
    const created = await prisma.classCategory.create({
      data: {
        branchId: input.branchId,
        name: input.name,
        arabicText: input.arabicText ?? null,
        colour: input.colour ?? "brand",
        minSubjects: input.minSubjects ?? null,
        maxSubjects: input.maxSubjects ?? null,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await audit(actorUserId, "CLASS_CATEGORY_CREATED", "ClassCategory", created.id, { name: created.name, branchId: created.branchId });
    return created;
  } catch (error) {
    return duplicate(error);
  }
}

export async function updateCategory(actorUserId: string, id: string, patch: z.infer<typeof categoryPatch>) {
  const before = await prisma.classCategory.findUnique({ where: { id } });
  if (!before) return null;
  const min = patch.minSubjects === undefined ? before.minSubjects : patch.minSubjects;
  const max = patch.maxSubjects === undefined ? before.maxSubjects : patch.maxSubjects;
  if (min != null && max != null && min > max) throw new ConflictError("The fewest subjects cannot be more than the most.");
  // Archiving takes a category out of use, so not while live arms or class subjects still use it (they would be left with a category nobody can pick).
  if (patch.archived === true && !before.archivedAt) {
    const [arms, links] = await Promise.all([
      prisma.classArm.count({ where: { categoryId: id, archivedAt: null } }),
      prisma.subjectOfferingCategory.count({ where: { categoryId: id } }),
    ]);
    if (arms > 0)
      throw new ConflictError(
        `${arms} ${arms === 1 ? "arm is" : "arms are"} in this category. Move them to another first, then archive it.`,
      );
    if (links > 0)
      throw new ConflictError(
        `${links} class ${links === 1 ? "subject is" : "subjects are"} set for this category. Take it out of them first, then archive it.`,
      );
  }
  try {
    const updated = await prisma.classCategory.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.arabicText !== undefined ? { arabicText: patch.arabicText } : {}),
        ...(patch.colour !== undefined ? { colour: patch.colour } : {}),
        ...(patch.minSubjects !== undefined ? { minSubjects: patch.minSubjects } : {}),
        ...(patch.maxSubjects !== undefined ? { maxSubjects: patch.maxSubjects } : {}),
        ...(patch.archived !== undefined ? { archivedAt: patch.archived ? (before.archivedAt ?? new Date()) : null } : {}),
      },
    });
    await audit(
      actorUserId,
      patch.archived === true ? "CLASS_CATEGORY_ARCHIVED" : patch.archived === false ? "CLASS_CATEGORY_RESTORED" : "CLASS_CATEGORY_UPDATED",
      "ClassCategory",
      id,
      {
        name: updated.name,
        colour: updated.colour,
        minSubjects: updated.minSubjects,
        maxSubjects: updated.maxSubjects,
        archived: updated.archivedAt !== null,
      },
      {
        name: before.name,
        colour: before.colour,
        minSubjects: before.minSubjects,
        maxSubjects: before.maxSubjects,
        archived: before.archivedAt !== null,
      },
    );
    return updated;
  } catch (error) {
    return duplicate(error);
  }
}

/// A live category of this branch, or a refusal. Null id = no category.
export async function liveCategoryOrRefuse(
  branchId: string,
  categoryId: string | null | undefined,
  db: Pick<typeof prisma, "classCategory"> = prisma,
) {
  if (!categoryId) return null;
  const found = await db.classCategory.findFirst({ where: { id: categoryId, branchId, archivedAt: null }, select: { id: true } });
  if (!found) throw new ConflictError("That category does not exist in this branch (or is archived).");
  return found.id;
}

type How = ReturnType<typeof offeredTo>;
export type TakingChange = { classArmId: string; subjectId: string; was: How; now: How };

/// Nobody silently stops taking a subject: where a change makes a subject optional for an arm, the pupils who took it as a required one stay ticked, and a pupil who already has a mark in a subject the
/// arm did not study is ticked. Everyone else is chosen on the class page. Only ever ADDS choices, in the branch's active session. Returns how many were added.
export async function keepTakers(tx: Prisma.TransactionClient, actorUserId: string, branchId: string, changes: readonly TakingChange[]) {
  const turned = changes.filter((c) => c.now?.optional && !c.was?.optional);
  if (turned.length === 0) return 0;
  const session = await tx.academicSession.findFirst({ where: { branchId, status: "ACTIVE", archivedAt: null }, select: { id: true } });
  if (!session) return 0;
  const enrolments = await tx.studentEnrollment.findMany({
    where: {
      branchId,
      sessionId: session.id,
      status: "ACTIVE",
      classArmId: { in: [...new Set(turned.map((c) => c.classArmId))] },
      student: NOT_DRAFT,
    },
    select: { id: true, studentId: true, classArmId: true },
  });
  if (enrolments.length === 0) return 0;
  const marks = await tx.result.findMany({
    where: {
      branchId,
      subjectId: { in: [...new Set(turned.map((c) => c.subjectId))] },
      studentId: { in: enrolments.map((e) => e.studentId) },
      period: { sessionId: session.id },
    },
    select: { studentId: true, subjectId: true },
  });
  const marked = new Set(marks.map((m) => `${m.studentId}|${m.subjectId}`));
  let added = 0;
  for (const classArmId of new Set(turned.map((c) => c.classArmId))) {
    const data = turned
      .filter((c) => c.classArmId === classArmId)
      .flatMap((c) =>
        enrolments
          .filter((e) => e.classArmId === classArmId && (c.was !== null || marked.has(`${e.studentId}|${c.subjectId}`)))
          .map((e) => ({ branchId, enrollmentId: e.id, subjectId: c.subjectId, byUserId: actorUserId })),
      );
    if (data.length === 0) continue;
    const { count } = await tx.enrollmentOptionalSubject.createMany({ data, skipDuplicates: true });
    if (count === 0) continue;
    added += count;
    await tx.auditLog.create({
      data: {
        actorUserId,
        action: "OPTIONAL_SUBJECTS_CHANGED",
        targetType: "ClassArm",
        targetId: classArmId,
        afterValue: { sessionId: session.id, keptTaking: data.map((d) => ({ enrollmentId: d.enrollmentId, subjectId: d.subjectId })) },
      },
    });
  }
  return added;
}

/// The marks that are not published yet that would sit outside what an arm studies, named for the refusal. Published and locked marks are history and are never in the way.
async function strandedMarks(
  arms: { classArmId: string; label: string; categoryId: string | null }[],
  rules: Map<string, { name: string; rule: OfferingRule }>,
) {
  if (arms.length === 0) return [];
  const rows = await prisma.result.groupBy({
    by: ["classArmId", "subjectId"],
    where: { classArmId: { in: arms.map((a) => a.classArmId) }, status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] } },
    _count: { _all: true },
  });
  const out: string[] = [];
  for (const r of rows) {
    const arm = arms.find((a) => a.classArmId === r.classArmId)!;
    const subject = rules.get(r.subjectId);
    if (!subject) continue;
    if (!offeredTo(subject.rule, arm.categoryId)) out.push(`${subject.name} in ${arm.label} (${r._count._all})`);
  }
  return out;
}
const refuseWith = (stranded: string[]): never => {
  throw new ConflictError(
    `Marks that are not published yet would be left outside the subjects: ${stranded.slice(0, 5).join(", ")}${stranded.length > 5 ? ", …" : ""}. Publish or remove them first.`,
  );
};

/// Before an arm's category is set or cleared: refused while unpublished marks would be left outside the arm's subjects. Returns what changes for the arm's subjects, for `keepTakers`.
export async function checkArmCategoryChange(armId: string, newCategoryId: string | null): Promise<TakingChange[]> {
  const arm = await prisma.classArm.findUnique({
    where: { id: armId },
    select: { id: true, name: true, categoryId: true, classGroupId: true, classGroup: { select: { name: true } } },
  });
  if (!arm) return [];
  const offerings = await prisma.subjectOffering.findMany({
    where: { classGroupId: arm.classGroupId },
    select: {
      subjectId: true,
      isOptional: true,
      subject: { select: { name: true } },
      categories: { select: { categoryId: true, isOptional: true } },
    },
  });
  const rules = new Map(
    offerings.map((o) => [o.subjectId, { name: o.subject.name, rule: { isOptional: o.isOptional, categories: o.categories } }]),
  );
  const stranded = await strandedMarks(
    [{ classArmId: arm.id, label: classLabel(arm.classGroup.name, { name: arm.name }), categoryId: newCategoryId }],
    rules,
  );
  if (stranded.length > 0) refuseWith(stranded);
  return [...rules].map(([subjectId, { rule }]) => ({
    classArmId: arm.id,
    subjectId,
    was: offeredTo(rule, arm.categoryId),
    now: offeredTo(rule, newCategoryId),
  }));
}

/// Sets which categories of arm a class subject is for. Empty = every arm. Refused while unpublished marks would be left outside the arms' subjects.
export async function setSubjectCategories(actorUserId: string, classGroupId: string, input: z.infer<typeof subjectCategoriesInput>) {
  const offering = await prisma.subjectOffering.findFirst({
    where: { classGroupId, subjectId: input.subjectId, subject: { archivedAt: null }, classGroup: { archivedAt: null } },
    select: {
      id: true,
      branchId: true,
      isOptional: true,
      subject: { select: { name: true } },
      categories: { select: { categoryId: true, isOptional: true } },
      classGroup: { select: { name: true, arms: { where: { archivedAt: null }, select: { id: true, name: true, categoryId: true } } } },
    },
  });
  if (!offering) return null;
  if (input.categories.length > 0) {
    const live = await prisma.classCategory.count({
      where: { branchId: offering.branchId, archivedAt: null, id: { in: input.categories.map((c) => c.categoryId) } },
    });
    if (live !== input.categories.length)
      throw new ConflictError("Some of those categories do not exist in this branch (or are archived).");
  }
  const rule: OfferingRule = { isOptional: offering.isOptional, categories: input.categories };
  const stranded = await strandedMarks(
    offering.classGroup.arms.map((a) => ({ classArmId: a.id, label: classLabel(offering.classGroup.name, a), categoryId: a.categoryId })),
    new Map([[input.subjectId, { name: offering.subject.name, rule }]]),
  );
  if (stranded.length > 0) refuseWith(stranded);
  const before: OfferingRule = { isOptional: offering.isOptional, categories: offering.categories };
  const changes = offering.classGroup.arms.map((a) => ({
    classArmId: a.id,
    subjectId: input.subjectId,
    was: offeredTo(before, a.categoryId),
    now: offeredTo(rule, a.categoryId),
  }));
  const ticked = await prisma.$transaction(async (tx) => {
    await tx.subjectOfferingCategory.deleteMany({ where: { offeringId: offering.id } });
    if (input.categories.length > 0)
      await tx.subjectOfferingCategory.createMany({
        data: input.categories.map((c) => ({
          branchId: offering.branchId,
          offeringId: offering.id,
          categoryId: c.categoryId,
          isOptional: c.isOptional,
        })),
      });
    await tx.auditLog.create({
      data: {
        actorUserId,
        action: "SUBJECT_CATEGORIES_SET",
        targetType: "ClassGroup",
        targetId: classGroupId,
        afterValue: { subjectId: input.subjectId, categories: input.categories },
        beforeValue: { subjectId: input.subjectId, categories: offering.categories },
      },
    });
    return keepTakers(tx, actorUserId, offering.branchId, changes);
  });
  return { categories: input.categories, ticked };
}
