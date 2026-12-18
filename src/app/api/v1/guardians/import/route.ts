import { z } from "zod";
import { Role } from "@prisma/client";
import { fail } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { structureCall } from "@/lib/academics/structure-http";
import { bulkBodyShape, bulkResponse } from "@/lib/bulk/http";
import { runBulk } from "@/lib/bulk/server";
import { guardianKind } from "@/lib/bulk/guardians-server";

// POST /api/v1/guardians/import { branchId, dryRun, rows: [{ line, values: { name, phone?, email?, admissionNo?, relationship?, main? } }] }   (task 0190, 0195)
// Administrators of that branch (a branch named in the body that is not theirs: 403). One row is one guardian and one pupil of THAT branch, found by admission number. `dryRun: true` checks
// every row and writes nothing (200, a verdict per row). `dryRun: false` checks everything again inside one transaction and saves ALL the rows or NONE: 201, or 422 `BULK_PROBLEMS` with every
// row's verdict. A guardian already known by that phone (or e-mail) and name is reused, not made twice. Audited like the single forms. A row WITHOUT an admission number (task 0195) makes the
// guardian only, registered to THAT branch until a pupil is connected; a relationship or main contact on such a row is a problem on that row.
const body = z.strictObject({ branchId: z.string().min(1), ...bulkBodyShape() });
const PER_WINDOW = 150; // per administrator per 5 minutes: a dry run, and each batch of 20 rows of a save (task 0095), is a request: 150 is 3,000 rows

export const POST = withAuth(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, unknown>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, _ctx, { body }) => {
        if (!(await reserveAttempt(`bulk:guardians:${auth.userId}`, PER_WINDOW)))
          return fail("Too many bulk requests. Please try again in a few minutes.", 429, "RATE_LIMITED");
        return structureCall("GUARDIANS_BULK", async () =>
          bulkResponse(await runBulk(guardianKind, { branchId: body.branchId }, { dryRun: body.dryRun, rows: body.rows }, auth.userId)),
        );
      },
    ),
  ),
  { roles: [Role.ADMIN] },
);
