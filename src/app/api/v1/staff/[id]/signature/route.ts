import { Role } from "@prisma/client";
import { fail, ok } from "@/lib/api/envelope";
import { withAuth } from "@/lib/auth/with-auth";
import { readSignatureUpload } from "@/lib/signatures/http";
import { removeTeacherSignature, setTeacherSignature, teacherSignature } from "@/lib/signatures/service";

type Context = { params: Promise<{ id: string }> };
const ROLES = [Role.ADMIN, Role.TEACHING_STAFF, Role.NON_TEACHING_STAFF];

// A member of staff's signature for report cards (task 0146). GET: the member of staff or an administrator of the record's branch. POST (multipart, one field `file`): ONLY the member of
// staff - nobody puts up a signature for another. DELETE: either. Anyone else: not found. The rule is the service's (lib/signatures/service.ts).
export const GET = withAuth<Context>(
  async (_req, auth, context) => {
    const result = await teacherSignature(auth.userId, (await context.params).id);
    return result.ok ? ok({ src: result.src, mayUpload: result.mayUpload }) : fail(result.message, result.status, result.code);
  },
  { roles: ROLES },
);

export const POST = withAuth<Context>(
  async (req, auth, context) => {
    const upload = await readSignatureUpload(req, auth.userId);
    if (!upload.ok) return upload.response;
    const saved = await setTeacherSignature(auth.userId, (await context.params).id, upload.bytes);
    return saved.ok ? ok({ src: saved.src }, {}, 201) : fail(saved.message, saved.status, saved.code);
  },
  { roles: ROLES },
);

export const DELETE = withAuth<Context>(
  async (_req, auth, context) => {
    const result = await removeTeacherSignature(auth.userId, (await context.params).id);
    return result.ok ? ok({ removed: true }) : fail(result.message, result.status, result.code);
  },
  { roles: ROLES },
);
