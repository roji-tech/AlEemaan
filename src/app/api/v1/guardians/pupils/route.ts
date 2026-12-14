import { z } from "zod";
import { Role } from "@prisma/client";
import { noStore, ok } from "@/lib/api/envelope";
import { validate } from "@/lib/api/validate";
import { withAuth } from "@/lib/auth/with-auth";
import { adminScope } from "@/lib/auth/branch-access";
import { pupilChoices } from "@/lib/guardians/linking";
import { withPhotos } from "@/lib/photos/service";

// GET /api/v1/guardians/pupils?q=&guardianId=   the pupil search of Users > Guardians (task 0185): at most ten live pupils in the branches the caller administers, by name or admission
// number (at least two characters), with their class, branch, picture and who their guardians are already; `linked` marks those already a child of `guardianId`. Administrators only.
const query = z.object({
  q: z.string().trim().min(2).max(100),
  guardianId: z.string().trim().min(1).max(64).optional(),
});

export const GET = withAuth(
  validate({ query }, async (_req, auth, _ctx: unknown, { query: asked }) => {
    const pupils = await pupilChoices(await adminScope(auth.userId), asked.q, asked.guardianId);
    return noStore(ok({ pupils: await withPhotos("student", pupils, (p) => p.id) }));
  }),
  { roles: [Role.ADMIN] },
);
