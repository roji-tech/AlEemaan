import type { NextRequest } from "next/server";
import { fail, noStore } from "@/lib/api/envelope";
import { photoResponse } from "@/lib/photos/http";
import { readPupilPhotoForFamily } from "@/lib/photos/service";
import { portalGate } from "@/lib/portal/guard";

/**
 * GET /api/v1/portal/students/[studentId]/photo
 * The pupil's photograph (task 0144), for a family sign-in that may see this pupil.
 */
export async function GET(req: NextRequest, context?: { params?: Promise<{ studentId: string }> }) {
  const params = await context?.params;
  const gate = await portalGate(req, params?.studentId, "overview");
  if (!gate.ok) return gate.response;
  const result = await readPupilPhotoForFamily(params!.studentId);
  return result.ok ? photoResponse(result.bytes) : noStore(fail(result.message, result.status, result.code));
}
