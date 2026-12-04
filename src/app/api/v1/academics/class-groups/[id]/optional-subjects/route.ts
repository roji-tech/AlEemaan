import { z } from "zod";
import { Role } from "@prisma/client";
import { ok } from "@/lib/api/envelope";
import { validate, type Parsed } from "@/lib/api/validate";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { classSubjects, optionalInput, setSubjectOptional } from "@/lib/academics/optional-subjects";
import { classGroupBranchId } from "@/lib/academics/structure";
import { notFound, structureCall } from "@/lib/academics/structure-http";

type Context = { params: Promise<{ id: string }> };
const gone = () => notFound("Class");
const body = optionalInput.extend({ subjectId: z.string().min(1) });
const ofClass = { of: async (_input: unknown, _req: unknown, ctx: Context) => classGroupBranchId((await ctx.params).id) };

// GET /api/v1/academics/class-groups/[id]/optional-subjects   the class's subjects, which are optional and how many pupils chose each this session (task 0148).
// PUT /api/v1/academics/class-groups/[id]/optional-subjects { subjectId, optional, startWith? }   marks one required or optional for every arm of the class. Becoming optional only adds
// choices: every pupil ("everyone", the default) or the pupils with marks ("marked"). Administrators of the class's branch; another branch's class is the same 404 as an unknown one.
export const GET = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>({ ...ofClass, as: "administer", refuse: gone }, async (_req, _auth, ctx, _input, branch) =>
    structureCall("CLASS_OPTIONAL_SUBJECTS", async () => {
      const found = await classSubjects(branch.branchId, (await ctx.params).id);
      return found ? ok(found) : gone();
    }),
  ),
  { roles: [Role.ADMIN] },
);

export const PUT = withAuth<Context>(
  validate(
    { body },
    withBranch<Parsed<z.infer<typeof body>, undefined>, AuthContext, Context>(
      { ...ofClass, as: "administer", refuse: gone },
      async (_req, auth, ctx, { body: input }, branch) =>
        structureCall("CLASS_OPTIONAL_SUBJECT_SET", async () => {
          const { subjectId, ...rest } = input;
          const done = await setSubjectOptional(auth.userId, branch.branchId, (await ctx.params).id, subjectId, rest);
          return done ? ok(done) : notFound("Subject of this class");
        }),
    ),
  ),
  { roles: [Role.ADMIN] },
);
