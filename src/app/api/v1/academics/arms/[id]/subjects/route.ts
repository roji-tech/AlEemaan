import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { addClassSubjects } from "@/lib/academics/class-subjects";
import { armBranchId } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { isClassTeacherOf } from "@/lib/academics/teaching";
import { prisma } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };
const ids = z.array(z.string().min(1)).max(100).optional();
const body = z
  .strictObject({ subjectIds: ids, catalogIds: ids })
  .refine((b) => (b.subjectIds?.length ?? 0) + (b.catalogIds?.length ?? 0) > 0, { message: "Choose at least one subject." });
const gone = () => notFound("Class arm");
const refused = (message: string) => fail(message, 403, "FORBIDDEN");

// POST /api/v1/academics/arms/[id]/subjects { subjectIds?, catalogIds? }   ADDS subjects to the ones this arm's class studies (task 0139; subjects belong to the class, so every arm of it
// gets them): `subjectIds` are the branch's own, `catalogIds` come from the school's subject catalogue and first become subjects of the branch. Nothing is removed or reordered.
// An administrator of the branch, or the class teacher of this arm while the branch allows it (on by default; the catalogue has its own switch under it); anyone else 403.
// An arm of another branch is the same 404 as an unknown one. A subject or entry that cannot be used refuses the whole request (409).
export const POST = withAuth<Context>(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => armBranchId((await ctx.params).id), as: "staff-write", refuse: gone },
      async (_req, auth, ctx, { body }, branch) =>
        structureCall("ARM_SUBJECTS_ADD", async () => {
          const armId = (await ctx.params).id;
          const arm = await prisma.classArm.findFirst({
            where: { id: armId, branchId: branch.branchId, archivedAt: null },
            select: { classGroupId: true },
          });
          if (!arm) return gone();
          const chosen = { subjectIds: body.subjectIds ?? [], catalogIds: body.catalogIds ?? [] };
          if (branch.role !== Role.ADMIN) {
            const permissions = await staffPermissionsOf(branch.branchId);
            if (!permissions.classTeacherAddSubjects || !(await isClassTeacherOf(auth.userId, branch.branchId, armId)))
              return refused("Only an administrator, or the class teacher when the school allows it, can add this class's subjects.");
            if (chosen.catalogIds.length > 0 && !permissions.classTeacherAddFromCatalogue)
              return refused("Only an administrator can take a subject from the catalogue in this branch.");
          }
          const added = await addClassSubjects(auth.userId, branch.branchId, arm.classGroupId, chosen);
          return added === null ? gone() : ok({ added });
        }),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
