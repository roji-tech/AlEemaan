import type { NextRequest } from "next/server";
import { fail } from "@/lib/api/envelope";
import { readBoundedForm } from "@/lib/api/read-body";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { SIGNATURE_MAX_INPUT_BYTES } from "@/lib/signatures/image";

// Reading an uploaded signature or stamp (task 0146): one picture in the field "file", bounded and rate limited.

const UPLOADS_PER_WINDOW = 40;
const FORM_OVERHEAD = 64 * 1024;

export async function readSignatureUpload(
  req: NextRequest,
  userId: string,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; response: Response }> {
  const no = (response: Response) => ({ ok: false as const, response });
  if (!(await reserveAttempt(`signature:${userId}`, UPLOADS_PER_WINDOW)))
    return no(fail("Too many uploads. Wait a few minutes and try again.", 429, "RATE_LIMITED"));
  const read = await readBoundedForm(req, SIGNATURE_MAX_INPUT_BYTES + FORM_OVERHEAD);
  if (!read.ok) {
    if (read.reason === "TOO_BIG") return no(fail("That file is too large. Use a picture under 4 MB.", 413, "PAYLOAD_TOO_LARGE"));
    if (read.reason === "NOT_MULTIPART") return no(fail("Send the picture as a multipart form.", 415, "UNSUPPORTED_MEDIA_TYPE"));
    return no(fail("The form could not be read.", 400, "VALIDATION"));
  }
  const fields = [...read.form.keys()];
  const file = read.form.get("file");
  if (fields.length !== 1 || fields[0] !== "file" || file === null || typeof file === "string")
    return no(fail('Send exactly one picture in the field "file".', 400, "VALIDATION"));
  return { ok: true, bytes: new Uint8Array(await file.arrayBuffer()) };
}
