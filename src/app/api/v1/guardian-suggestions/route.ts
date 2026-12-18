import { z } from "zod";
import { Role } from "@prisma/client";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { adminScope } from "@/lib/auth/branch-access";
import { GuardianError } from "@/lib/guardians/service";
import { suggestionBody, type SuggestionBody } from "@/lib/guardians/suggestion-input";
import { SUGGESTIONS_PER_WINDOW } from "@/lib/guardians/suggestion-rules";
import { createSuggestion, mySuggestions, suggestionsToReview } from "@/lib/guardians/suggestions";

// Class teachers suggest guardians; an administrator approves (task 0194).
//
// GET  /api/v1/guardian-suggestions?as=mine                          the caller's own suggestions, newest first, with where each stands (an existing guardian shown by name and the last 4 digits of
//                                                                    the phone). Nobody else's.
// GET  /api/v1/guardian-suggestions?as=review&status=waiting|decided the suggestions of the branches the caller administers, in full (administrators and superadmins; anyone else 403).
// POST /api/v1/guardian-suggestions { guardianId | name, phone?, email?, note?, pupils: [{ studentId, relationship?, relationshipNote? }] }
//      a class teacher sends one: an existing guardian, or a new one, for 1 to 20 pupils of a class they are class teacher of, while their branch allows it (Settings, off by default). The
//      branch is read from the pupils. A pupil that is not theirs is the same 404 as an unknown one. 403: the setting is off, or the caller is not a class teacher (an administrator adds
//      guardians directly). 409: 20 already waiting, a repeat of a waiting one, or every pupil already has that guardian. 429: too many sent. Audited; the branch's administrators get a notice.
const query = z.object({
  as: z.enum(["mine", "review"]),
  status: z.enum(["waiting", "decided"]).default("waiting"),
});

export const GET = withAuth(
  validate({ query }, async (_req, auth, _ctx: unknown, { query: asked }) => {
    if (asked.as === "mine") return noStore(ok({ suggestions: await mySuggestions(auth.userId) }));
    const scope = await adminScope(auth.userId);
    if (!scope.superAdmin && scope.branchIds.length === 0)
      return noStore(fail("Only administrators decide suggestions.", 403, "FORBIDDEN"));
    return noStore(ok({ suggestions: await suggestionsToReview(scope, asked.status) }));
  }),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);

export const POST = withAuth(
  validate<SuggestionBody, undefined, AuthContext, unknown>(
    { body: suggestionBody },
    async (_req, auth, _ctx, { body }: Parsed<SuggestionBody, undefined>) => {
      if (!(await reserveAttempt(`guardian-suggest:${auth.userId}`, SUGGESTIONS_PER_WINDOW)))
        return noStore(fail("Too many suggestions at once. Wait a few minutes and try again.", 429, "RATE_LIMITED"));
      try {
        const made = await createSuggestion(auth.userId, body);
        return noStore(ok({ id: made.id, pupils: made.pupils }, undefined, 201));
      } catch (error) {
        if (error instanceof GuardianError) return noStore(fail(error.message, error.status, error.code));
        throw error;
      }
    },
  ),
  { roles: [Role.ADMIN, Role.TEACHING_STAFF] },
);
