import { portalFor } from "@/lib/portals";
import { after } from "next/server";
import { fail, ok } from "@/lib/api/envelope";
import { withAuth, type AuthContext } from "@/lib/auth/with-auth";
import { reserveAttempt } from "@/lib/auth/rate-limit";
import { invitationEmail } from "@/lib/email/messages";
import { sendEmailQuietly } from "@/lib/email/transport";
import { RESENDS_PER_INVITATION } from "@/lib/invitations/rules";
import { resendInvitation } from "@/lib/invitations/service";
import { INVITATION_TTL_DAYS } from "@/lib/invitations/token";
import { isPlausibleId, notFound, scopeOrForbidden } from "@/lib/members/http";
import { ROLE_LABELS } from "@/lib/roles";

// POST /api/v1/invitations/[id]/resend                                 (Users pages — a port of Octalve Edu's 0.5.4)
// A fresh link and a fresh seven days for an OPEN invitation (pending or expired) — the earlier link stops working at once. ADMIN only,
// audited, limited per invitation and per address.
const MAIL_PER_ADDRESS = 5;
type Ctx = { params: Promise<{ id: string }> };

export const POST = withAuth(
  async (_req, auth: AuthContext, ctx: Ctx) => {
    const { id } = await ctx.params;
    if (!isPlausibleId(id)) return notFound("open invitation");
    if (!(await reserveAttempt(`invite:resend:${id}`, RESENDS_PER_INVITATION))) {
      return fail("That invitation was resent several times just now. Please wait a few minutes.", 429, "RATE_LIMITED");
    }
    const scope = await scopeOrForbidden(auth.userId);
    if (scope instanceof Response) return scope;
    const result = await resendInvitation(auth.userId, id, scope);
    if (!result) return notFound("open invitation");
    const { invitation, token } = result;

    after(async () => {
      try {
        if (!(await reserveAttempt(`invite:mail:${invitation.email}`, MAIL_PER_ADDRESS))) return;
        await sendEmailQuietly(
          invitationEmail({
            to: invitation.email,
            token,
            branchName: invitation.branchName,
            roleLabel: ROLE_LABELS[invitation.role],
            inviterName: auth.user.name,
            days: INVITATION_TTL_DAYS,
            portal: portalFor({ roles: [invitation.role], isSuperAdmin: false }),
          }),
        );
      } catch (error) {
        console.error("[invitations] mail failed:", error instanceof Error ? error.message : error);
      }
    });
    return ok({ invitation });
  },
  { roles: ["ADMIN"] },
);
