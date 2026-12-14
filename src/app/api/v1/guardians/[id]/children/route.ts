import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { adminScope } from "@/lib/auth/branch-access";
import { GUARDIAN_NOT_FOUND, GuardianError, guardianDetail, guardianInScope } from "@/lib/guardians/service";
import { LINK_TRANSACTION, linkChildren } from "@/lib/guardians/linking";
import { addChildrenBody } from "@/lib/guardians/link-input";

type Context = { params: Promise<{ id: string }> };

// POST /api/v1/guardians/[id]/children { children: [{ studentId, relationship?, isMain? }] }   connect several pupils to this guardian at once (task 0185), all or nothing. The guardian
// must be in the caller's reach, and the caller must administer EVERY pupil's branch (another branch's pupil is the same 404 as an unknown one; an archived pupil 409). Audited.
type Body = z.infer<typeof addChildrenBody>;

export const POST = withAuth<Context>(
  validate<Body, undefined, AuthContext, Context>({ body: addChildrenBody }, async (_req, auth, ctx, { body }: Parsed<Body, undefined>) => {
    const guardianId = (await ctx.params).id;
    const scope = await adminScope(auth.userId);
    try {
      const added = await prisma.$transaction(async (tx) => {
        const found = await tx.guardian.findFirst({
          where: { id: guardianId, archivedAt: null, ...guardianInScope(scope) },
          select: { id: true },
        });
        if (!found) throw new GuardianError(GUARDIAN_NOT_FOUND, 404, "NOT_FOUND");
        return linkChildren(tx, scope, guardianId, body.children, auth.userId);
      }, LINK_TRANSACTION);
      return noStore(ok({ added, guardian: await guardianDetail(scope, guardianId) }, undefined, 201));
    } catch (error) {
      if (error instanceof GuardianError) return noStore(fail(error.message, error.status, error.code));
      throw error;
    }
  }),
  { roles: [Role.ADMIN] },
);
