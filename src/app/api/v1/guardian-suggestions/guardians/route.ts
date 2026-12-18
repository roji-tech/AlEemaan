import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { GuardianError } from "@/lib/guardians/service";
import { SEARCHES_PER_WINDOW } from "@/lib/guardians/suggestion-rules";
import { searchForTeacher } from "@/lib/guardians/suggestions";

// GET /api/v1/guardian-suggestions/guardians?branchId=&q=   a class teacher looks for a guardian who is already here, to suggest them (task 0194). Not the guardian list: at least 3 letters of
// a NAME, at most 10 guardians of that branch, each with their name and the last 4 digits of their phone, never an e-mail or a child; not searchable by phone or e-mail. Only a class
// teacher of the branch, only while the branch allows it (403 otherwise; a branch that is not theirs is a 404). 429: too many searches.
const querySchema = z.object({
  branchId: z.string().trim().min(1, "branchId is required").max(64),
  q: z.string().trim().max(100, "Search for at most 100 characters.").default(""),
});

export const GET = withAuth(
  validate(
    { query: querySchema },
    withBranch<Parsed<undefined, z.infer<typeof querySchema>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "staff-write" },
      async (_req, auth, _ctx, { query }) => {
        if (!(await reserveAttempt(`guardian-suggest-search:${auth.userId}`, SEARCHES_PER_WINDOW)))
          return noStore(fail("Too many searches. Wait a few minutes and try again.", 429, "RATE_LIMITED"));
        try {
          return noStore(ok({ guardians: await searchForTeacher(auth.userId, query.branchId, query.q) }));
        } catch (error) {
          if (error instanceof GuardianError) return noStore(fail(error.message, error.status, error.code));
          throw error;
        }
      },
    ),
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
