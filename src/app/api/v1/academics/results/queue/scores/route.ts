import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { approverScope, covers } from "@/lib/academics/approver-scope";
import { scoresQuery, sheetScores } from "@/lib/academics/results-workflow";
import { notFound, structureCall } from "@/lib/academics/structure-http";

// GET /api/v1/academics/results/queue/scores?branchId=&periodId=&classArmId=&subjectId=   (task 0161) the saved marks of one sheet in the review queue. The same people as the queue:
// administrators of the branch, and an approver for the arms in their scope. Anyone else, an arm outside the scope and a sheet with no results are the same 404.
export const GET = withAuth(
  validate(
    { query: scoresQuery },
    withBranch<Parsed<undefined, z.infer<typeof scoresQuery>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-read" },
      async (_req, auth, _ctx, { query }, branch) =>
        structureCall("RESULT_SCORES", async () => {
          if (branch.role !== Role.ADMIN) {
            const scope = await approverScope(query.branchId, auth.userId);
            if (!scope.approver || !covers(scope, query.classArmId)) return notFound("Result sheet");
          }
          const rows = await sheetScores(query);
          return rows ? ok({ rows }) : notFound("Result sheet");
        }),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] },
);
