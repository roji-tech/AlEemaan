import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { structureCall } from "@/lib/academics/structure-http";
import { defaultStampOf } from "@/lib/signatures/default-stamp";
import { SIZE_STEPS, STAMP_POSITIONS } from "@/lib/signatures/rules";
import { saveSignatureSettings, schoolSignatures, signatureSettingsOf } from "@/lib/signatures/service";
import { SCHOOL } from "@/schools";

// Signatures and the stamp on report cards (task 0146), one school at a time. Administrators of the branch and superadmins.
//
// GET /api/v1/settings/report-signatures?branchId=   the switch, the stamp's own switch, the three sizes, where the stamp lies, and the school's two pictures (as data: addresses, null where none), and the default stamp a card prints while the school has uploaded none.
// PUT /api/v1/settings/report-signatures { branchId, enabled?, stampEnabled?, stampOnPreview?, principal?, stamp?, teacher?, stampPosition? }   changes the named ones (sizes 1 to 9; the position LEFT, MIDDLE or RIGHT).
const query = z.object({ branchId: z.string().min(1, "branchId is required") });
const size = z.number().int().min(1).max(SIZE_STEPS).optional();
const body = z
  .strictObject({
    branchId: z.string().min(1, "branchId is required"),
    enabled: z.boolean().optional(),
    stampEnabled: z.boolean().optional(),
    stampOnPreview: z.boolean().optional(),
    principal: size,
    stamp: size,
    teacher: size,
    stampPosition: z.enum(STAMP_POSITIONS).optional(),
  })
  .refine((b) => Object.keys(b).length > 1, { message: "Name a setting to change." });

export const GET = withAuth(
  validate(
    { query },
    withBranch<Parsed<undefined, z.infer<typeof query>>, AuthContext, unknown>(
      { of: ({ query }) => query.branchId, as: "administer" },
      async (_req, _auth, _ctx, { query }) =>
        structureCall("SETTINGS_SIGNATURES_GET", async () =>
          ok({
            settings: await signatureSettingsOf(query.branchId),
            images: await schoolSignatures(query.branchId),
            defaultStamp: defaultStampOf(SCHOOL.id),
          }),
        ),
    ),
  ),
  { roles: [Role.ADMIN] },
);

export const PUT = withAuth(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, unknown>(
      { of: ({ body }) => body.branchId, as: "administer", where: "body" },
      async (_req, auth, _ctx, { body }) =>
        structureCall("SETTINGS_SIGNATURES_PUT", async () => {
          const { branchId, ...patch } = body;
          return ok({ settings: await saveSignatureSettings(branchId, patch, auth.userId) });
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
