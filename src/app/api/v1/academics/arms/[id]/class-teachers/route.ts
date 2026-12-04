import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { classTeachersInput, setClassTeachers } from "@/lib/academics/class-teachers";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };

// PUT /api/v1/academics/arms/[id]/class-teachers { branchId, staffRecordIds, signerStaffRecordId }   who the arm's class teachers are and which of them signs its report cards
// (task 0152). Administrators of the branch; a branch named in the body that is not theirs is 403; an unknown, archived or other branch's arm is 404; a person who is not a live staff
// record of the branch, or a signer who is not one of the class teachers, is 409.
export const PUT = withAuth<Context>(
  validate(
    { body: classTeachersInput },
    withBranch<Parsed<z.infer<typeof classTeachersInput>, undefined>, AuthContext, Context>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, ctx, { body }) =>
        structureCall("ARM_CLASS_TEACHERS", async () => {
          const saved = await setClassTeachers(auth.userId, (await ctx.params).id, body);
          return saved ? ok(saved) : notFound("Class arm");
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
