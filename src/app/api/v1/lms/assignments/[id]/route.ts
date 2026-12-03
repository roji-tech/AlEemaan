import { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { withAuthGated } from "@/lib/auth/branch-gate";
import { ok, fail } from "@/lib/api/envelope";
import { updateAssignmentSchema } from "@/lib/lms/validation";
import { isBranchStaff, hideSubmissions, handInsFor, setterOf } from "@/lib/lms/audience";
import { getAssignmentById, updateAssignment, archiveAssignment, LmsError, PUPIL_VISIBLE_ASSIGNMENT_STATUSES } from "@/lib/lms/service";
import { readJsonObject } from "@/lib/api/validate";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/v1/lms/assignments/[id]?branchId=...
 */
export const GET = withAuthGated(
  "read-any",
  async (req: NextRequest, auth, { params }: RouteParams) => {
    try {
      const { id } = await params;
      const { searchParams } = new URL(req.url);
      const branchId = searchParams.get("branchId");

      if (!branchId) {
        return fail("branchId query parameter is required", 400, "VALIDATION");
      }

      const assignment = await getAssignmentById(branchId, id);
      if (await isBranchStaff(auth.userId, branchId)) {
        const handIns = await handInsFor(auth.userId, branchId, await setterOf(assignment), assignment.submissions);
        return ok({ ...assignment, submissions: handIns.rows });
      }
      if (!PUPIL_VISIBLE_ASSIGNMENT_STATUSES.includes(assignment.status)) return fail("Assignment not found", 404, "NOT_FOUND");
      return ok(hideSubmissions(assignment));
    } catch (error) {
      if (error instanceof LmsError) {
        return fail(error.message, error.statusCode, "NOT_FOUND");
      }
      return fail("Unable to retrieve assignment", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.STUDENT, Role.PARENT] },
);

/**
 * PATCH /api/v1/lms/assignments/[id]
 */
export const PATCH = withAuthGated(
  "staff-write",
  async (req: NextRequest, _auth, { params }: RouteParams) => {
    try {
      const { id } = await params;
      const read = await readJsonObject(req);
      if (!read.ok) return read.response;
      const body = read.json as { branchId?: string } & Record<string, unknown>;
      const branchId = body.branchId;

      if (!branchId) {
        return fail("branchId is required", 400, "VALIDATION");
      }

      const parsed = updateAssignmentSchema.safeParse(body);
      if (!parsed.success) {
        return fail(parsed.error.issues[0]?.message ?? "Invalid payload", 400, "VALIDATION");
      }

      const updated = await updateAssignment(branchId, id, parsed.data);
      return ok(updated);
    } catch (error) {
      if (error instanceof LmsError) {
        return fail(error.message, error.statusCode);
      }
      return fail("Unable to update assignment", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);

/**
 * DELETE /api/v1/lms/assignments/[id]?branchId=...
 */
export const DELETE = withAuthGated(
  "staff-write",
  async (req: NextRequest, _auth, { params }: RouteParams) => {
    try {
      const { id } = await params;
      const { searchParams } = new URL(req.url);
      const branchId = searchParams.get("branchId");

      if (!branchId) {
        return fail("branchId is required", 400, "VALIDATION");
      }

      await archiveAssignment(branchId, id);
      return ok({ archived: true });
    } catch (error) {
      if (error instanceof LmsError) {
        return fail(error.message, error.statusCode);
      }
      return fail("Unable to archive assignment", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
