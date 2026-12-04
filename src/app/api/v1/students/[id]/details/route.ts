import { after } from "next/server";
import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { readJsonBody } from "@/lib/api/validate";
import { branchIdsFor } from "@/lib/auth/branch-access";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { noticePupilChange } from "@/lib/notifications/staff-notices";
import { detailsEditor, detailsInput } from "@/lib/students/details";
import { studentBranchId, studentNotFound } from "@/lib/students/scope";
import { getStudent, updateStudent } from "@/lib/students/service";
import { pupilRestriction } from "@/lib/students/visibility";

type Context = { params: Promise<{ id: string }> };

// PATCH /api/v1/students/[id]/details { firstName?, middleName?, lastName?, arabicText?, gender?, dateOfBirth?, residence?, allowDuplicate? }
// A pupil's personal details (task 0142): an administrator of the branch, or the pupil's class teacher while the branch allows it (on unless turned off). No other field is accepted.
// A pupil the caller may not read is "not found"; one they may read but not change is 403; a namesake is 409 until `allowDuplicate` confirms it.
// `staff-read`: any member of staff of the pupil's branch gets this far (anyone else is "not found"); which of them may CHANGE this pupil is `detailsEditor`'s question, below.
export const PATCH = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>(
    { of: async (_input, _req, context) => studentBranchId((await context.params).id), as: "staff-read", refuse: studentNotFound },
    async (req, auth, context) => {
      const { id } = await context.params;
      const read = await readJsonBody(req, 4096);
      if (!read.ok) return read.response;
      try {
        // Who first, then what: someone who may not change this pupil learns nothing from a validation message.
        const pupil = await getStudent(id, await branchIdsFor(auth.userId), await pupilRestriction(auth.userId));
        if (!pupil) return studentNotFound();
        const editor = await detailsEditor(auth.userId, pupil);
        if (!editor) return fail("Only an administrator or this pupil's class teacher can change these details.", 403, "FORBIDDEN");

        const parsed = detailsInput.safeParse(read.json);
        if (!parsed.success)
          return fail(
            parsed.error.issues[0]?.message ?? "Some of the fields are not valid.",
            400,
            "VALIDATION",
            parsed.error.issues.slice(0, 20).map((i) => ({ path: ["body", ...i.path].join("."), message: i.message })),
          );

        const result = await updateStudent(auth.userId, id, parsed.data, editor === "CLASS_TEACHER" ? { via: "CLASS_TEACHER" } : {});
        if (result.ok) {
          // A class teacher's change is told to the branch's administrators (task 0153): written now, e-mailed after the answer.
          if (editor === "CLASS_TEACHER" && result.data.changed?.length)
            after(
              await noticePupilChange({ actorUserId: auth.userId, studentId: id, kind: "PUPIL_CHANGED", changed: result.data.changed }),
            );
          return ok({ saved: true });
        }
        return fail(result.error, result.code === "POSSIBLE_DUPLICATE" ? 409 : result.code === "NOT_FOUND" ? 404 : 400, result.code);
      } catch (error) {
        console.error("[STUDENT_DETAILS_ERROR]", error);
        return fail("Failed to save the details.", 500, "INTERNAL");
      }
    },
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] },
);
