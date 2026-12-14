import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fail, noStore, ok } from "@/lib/api/envelope";
import { pagedOk, readPage } from "@/lib/api/paged";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { adminScope } from "@/lib/auth/branch-access";
import { GuardianError, findOrCreateGuardian, listGuardians } from "@/lib/guardians/service";
import { LINK_TRANSACTION, linkChildren, withKidPhotos } from "@/lib/guardians/linking";
import { newGuardianBody } from "@/lib/guardians/link-input";
import { withPhotos } from "@/lib/photos/service";

// GET /api/v1/guardians?q=&status=blocked|nocode&page=&limit=   Users > Guardians (task 0113 D10): the guardians in the caller's reach, searched by name, phone (any way of writing it) or e-mail, a page at a
// time. Administrators only: a superadmin sees every guardian; a branch administrator those with a child in a branch they administer, counted by their own branches' children (with how
// many more elsewhere, no names). Never cached.
// POST /api/v1/guardians { name, phone?, email?, children: [{ studentId, relationship?, isMain? }] }   a guardian with their pupils, from Users > Guardians (task 0185), all or nothing.
// A guardian in the caller's reach with that whole phone (or e-mail) and name is used instead of a second one (`reused`). At least one pupil, each of a branch the caller administers.
const query = z.object({
  q: z
    .string()
    .trim()
    .max(100, "Search for at most 100 characters.")
    .optional()
    .transform((value) => value || undefined),
  status: z.enum(["blocked", "nocode"]).optional(),
});

export const GET = withAuth(
  validate({ query }, async (req, auth, _ctx: unknown, { query: filters }) => {
    const page = readPage(req, { maxLimit: 50 });
    if (page instanceof Response) return page;
    const { items, total } = await listGuardians(await adminScope(auth.userId), {
      q: filters.q,
      status: filters.status,
      skip: page.skip,
      take: page.take,
    });
    return noStore(pagedOk("guardians", await withPhotos("guardian", await withKidPhotos(items), (g) => g.id), page, total));
  }),
  { roles: [Role.ADMIN] },
);

type NewGuardian = z.infer<typeof newGuardianBody>;

export const POST = withAuth(
  validate<NewGuardian, undefined, AuthContext, unknown>(
    { body: newGuardianBody },
    async (_req, auth, _ctx, { body }: Parsed<NewGuardian, undefined>) => {
      const scope = await adminScope(auth.userId);
      try {
        const made = await prisma.$transaction(async (tx) => {
          const guardian = await findOrCreateGuardian(tx, scope, body, auth.userId);
          const added = await linkChildren(tx, scope, guardian.id, body.children, auth.userId);
          return { guardianId: guardian.id, reused: !guardian.created, added };
        }, LINK_TRANSACTION);
        return noStore(ok(made, undefined, 201));
      } catch (error) {
        if (error instanceof GuardianError) return noStore(fail(error.message, error.status, error.code));
        throw error;
      }
    },
  ),
  { roles: [Role.ADMIN] },
);
