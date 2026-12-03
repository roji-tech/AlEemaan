import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { templateMarks } from "@/lib/results/templates";

// WHICH assessment scheme and grade scale a class's marks use (task 0116 D7), in one place: mark entry saves against them and the staff overview and class page show them (task 0139), so
// what a teacher is told is what their marks will be graded by. The scheme: the class's own, else its result template's, else the branch's default. The scale: the template side's
// (`templateMarks`), else the branch's default. Either is `null` when none is set up. A template naming an archived scheme or scale is a ConflictError saying which (templateMarks).

const withComponents = { components: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } } satisfies Prisma.AssessmentSchemeInclude;
const withBands = { bands: { orderBy: { minScore: "asc" } } } satisfies Prisma.GradeScaleInclude;

/// `hosted: false`: the branch's default is never a scheme made for a template or a school-wide one hosted here.
export const branchDefaultScheme = (branchId: string) =>
  prisma.assessmentScheme.findFirst({ where: { branchId, classGroupId: null, archivedAt: null, hosted: false }, include: withComponents });

export const branchDefaultScale = (branchId: string) =>
  prisma.gradeScale.findFirst({ where: { branchId, isDefault: true, archivedAt: null }, include: withBands });

export async function marksSetupFor(branchId: string, classGroupId: string) {
  const own = await prisma.assessmentScheme.findFirst({ where: { branchId, classGroupId, archivedAt: null }, include: withComponents });
  const fromTemplate = await templateMarks(branchId, classGroupId, own === null);
  const scheme = own ?? fromTemplate.scheme ?? (await branchDefaultScheme(branchId));
  const scale = fromTemplate.scale ?? (await branchDefaultScale(branchId));
  return { scheme, scale };
}
