import type { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { withBranch } from "@/lib/auth/with-branch";
import { readSignatureUpload } from "@/lib/signatures/http";
import { removeSchoolSignature, setSchoolSignature } from "@/lib/signatures/service";

type Context = { params: Promise<{ kind: string }> };

// POST /api/v1/settings/report-signatures/{principal|stamp}?branchId=   multipart/form-data, one field `file`: sets or replaces the school's picture (task 0146). DELETE removes it.
// Administrators of the branch and superadmins.
const KINDS = { principal: "PRINCIPAL", stamp: "STAMP" } as const;
const kindOf = async (context: Context) => {
  const { kind } = await context.params;
  return kind === "principal" || kind === "stamp" ? KINDS[kind] : null;
};
const named = (_input: undefined, req: NextRequest) => req.nextUrl.searchParams.get("branchId");

export const POST = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>({ of: named, as: "administer" }, async (req, auth, context, _input, branch) => {
    const kind = await kindOf(context);
    if (!kind) return fail("Not found", 404, "NOT_FOUND");
    const upload = await readSignatureUpload(req, auth.userId);
    if (!upload.ok) return upload.response;
    const saved = await setSchoolSignature(auth.userId, branch.branchId, kind, upload.bytes);
    return saved.ok ? ok({ src: saved.src }, {}, 201) : fail(saved.message, saved.status, saved.code);
  }),
  { roles: [Role.ADMIN] },
);

export const DELETE = withAuth<Context>(
  withBranch<undefined, AuthContext, Context>({ of: named, as: "administer" }, async (_req, auth, context, _input, branch) => {
    const kind = await kindOf(context);
    if (!kind) return fail("Not found", 404, "NOT_FOUND");
    await removeSchoolSignature(auth.userId, branch.branchId, kind);
    return ok({ removed: true });
  }),
  { roles: [Role.ADMIN] },
);
