import { z } from "zod";
import { ok, noStore } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { schoolArabicFirst, setSchoolArabicFirst } from "@/lib/names/arabic-first";

// GET   /api/v1/settings/arabic-names   whether Arabic names lead on screen across the school (task 0201). A superadmin.
// PATCH /api/v1/settings/arabic-names { arabicFirst }   switches it. A superadmin. Audited.
const body = z.strictObject({ arabicFirst: z.boolean() });

export const GET = withAuth(async () => noStore(ok({ arabicFirst: await schoolArabicFirst() })), { superAdmin: true });

export const PATCH = withAuth(
  validate({ body }, async (_req, auth: AuthContext, _ctx, { body: input }: Parsed<z.infer<typeof body>, undefined>) => {
    await setSchoolArabicFirst(auth.userId, input.arabicFirst);
    return noStore(ok({ arabicFirst: input.arabicFirst }));
  }),
  { superAdmin: true },
);
