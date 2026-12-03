import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { branchGrading } from "@/lib/academics/staff-overview";
import { structureCall } from "@/lib/academics/structure-http";

// GET /api/v1/academics/result-sheets/grading?branchId=   the assessment parts and grade bands in use in one branch (task 0139), read only: its default first, then whatever differs for the
// classes this person works with (an administrator of the branch: every class; other staff: the ones they are class or subject teacher of). Another branch is a 404.
const query = z.object({ branchId: z.string().min(1, "branchId is required") });

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-read" },
      async (_req, auth, _ctx, { query }, branch) =>
        structureCall("RESULT_GRADING", async () => ok({ items: await branchGrading(auth.userId, query.branchId, branch.role) })),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] },
);
