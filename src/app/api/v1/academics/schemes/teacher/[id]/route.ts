import { z } from "zod";
import { Role, SettingStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ok, fail } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { canAdminister, isSuperAdmin, resolveBranchRole } from "@/lib/auth/branch-access";
import { validateHierarchicalScheme } from "@/lib/settings/approvals";
import { audit, ConflictError } from "@/lib/academics/structure";
import { READ_ROLES, notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };

const patchDraftInput = z
  .strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    examMax: z.number().optional(),
    components: z
      .array(
        z.strictObject({
          name: z.string().optional(),
          maxScore: z.number(),
        }),
      )
      .optional(),
    reason: z.string().trim().min(1).max(500).optional(),
    isSharedWithBranch: z.boolean().optional(),
    submitForApproval: z.boolean().optional(),
    /// Stop using an approved scheme (task 0139): the class's own marking applies again to sheets with no marks.
    withdraw: z.literal(true).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to change.");

// GET /api/v1/academics/schemes/teacher/[id] - Read specific teacher scheme draft
export const GET = withAuth<Context>(
  async (_req, auth, ctx) =>
    structureCall("TEACHER_SCHEME_GET", async () => {
      const id = (await ctx.params).id;
      const draft = await prisma.assessmentSchemeDraft.findUnique({
        where: { id },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, name: true } },
        },
      });

      // Only someone on that branch's staff reads its schemes, shared or not (task 0139: a shared one could be read from any branch).
      if (!draft || !(await resolveBranchRole(auth.userId, draft.branchId))) return notFound("TeacherSchemeDraft");

      // Verify caller is either the owner, or an admin/staff with access if shared
      if (draft.teacherUserId !== auth.userId && !draft.isSharedWithBranch) {
        const adminMembership = await prisma.membership.findFirst({
          where: { userId: auth.userId, branchId: draft.branchId, role: Role.ADMIN },
        });
        if (!adminMembership && !(await isSuperAdmin(auth.userId))) {
          return notFound("TeacherSchemeDraft");
        }
      }

      return ok({
        draft: {
          id: draft.id,
          branchId: draft.branchId,
          subjectId: draft.subjectId,
          subjectName: draft.subject.name,
          teacherUserId: draft.teacherUserId,
          teacherName: draft.teacher.name,
          name: draft.name,
          totalMax: Number(draft.totalMax),
          examMax: Number(draft.examMax),
          components: Array.isArray(draft.caParts) ? draft.caParts : [],
          reason: draft.reason,
          status: draft.status,
          rejectionReason: draft.rejectionReason,
          isSharedWithBranch: draft.isSharedWithBranch,
          approvalId: draft.approvalId,
          createdAt: draft.createdAt.toISOString(),
          updatedAt: draft.updatedAt.toISOString(),
        },
      });
    }),
  { roles: READ_ROLES },
);

// PATCH /api/v1/academics/schemes/teacher/[id] - Edit draft or submit for approval
export const PATCH = withAuth<Context>(
  validate({ body: patchDraftInput }, async (_req, auth, ctx, { body }: Parsed<z.infer<typeof patchDraftInput>, undefined>) =>
    structureCall("TEACHER_SCHEME_PATCH", async () => {
      const id = (await ctx.params).id;
      const draft = await prisma.assessmentSchemeDraft.findUnique({
        where: { id },
      });

      if (!draft || !(await resolveBranchRole(auth.userId, draft.branchId))) return notFound("TeacherSchemeDraft");

      if (body.withdraw) {
        if (draft.teacherUserId !== auth.userId && !(await canAdminister(auth.userId, draft.branchId)))
          return fail("Only its teacher or an administrator of the branch can stop using this scheme", 403, "FORBIDDEN");
        const archived =
          draft.status === SettingStatus.APPROVED && draft.approvedSchemeId
            ? await prisma.assessmentScheme.updateMany({
                where: { id: draft.approvedSchemeId, branchId: draft.branchId, archivedAt: null },
                data: { archivedAt: new Date() },
              })
            : { count: 0 };
        if (archived.count === 0) return fail("Only an approved scheme that is in use can be stopped.", 409, "CONFLICT");
        await audit(auth.userId, "TEACHER_SCHEME_WITHDRAWN", "AssessmentSchemeDraft", draft.id, {
          branchId: draft.branchId,
          schemeId: draft.approvedSchemeId,
        });
        return ok({ draft: { id: draft.id, status: draft.status, inUse: false } });
      }

      if (draft.teacherUserId !== auth.userId && !(await isSuperAdmin(auth.userId))) {
        return fail("Only the teacher who created this draft can edit it", 403, "FORBIDDEN");
      }

      if (draft.status === SettingStatus.APPROVED) {
        return fail("An approved scheme cannot be edited directly. Create a new draft.", 409, "CONFLICT");
      }

      // Validate components if either components or examMax changed
      let normalizedComponents = draft.caParts;
      const examMax = body.examMax ?? Number(draft.examMax);

      if (body.components || body.examMax) {
        const componentsToValidate = body.components
          ? body.components.map((c) => ({ name: c.name, maxScore: c.maxScore }))
          : (draft.caParts as { name: string; maxScore: number }[]);

        const validation = validateHierarchicalScheme({
          examMax,
          caParts: componentsToValidate,
        });

        if (!validation.valid || !validation.normalizedComponents) {
          return fail(validation.error || "Invalid assessment scheme components", 400, "BAD_REQUEST");
        }
        normalizedComponents = validation.normalizedComponents;
      }

      const submit = body.submitForApproval;
      const newStatus = submit ? SettingStatus.PENDING : draft.status === SettingStatus.REJECTED ? SettingStatus.DRAFT : draft.status;

      // A form sends every field back; only a real change of the marks counts.
      const shape = (parts: unknown, exam: number) =>
        JSON.stringify([exam, (parts as { name: string; maxScore: number }[]).map((c) => [c.name, Number(c.maxScore)])]);
      const marksChange = shape(normalizedComponents, examMax) !== shape(draft.caParts, Number(draft.examMax));

      const updated = await prisma.$transaction(async (tx) => {
        let approvalId = draft.approvalId;
        // Marks entered while it waited point at its row (task 0139). The same lock `materialise` takes, so a first save cannot slip in between.
        await tx.$queryRaw`SELECT "id" FROM "AssessmentSchemeDraft" WHERE "id" = ${id} FOR UPDATE`;
        let { approvedSchemeId } = await tx.assessmentSchemeDraft.findUniqueOrThrow({ where: { id }, select: { approvedSchemeId: true } });
        if (marksChange && approvedSchemeId) {
          const row = await tx.assessmentScheme.findFirst({
            where: { id: approvedSchemeId, branchId: draft.branchId },
            select: { lockedAt: true, _count: { select: { results: true } } },
          });
          if (row && (row.lockedAt || row._count.results > 0))
            throw new ConflictError(
              "Marks have already been entered under this scheme, so its parts cannot change. Write a new scheme instead.",
            );
          if (row) await tx.assessmentScheme.delete({ where: { id: approvedSchemeId } });
          approvedSchemeId = null;
        }

        if (submit) {
          const approval = await tx.settingApproval.create({
            data: {
              settingKey: `teacher_scheme:${draft.id}`,
              targetType: "ASSESSMENT_SCHEME",
              targetId: draft.id,
              scope: "BRANCH",
              branchId: draft.branchId,
              actorUserId: auth.userId,
              reason: body.reason ?? draft.reason,
              status: SettingStatus.PENDING,
              proposedValue: {
                name: body.name ?? draft.name,
                subjectId: draft.subjectId,
                examMax,
                components: normalizedComponents,
              },
            },
          });
          approvalId = approval.id;
        }

        return tx.assessmentSchemeDraft.update({
          where: { id },
          data: {
            name: body.name ?? draft.name,
            examMax,
            caParts: normalizedComponents as Prisma.InputJsonValue,
            reason: body.reason ?? draft.reason,
            isSharedWithBranch: body.isSharedWithBranch ?? draft.isSharedWithBranch,
            status: newStatus,
            approvalId,
            approvedSchemeId,
            ...(submit ? { rejectionReason: null } : {}),
          },
        });
      });

      await audit(auth.userId, "TEACHER_SCHEME_PATCH", "AssessmentSchemeDraft", updated.id, {
        branchId: updated.branchId,
        submitted: Boolean(submit),
        status: updated.status,
      });

      return ok({
        draft: {
          id: updated.id,
          branchId: updated.branchId,
          subjectId: updated.subjectId,
          name: updated.name,
          totalMax: Number(updated.totalMax),
          examMax: Number(updated.examMax),
          components: updated.caParts,
          reason: updated.reason,
          status: updated.status,
          isSharedWithBranch: updated.isSharedWithBranch,
          approvalId: updated.approvalId,
        },
      });
    }),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
