import { z } from "zod";
import { Role } from "@prisma/client";
import { ok, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { armBranchOf } from "@/lib/academics/results";
import { getArmReportCards } from "@/lib/academics/report-card";
import { structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };
const query = z.object({
  periodId: z.string().min(1),
  preview: z.enum(["true", "false"]).optional(),
  studentIds: z.string().optional(),
});

// GET /api/v1/academics/arms/[id]/report-cards?periodId=&preview=&studentIds=   all (or filtered) report cards of a class arm for bulk PDF export.
export const GET = withAuth<Context>(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => armBranchOf((await ctx.params).id), as: "staff-read" },
      async (_req, auth, ctx, { query: q }, branch) =>
        structureCall("ARM_REPORT_CARDS", async () => {
          const armId = (await ctx.params).id;
          const studentIds = q.studentIds
            ? q.studentIds
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined;
          const cards = await getArmReportCards(
            { userId: auth.userId, role: branch.role },
            branch.branchId,
            armId,
            q.periodId,
            q.preview === "true",
            studentIds,
          );
          return noStore(ok({ cards }));
        }),
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
