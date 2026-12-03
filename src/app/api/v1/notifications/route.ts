import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { markNoticesRead, noticesFor } from "@/lib/notifications/staff-notices";

// An administrator's own notices (task 0153). The service answers only the caller's, and only for branches they administer now (`adminScope`).
//
// GET   /api/v1/notifications                              { unread, items }: the newest 30.
// PATCH /api/v1/notifications { all: true } | { ids: [] }  marks them read.
const body = z.union([z.strictObject({ all: z.literal(true) }), z.strictObject({ ids: z.array(z.string().min(1)).min(1).max(100) })]);

export const GET = withAuth(
  async (_req, auth) => {
    try {
      return noStore(ok(await noticesFor(auth.userId)));
    } catch (error) {
      console.error("[NOTIFICATIONS_GET_ERROR]", error);
      return fail("Couldn't load your notifications.", 500, "INTERNAL");
    }
  },
  { roles: [Role.ADMIN] },
);

export const PATCH = withAuth(
  validate({ body }, async (_req, auth: { userId: string }, _ctx, input) => {
    try {
      const read = await markNoticesRead(auth.userId, "all" in input.body ? "all" : input.body.ids);
      return ok({ read });
    } catch (error) {
      console.error("[NOTIFICATIONS_READ_ERROR]", error);
      return fail("That didn't work.", 500, "INTERNAL");
    }
  }),
  { roles: [Role.ADMIN] },
);
