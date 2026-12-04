import { after, type NextRequest } from "next/server";
import { fail, ok } from "@/lib/api/envelope";
import { readBoundedForm } from "@/lib/api/read-body";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import type { AuthContext } from "@/lib/auth/with-auth";
import { noticePupilChange } from "@/lib/notifications/staff-notices";
import { PHOTO_MAX_INPUT_BYTES } from "@/lib/photos/image";
import { removePhoto, setPhoto, type PhotoKind } from "@/lib/photos/service";

// The upload and removal handlers the three photo routes share (task 0144). Each route declares its own `roles`; the service decides about the particular person.

type Context = { params: Promise<{ id: string }> };

/// Generous: an office photographs a whole class one after another.
const UPLOADS_PER_WINDOW = 120;
const FORM_OVERHEAD = 64 * 1024;

export const uploadHandler = (kind: PhotoKind) => async (req: NextRequest, auth: AuthContext, context: Context) => {
  const { id } = await context.params;
  if (!(await reserveAttempt(`photo:${auth.userId}`, UPLOADS_PER_WINDOW)))
    return fail("Too many uploads. Wait a few minutes and try again.", 429, "RATE_LIMITED");
  const read = await readBoundedForm(req, PHOTO_MAX_INPUT_BYTES + FORM_OVERHEAD);
  if (!read.ok) {
    if (read.reason === "TOO_BIG") return fail("That file is too large. Use a picture under 4 MB.", 413, "PAYLOAD_TOO_LARGE");
    if (read.reason === "NOT_MULTIPART") return fail("Send the photo as a multipart form.", 415, "UNSUPPORTED_MEDIA_TYPE");
    return fail("The form could not be read.", 400, "VALIDATION");
  }
  const fields = [...read.form.keys()];
  const file = read.form.get("file");
  if (fields.length !== 1 || fields[0] !== "file" || file === null || typeof file === "string")
    return fail('Send exactly one picture in the field "file".', 400, "VALIDATION");
  const result = await setPhoto({ userId: auth.userId, kind, id, bytes: new Uint8Array(await file.arrayBuffer()) });
  if (!result.ok) return fail(result.message, result.status, result.code);
  // A class teacher's change of a pupil's photograph is told to the administrators like any other change (task 0153).
  if (kind === "student") after(await noticePupilChange({ actorUserId: auth.userId, studentId: id, kind: "PUPIL_PHOTO" }));
  return ok({ photoUrl: result.photoUrl }, {}, 201);
};

export const removeHandler = (kind: PhotoKind) => async (_req: NextRequest, auth: AuthContext, context: Context) => {
  const { id } = await context.params;
  const result = await removePhoto({ userId: auth.userId, kind, id });
  if (!result.ok) return fail(result.message, result.status, result.code);
  if (kind === "student" && result.removed)
    after(await noticePupilChange({ actorUserId: auth.userId, studentId: id, kind: "PUPIL_PHOTO" }));
  return ok({ removed: true });
};

/// The picture's bytes: private to this browser for five minutes, never sniffed, never run as a page.
export const photoResponse = (bytes: Uint8Array) =>
  new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
