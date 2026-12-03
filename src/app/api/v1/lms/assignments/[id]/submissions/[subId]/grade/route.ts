import { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { withAuthGated } from "@/lib/auth/branch-gate";
import { type AuthContext } from "@/lib/auth/with-auth";
import { ok, fail } from "@/lib/api/envelope";
import { gradeSubmissionSchema } from "@/lib/lms/validation";
import { gradeSubmission, getAssignmentById, LmsError } from "@/lib/lms/service";
import { handInsFor, setterOf } from "@/lib/lms/audience";
import { readJsonObject } from "@/lib/api/validate";

interface RouteParams {
  params: Promise<{ id: string; subId: string }>;
}

/**
 * PATCH /api/v1/lms/assignments/[id]/submissions/[subId]/grade
 */
export const PATCH = withAuthGated(
  "staff-write",
  async (req: NextRequest, auth: AuthContext, { params }: RouteParams) => {
    try {
      const { id: assignmentId, subId } = await params;
      const read = await readJsonObject(req);
      if (!read.ok) return read.response;
      const body = read.json as { branchId?: string } & Record<string, unknown>;
      const branchId = body.branchId;

      if (!branchId) {
        return fail("branchId is required", 400, "VALIDATION");
      }

      const parsed = gradeSubmissionSchema.safeParse(body);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message ?? "Invalid grade payload", 400, "VALIDATION");
      }

      // Only a hand-in this person may see can be marked by them (task 0139); any other is the same "not found" as an unknown one.
      const assignment = await getAssignmentById(branchId, assignmentId);
      const named = assignment.submissions.filter((s) => s.id === subId);
      if ((await handInsFor(auth.userId, branchId, await setterOf(assignment), named)).rows.length === 0)
        return fail("Submission not found", 404);

      const graded = await gradeSubmission(branchId, assignmentId, subId, parsed.data, auth.userId);

      return ok(graded);
    } catch (error) {
      if (error instanceof LmsError) {
        return fail(error.message, error.statusCode);
      }
      return fail("Unable to grade submission", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
