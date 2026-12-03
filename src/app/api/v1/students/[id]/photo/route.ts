import { Role } from "@prisma/client";
import { withAuth } from "@/lib/auth/with-auth";
import { removeHandler, uploadHandler } from "@/lib/photos/http";

// POST /api/v1/students/[id]/photo  multipart/form-data, one field `file` (JPEG, PNG or WebP): sets or replaces the photograph (task 0144). DELETE removes it.
// Who may is `photoAccess`'s rule (lib/photos/service.ts): a person the caller may not see is "not found", one they may see but not change is 403.
export const POST = withAuth<{ params: Promise<{ id: string }> }>(uploadHandler("student"), {
  roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF],
});
export const DELETE = withAuth<{ params: Promise<{ id: string }> }>(removeHandler("student"), {
  roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF],
});
