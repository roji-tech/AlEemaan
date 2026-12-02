import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ok, fail } from "@/lib/api/envelope";
import { withAuth } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { getSession, updateSession, updateSessionSchema, DomainError } from "@/lib/academics/sessions";
import { attachBreaks } from "@/lib/academics/session-breaks";
import { readJsonBody } from "@/lib/api/validate";

type Context = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/academics/sessions/[id]
 * Authenticated. Retrieves session detail and periods.
 */
export const GET = withAuth<Context>(async (_req, _auth, context) => {
  const { id } = await context.params;
  try {
    const session = await getSession(id);
    if (!session) {
      return fail(`Academic session "${id}" not found`, 404, "NOT_FOUND");
    }
    return ok({ session: (await attachBreaks([session]))[0] });
  } catch (error) {
    console.error("[ACADEMIC_SESSION_GET_DETAIL_ERROR]", error);
    return fail("Unable to load academic session", 500, "INTERNAL");
  }
});

/**
 * PATCH /api/v1/academics/sessions/[id]
 * Admin-only. Updates session metadata or activates/closes it.
 */
export const PATCH = withAuth<Context>(
  async (req, admin, context) => {
    const read = await readJsonBody(req);
    if (!read.ok) return read.response;
    const body = read.json;

    const parsed = updateSessionSchema.safeParse(body);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message ?? "Invalid update payload",
        400,
        "VALIDATION",
        parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      );
    }

    // After the body is checked (as before): the caller must administer the session's branch - another branch's session is "not found", like an unknown id.
    return updateInBranch(req, admin, context, parsed.data);
  },
  { roles: [Role.ADMIN] },
);

const updateInBranch = withBranch<z.infer<typeof updateSessionSchema>, { userId: string }, Context>(
  {
    of: async (_input, _req, context) => (await getSession((await context.params).id))?.branchId ?? null,
    as: "administer",
    refuse: async (_why, context) => fail(`Academic session "${(await context.params).id}" not found`, 404, "NOT_FOUND"),
  },
  async (_req, admin, context, data) => {
    const { id } = await context.params;
    try {
      const before = await getSession(id);
      if (!before) return fail(`Academic session "${id}" not found`, 404, "NOT_FOUND");

      const updated = await updateSession(id, data);

      await prisma.auditLog.create({
        data: {
          actorUserId: admin.userId,
          action: "ACADEMIC_SESSION_UPDATED",
          targetType: "AcademicSession",
          targetId: id,
          beforeValue: { status: before.status, label: before.label, arabicText: before.arabicText },
          afterValue: { status: updated.status, label: updated.label, arabicText: updated.arabicText },
        },
      });

      return ok({ session: updated });
    } catch (error: unknown) {
      const msg = error instanceof DomainError ? error.message : "Failed to update academic session";
      console.error("[ACADEMIC_SESSION_PATCH_ERROR]", error);
      return fail(msg, 400, "SESSION_UPDATE_FAILED");
    }
  },
);
