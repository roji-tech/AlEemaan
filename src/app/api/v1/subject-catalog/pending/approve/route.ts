import { fail, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { notFound, structureCall } from "@/lib/academics/structure-http";
import { approvePending } from "@/lib/academics/subject-catalog-pending";
import { approvePendingInput } from "@/lib/academics/subject-catalog-rules";

// POST /api/v1/subject-catalog/pending/approve { name, code }   (task 0157) The catalogue gets the subject with this code and the branch subjects of that name are linked and take the code.
// 404 when nothing waits under the name; 409 when the catalogue already has the name or the code. SUPERADMIN only.
const WRITES_PER_WINDOW = 60; // per superadmin per 5 minutes, shared with the catalogue's other changes

export const POST = withAuth(
  validate({ body: approvePendingInput }, async (_req, auth, _ctx, { body }) => {
    if (!(await reserveAttempt(`catalog:${auth.userId}`, WRITES_PER_WINDOW)))
      return fail("Too many changes. Please try again in a few minutes.", 429, "RATE_LIMITED");
    return structureCall("SUBJECT_CATALOG_APPROVE", async () => {
      const done = await approvePending(auth.userId, body.name, body.code);
      return done ? ok(done) : notFound("Waiting subject");
    });
  }),
  { superAdmin: true },
);
