import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ok, fail } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { bulkMarkAttendanceSchema, rollCallQuerySchema, attendanceFailure } from "@/lib/attendance/http";
import { getBranchRollCall, markBranchAttendance } from "@/lib/attendance/service";
import { attendancePlaces, checkArmAttendanceAccess } from "@/lib/attendance/access";

const STAFF_ROLES = [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] as const;
const WRITE_ROLES = [Role.ADMIN, Role.TEACHING_STAFF] as const;

export const academicsAttendanceQuerySchema = rollCallQuerySchema.extend({
  classArmId: z.string().optional(),
});

export const academicsBulkMarkSchema = bulkMarkAttendanceSchema.extend({
  classArmId: z.string().optional(),
});

/**
 * GET /api/v1/academics/attendance?branchId=...&className=...&arm=...&classArmId=...
 * Staff only. Retrieves roll-call roster with arm permission enforcement.
 */
export const GET = withAuth(
  async (req, auth: AuthContext) => {
    try {
      const { searchParams } = new URL(req.url);
      const query = academicsAttendanceQuerySchema.safeParse({
        branchId: searchParams.get("branchId") ?? undefined,
        className: searchParams.get("className") ?? undefined,
        arm: searchParams.get("arm") || undefined,
        classArmId: searchParams.get("classArmId") || undefined,
        date: searchParams.get("date") || undefined,
      });

      if (!query.success) {
        return fail(
          query.error.issues[0]?.message ?? "Invalid query",
          400,
          "VALIDATION",
          query.error.issues.map((i) => ({ path: `query.${i.path.join(".")}`, message: i.message })),
        );
      }

      return rollCallInBranch(req, auth, undefined, query.data);
    } catch (error) {
      console.error("[ACADEMICS_ATTENDANCE_GET_ERROR]", error);
      return fail("Unable to retrieve attendance roll call", 500, "INTERNAL");
    }
  },
  { roles: STAFF_ROLES },
);

const rollCallInBranch = withBranch<z.infer<typeof academicsAttendanceQuerySchema>, AuthContext, unknown>(
  { of: (q) => q.branchId, as: "staff-read", refuse: () => attendanceFailure("NOT_FOUND") },
  async (_req, auth, _ctx, query, { role }) => {
    let armIdToCheck = query.classArmId;
    let resolvedClassName = query.className;
    let resolvedArm = query.arm;

    if (armIdToCheck) {
      const arm = await prisma.classArm.findFirst({
        where: { id: armIdToCheck, branchId: query.branchId, archivedAt: null },
        include: { classGroup: { select: { name: true } } },
      });
      if (arm) {
        resolvedClassName = arm.classGroup.name;
        resolvedArm = arm.name;
      }
    } else if (resolvedArm && resolvedClassName) {
      const arm = await prisma.classArm.findFirst({
        where: { branchId: query.branchId, name: resolvedArm, classGroup: { name: resolvedClassName }, archivedAt: null },
        select: { id: true },
      });
      armIdToCheck = arm?.id;
    }

    if (role !== Role.ADMIN && armIdToCheck) {
      const access = await checkArmAttendanceAccess(query.branchId, auth.userId, armIdToCheck);
      if (!access.allowed) {
        return fail("You do not have permission to view attendance for this arm.", 403, "FORBIDDEN");
      }
    }

    const dateStr = query.date ?? new Date().toISOString().slice(0, 10);
    const result = await getBranchRollCall({
      branchId: query.branchId,
      className: resolvedClassName,
      arm: resolvedArm,
      dateStr,
      actorRole: role,
      // A class asked for by name alone, or by an arm no record matches, still gives only the pupils whose register this person keeps (task 0139).
      places: role === Role.ADMIN ? null : await attendancePlaces(query.branchId, auth.userId),
    });

    if (!result.ok) {
      if (result.failure === "UNAUTHORIZED") return fail("You do not have permission to view attendance for this arm.", 403, "FORBIDDEN");
      return attendanceFailure(result.failure);
    }

    return ok(result.data);
  },
);

/**
 * POST /api/v1/academics/attendance
 * Staff only. Records or updates attendance roll call with arm permission enforcement.
 */
export const POST = withAuth(
  validate(
    { body: academicsBulkMarkSchema },
    withBranch<Parsed<z.infer<typeof academicsBulkMarkSchema>, undefined>, AuthContext, unknown>(
      {
        of: ({ body }) => body.branchId,
        as: "staff-write",
        refuse: (why) => attendanceFailure(why === "FORBIDDEN" ? "UNAUTHORIZED" : "NOT_FOUND"),
      },
      async (_req, auth, _ctx, { body }, { role }) => {
        // Not an administrator: the arm named must be theirs, and so must every pupil marked (task 0139) - naming their own arm does not reach another arm's pupils.
        if (role !== Role.ADMIN && body.classArmId) {
          const access = await checkArmAttendanceAccess(body.branchId, auth.userId, body.classArmId);
          if (!access.allowed) {
            return fail("You do not have permission to mark attendance for this arm.", 403, "FORBIDDEN");
          }
        }

        const result = await markBranchAttendance({
          branchId: body.branchId,
          actorUserId: auth.userId,
          actorRole: role,
          input: body,
          places: role === Role.ADMIN ? null : await attendancePlaces(body.branchId, auth.userId),
        });

        if (!result.ok) {
          return attendanceFailure(result.failure);
        }

        return ok(result.data);
      },
    ),
  ),
  { roles: WRITE_ROLES },
);
