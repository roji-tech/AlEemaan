import { fail, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { rejectPending } from "@/lib/academics/subject-catalog-pending";
import { rejectPendingInput } from "@/lib/academics/subject-catalog-rules";

// POST /api/v1/subject-catalog/pending/reject { name }   (task 0157) The name is kept out of the catalogue (as an archived entry); the branches' subjects are not touched.
// 404 when nothing waits under the name; 409 when the catalogue already has it. SUPERADMIN only.
const WRITES_PER_WINDOW = 60; // per superadmin per 5 minutes, shared with the catalogue's other changes

export const POST = withAuth(
  validate({ body: rejectPendingInput }, async (_req, auth, _ctx, { body }) => {
    if (!(await reserveAttempt(`catalog:${auth.userId}`, WRITES_PER_WINDOW)))
      return fail("Too many changes. Please try again in a few minutes.", 429, "RATE_LIMITED");
    return structureCall("SUBJECT_CATALOG_REJECT", async () => {
      const done = await rejectPending(auth.userId, body.name);
      return done ? ok(done) : notFound("Waiting subject");
    });
  }),
  { superAdmin: true },
);
