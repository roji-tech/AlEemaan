import { resolveSubmitter } from "@/lib/lms/submitter";
import { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { withAuthGated } from "@/lib/auth/branch-gate";
import { type AuthContext } from "@/lib/auth/with-auth";
import { ok, fail } from "@/lib/api/envelope";
import { submitAssignmentSchema } from "@/lib/lms/validation";
import { submitAssignment, getAssignmentById, LmsError } from "@/lib/lms/service";
import { handInsFor, setterOf } from "@/lib/lms/audience";
import { readJsonObject } from "@/lib/api/validate";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/v1/lms/assignments/[id]/submissions?branchId=...
 */
export const GET = withAuthGated(
  "staff-read",
  async (req: NextRequest, auth: AuthContext, { params }: RouteParams) => {
    try {
      const { id } = await params;
      const { searchParams } = new URL(req.url);
      const branchId = searchParams.get("branchId");

      if (!branchId) {
        return fail("branchId query parameter is required", 400, "VALIDATION");
      }

      const assignment = await getAssignmentById(branchId, id);
      const handIns = await handInsFor(auth.userId, branchId, await setterOf(assignment), assignment.submissions);
      return ok(handIns.rows, { hidden: handIns.hidden });
    } catch (error) {
      if (error instanceof LmsError) {
        return fail(error.message, error.statusCode);
      }
      return fail("Unable to retrieve submissions", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);

/**
 * POST /api/v1/lms/assignments/[id]/submissions
 */
export const POST = withAuthGated(
  "staff-write",
  async (req: NextRequest, auth: AuthContext, { params }: RouteParams) => {
    try {
      const { id } = await params;
      const read = await readJsonObject(req);
      if (!read.ok) return read.response;
      const body = read.json as { branchId?: string } & Record<string, unknown>;
      const branchId = body.branchId;

      if (!branchId) {
        return fail("branchId is required", 400, "VALIDATION");
      }

      const parsed = submitAssignmentSchema.safeParse(body);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message ?? "Invalid submission", 400, "VALIDATION");
      }

      const who = await resolveSubmitter(auth.userId, branchId, body.studentId);
      if (!who.ok) return fail(who.message, who.status, who.status === 403 ? "FORBIDDEN" : "VALIDATION");
      const studentId = who.studentId;
      const work = await getAssignmentById(branchId, id);
      if ((await handInsFor(auth.userId, branchId, await setterOf(work), [{ studentId }])).rows.length === 0)
        return fail("You can record work only for pupils of your classes, or for work you set.", 403, "FORBIDDEN");

      const submission = await submitAssignment(branchId, id, studentId, parsed.data);
      return ok(submission, {}, 201);
    } catch (error) {
      if (error instanceof LmsError) {
        return fail(error.message, error.statusCode);
      }
      return fail("Unable to submit assignment", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
