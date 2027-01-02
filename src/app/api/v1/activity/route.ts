import { z } from "zod";
import { ok, fail, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { parseCursorPagination } from "@/lib/api/pagination";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { isCalendarDay } from "@/lib/activity/rules";
import { listActivity } from "@/lib/activity/service";

// GET /api/v1/activity?action=&actor=&from=&to=&limit=&after=   what the app records of who did what (task 0197), newest first. A superadmin only: a row carries no branch.
const day = z.string().refine(isCalendarDay, "Give a date as YYYY-MM-DD.");
const query = z.object({
  action: z.string().min(1).max(100).optional(),
  actor: z.string().trim().min(1).max(200).optional(),
  from: day.optional(),
  to: day.optional(),
});

export const GET = withAuth(
  validate({ query }, async (req, _auth: AuthContext, _ctx, { query: filters }: Parsed<undefined, z.infer<typeof query>>) => {
    const page = parseCursorPagination(req.nextUrl.searchParams, { defaultLimit: 50 });
    if (!page.ok) return fail("Some of the query parameters are not valid.", 400, "VALIDATION", page.issues);
    const { items, actions, meta } = await listActivity(filters, page);
    return noStore(ok({ items, actions }, meta));
  }),
  { superAdmin: true },
);
