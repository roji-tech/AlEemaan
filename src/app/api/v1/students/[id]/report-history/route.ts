import { z } from "zod";
import { Role } from "@prisma/client";
import { ok, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { getReportExtrasHistory, studentBranch } from "@/lib/academics/report-card";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { mayReadPupilResults } from "@/lib/students/visibility";

type Context = { params: Promise<{ id: string }> };
const query = z.object({ periodId: z.string().min(1) });

// GET /api/v1/students/[id]/report-history?periodId=   audit trail of who edited remarks, trait ratings, and attendance for this pupil and term.
export const GET = withAuth<Context>(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => studentBranch((await ctx.params).id), as: "staff-read", refuse: () => notFound("Student") },
      async (_req, auth, ctx, { query: q }, branch) =>
        structureCall("REPORT_HISTORY", async () => {
          const studentId = (await ctx.params).id;
          if (!(await mayReadPupilResults(auth.userId, branch.branchId, branch.role, studentId))) return notFound("Student");
          return noStore(ok({ history: await getReportExtrasHistory(branch.branchId, studentId, q.periodId) }));
        }),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] },
);
