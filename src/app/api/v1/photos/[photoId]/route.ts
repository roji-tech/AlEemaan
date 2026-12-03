import { Role } from "@prisma/client";
import { fail } from "@/lib/api/envelope";
import { isPlausibleId } from "@/lib/api/ids";
import { withAuth } from "@/lib/auth/with-auth";
import { photoResponse } from "@/lib/photos/http";
import { readPhoto } from "@/lib/photos/service";

type Context = { params: Promise<{ photoId: string }> };

// GET /api/v1/photos/[photoId]?size=small  A photograph (task 0144), for a signed-in member of staff who may see the person. Not found for anyone else.
export const GET = withAuth<Context>(
  async (req, auth, context) => {
    const { photoId } = await context.params;
    if (!isPlausibleId(photoId)) return fail("Not found", 404, "NOT_FOUND");
    const result = await readPhoto(auth.userId, photoId, req.nextUrl.searchParams.get("size") === "small" ? "small" : "full");
    return result.ok ? photoResponse(result.bytes) : fail(result.message, result.status, result.code);
  },
  { roles: [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF] },
);
