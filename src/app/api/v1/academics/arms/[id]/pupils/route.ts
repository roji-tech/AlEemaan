import { z } from "zod";
import { after } from "next/server";
import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { armLabel } from "@/lib/academics/class-label";
import { staffPermissionsOf } from "@/lib/academics/staff-permissions";
import { armBranchId } from "@/lib/academics/structure";
import { notFound } from "@/lib/academics/structure-http";
import { isClassTeacherOf } from "@/lib/academics/teaching";
import { noticePupilChange } from "@/lib/notifications/staff-notices";
import { createStudent, studentInputSchema } from "@/lib/students/service";
import { prisma } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };

/// The ONLY fields a pupil added here may carry (task 0149): the details a class teacher may also correct. Strict, so an admission number, a class, a guardian or a draft flag is refused,
/// not ignored. The class comes from the address.
const body = z.strictObject(
  studentInputSchema.pick({
    firstName: true,
    middleName: true,
    lastName: true,
    arabicText: true,
    gender: true,
    dateOfBirth: true,
    residence: true,
    allowDuplicate: true,
  }).shape,
);
const gone = () => notFound("Class arm");
/// Per teacher, in the limiter's five-minute window: far more than anyone types, and a stop for a script.
const ADDS_PER_WINDOW = 40;

// POST /api/v1/academics/arms/[id]/pupils { firstName, middleName?, lastName, arabicText?, gender, dateOfBirth?, residence?, allowDuplicate? }
// A new pupil placed in this arm in the active session (task 0149): an administrator of the branch, or the class teacher of this arm while the branch allows it (on by default); anyone
// else 403. An arm of another branch is the same 404 as an unknown one. 409: a namesake until `allowDuplicate` confirms it, or no active session.
export const POST = withAuth<Context>(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, Context>(
      { of: async (_input, _req, ctx) => armBranchId((await ctx.params).id), as: "staff-write", refuse: gone },
      async (_req, auth, ctx, { body }, branch) => {
        try {
          const armId = (await ctx.params).id;
          const arm = await prisma.classArm.findFirst({
            where: { id: armId, branchId: branch.branchId, archivedAt: null, classGroup: { archivedAt: null } },
            select: { id: true, name: true, isDefault: true, classGroup: { select: { name: true } } },
          });
          if (!arm) return gone();
          const asClassTeacher = branch.role !== Role.ADMIN;
          if (asClassTeacher) {
            const permissions = await staffPermissionsOf(branch.branchId);
            if (!permissions.classTeacherAddPupils || !(await isClassTeacherOf(auth.userId, branch.branchId, armId)))
              return fail(
                "Only an administrator, or the class teacher when the school allows it, can add a pupil to this class.",
                403,
                "FORBIDDEN",
              );
          }
          if (!(await reserveAttempt(`class-pupil-add:${auth.userId}`, ADDS_PER_WINDOW)))
            return fail("Too many pupils added at once. Wait a few minutes and try again.", 429, "RATE_LIMITED");

          const place = { armId: arm.id, className: arm.classGroup.name, armName: armLabel(arm) || null };
          const result = await createStudent(
            auth.userId,
            { ...body, branchId: branch.branchId, isDraft: false },
            { place, ...(asClassTeacher ? { via: "CLASS_TEACHER" as const } : {}) },
          );
          if (!result.ok) {
            if (result.code === "POSSIBLE_DUPLICATE")
              return fail(result.error, 409, "POSSIBLE_DUPLICATE", [{ path: "allowDuplicate", message: result.error }]);
            return fail(result.error, result.code === "NO_ACTIVE_SESSION" ? 409 : 400, result.code);
          }
          const student = result.data.student as { id: string; admissionNo: string };
          // Told to the branch's administrators (task 0153) when a class teacher did it: written now, e-mailed after the answer.
          if (asClassTeacher) after(await noticePupilChange({ actorUserId: auth.userId, studentId: student.id, kind: "PUPIL_ADDED" }));
          return ok({ id: student.id, admissionNo: student.admissionNo }, {}, 201);
        } catch (error) {
          console.error("[CLASS_PUPIL_ADD_ERROR]", error);
          return fail("Failed to add the pupil.", 500, "INTERNAL");
        }
      },
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
