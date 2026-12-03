import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { resultsFigures } from "@/lib/academics/results-figures";
import { structureCall } from "@/lib/academics/structure-http";

// GET /api/v1/academics/result-sheets/figures?branchId=   the counts above the tabs of the Results page (task 0140), read only: this term's marks in what this person may enter, where
// they stand (the branch for its administrators and general approvers) and how many pupils have a published result among the classes whose report cards they read. Another branch is a 404.
const query = z.object({ branchId: z.string().min(1, "branchId is required") });

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-read" },
      async (_req, auth, _ctx, { query }, branch) =>
        structureCall("RESULT_FIGURES", async () => ok({ figures: await resultsFigures(auth.userId, branch.role, query.branchId) })),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] },
);
