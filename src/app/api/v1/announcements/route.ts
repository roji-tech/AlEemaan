import { NextRequest } from "next/server";
import { Role, AnnouncementStatus } from "@prisma/client";
import { withAuthGated } from "@/lib/auth/branch-gate";
import { type AuthContext } from "@/lib/auth/with-auth";
import { ok, fail } from "@/lib/api/envelope";
import { createAnnouncementSchema } from "@/lib/announcements/validation";
import { listAnnouncements, createAnnouncement, AnnouncementPermissionError } from "@/lib/announcements/service";
import { viewersOf } from "@/lib/announcements/viewers";
import { readJsonBody } from "@/lib/api/validate";

/**
 * GET /api/v1/announcements?branchId=...&status=...
 */
export const GET = withAuthGated(
  "read-any",
  async (req: NextRequest, auth: AuthContext) => {
    try {
      const { searchParams } = new URL(req.url);
      const branchId = searchParams.get("branchId") ?? undefined;
      const statusParam = searchParams.get("status");
      const status = statusParam ? (statusParam.toUpperCase() as AnnouncementStatus) : undefined;

      // A branch asked for: as the person is there. None: everything their branches (each with its own role) let them see.
      const viewers = await viewersOf(auth.userId);
      const items = await listAnnouncements(branchId ? [viewers.in(branchId)] : viewers.all, { branchId, status });

      return ok(items);
    } catch (error) {
      console.error("[ANNOUNCEMENTS_LIST_ERROR]", error);
      return fail("Unable to retrieve announcements", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF, Role.STUDENT, Role.PARENT] },
);

/**
 * POST /api/v1/announcements
 * Publishes or drafts a targeted announcement.
 */
export const POST = withAuthGated(
  "staff-write",
  async (req: NextRequest, auth: AuthContext) => {
    try {
      const read = await readJsonBody(req);
      if (!read.ok) return read.response;
      const body = read.json;
      const parsed = createAnnouncementSchema.safeParse(body);

      if (!parsed.success) {
        return fail(
          parsed.error.issues[0]?.message ?? "Invalid announcement payload",
          400,
          "VALIDATION",
          parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        );
      }

      const viewer = (await viewersOf(auth.userId)).in(parsed.data.branchId ?? null);
      const created = await createAnnouncement(auth.userId, viewer, parsed.data);

      return ok(created, {}, 201);
    } catch (error) {
      if (error instanceof AnnouncementPermissionError) {
        return fail(error.message, 403, "FORBIDDEN");
      }
      console.error("[ANNOUNCEMENT_CREATE_ERROR]", error);
      return fail("Unable to create announcement", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
