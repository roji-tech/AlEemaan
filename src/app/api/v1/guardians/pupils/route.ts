import { z } from "zod";
import { Role } from "@prisma/client";
import { noStore, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { adminScope } from "@/lib/auth/branch-access";
import { administeredBranches, pupilChoices } from "@/lib/guardians/linking";
import { withPhotos } from "@/lib/photos/service";

// GET /api/v1/guardians/pupils?q=&guardianId=&branchId=   the pupil search of Users > Guardians (task 0185): at most ten live pupils in the branches the caller administers, by name or admission
// number (at least two characters; `branchId` narrows it to one branch the caller administers), with their class, branch, picture and who their guardians are already; `linked` marks those already a child of `guardianId`. Also answers `branches`, the ones the caller administers (for the branch filter). Without `q` only the branches. Administrators only.
const query = z.object({
  // Empty asks for the branches only; anything else must be at least two characters.
  q: z
    .string()
    .trim()
    .max(100)
    .default("")
    .refine((q) => q === "" || q.length >= 2, "Type at least two characters."),
  guardianId: z.string().trim().min(1).max(64).optional(),
  branchId: z.string().trim().min(1).max(64).optional(),
});

export const GET = withAuth(
  validate({ query }, async (_req, auth, _ctx: unknown, { query: asked }) => {
    const scope = await adminScope(auth.userId);
    const pupils = await pupilChoices(scope, asked.q, asked.guardianId, asked.branchId);
    return noStore(ok({ pupils: await withPhotos("student", pupils, (p) => p.id), branches: await administeredBranches(scope) }));
  }),
  { roles: [Role.ADMIN] },
);
