import type { NextRequest } from "next/server";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { fail, noStore } from "@/lib/api/envelope";
import { validateCSRF } from "@/lib/auth/csrf";
import { lookupSessionFromRequest, type ResolvedSession } from "@/lib/auth/session";
import { LOGIN_CLOSED_CODE, LOGIN_CLOSED_MESSAGE } from "@/lib/auth/login-switch-rules";
import { isSuperAdmin } from "@/lib/auth/branch-access";
import { TWO_STEP_REQUIRED_CODE, TWO_STEP_REQUIRED_MESSAGE, twoStepOwed } from "@/lib/auth/admin-two-step";
import { sanitizePathParams } from "@/lib/api/ids";
import { holdsNul, NUL_MESSAGE } from "@/lib/api/no-nul";
import { readBoundedText } from "@/lib/api/read-body";
import { MAX_BODY_BYTES } from "@/lib/api/validate";

// The shared route guard: same name, file and call shape as Octalve Edu's
// (domain-implementation-plan.md §0.5.1.6). It REPLACES `requireAdmin()`.
// Authorization stays in route handlers, never in Next.js middleware —
// CVE-2025-29927 was a critical middleware-bypass, and this design already
// put every check in handlers; it's now a stated rule.

export type AuthContext = ResolvedSession;

export type WithAuthOptions = {
  /// The user must hold a membership with ANY of these roles — in ANY branch ("a role somewhere"). It is a coarse gate: a handler that acts
  /// on a branch must also check the role held THERE (`resolveBranchRole`, `canAdminister`; ADR 0012). `ADMIN` means "administers at least
  /// one branch"; a superadmin satisfies it without holding an ADMIN membership. This is the one place the two repos deliberately differ:
  /// in Octalve Edu the same rule would be a cross-tenant privilege escalation, so there `roles` is unavailable until tenant resolution exists.
  roles?: readonly Role[];
  /// The user must be a superadmin (`User.isSuperAdmin`, holding at least one active membership): school-wide authority — branches, school
  /// settings, other administrators. Combine with nothing else: it is the strictest gate this wrapper offers.
  superAdmin?: true;
  /// Typed `never` (and refused at module load) in BOTH repos until §1.7's
  /// permission design is built in both together — nothing consumes it yet, and
  /// untested speculative gating helps neither.
  permissions?: never;
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/// What a person who still has to set up two-step verification may use (lib/auth/admin-two-step.ts): their own sign-in and account, which is where it is set up.
const OPEN_WHILE_OWING = ["/api/v1/auth/", "/api/v1/account/"];

/// True when the request's body is JSON that holds a NUL character (lib/api/no-nul.ts). Read from a COPY of the request, so the handler can still read its own body. A body that
/// is empty, is not JSON, or is longer than the cap for a JSON body is not judged here: the route (or validate()) says what is wrong with it.
async function bodyHoldsNul(req: NextRequest): Promise<boolean> {
  const text = await readBoundedText(req.clone(), MAX_BODY_BYTES);
  if (!text) return false;
  try {
    return holdsNul(JSON.parse(text));
  } catch {
    return false;
  }
}

export function withAuth<C = unknown>(
  handler: (req: NextRequest, auth: AuthContext, routeContext: C) => Promise<Response> | Response,
  options: WithAuthOptions = {},
) {
  // Misconfiguration fails at module load (=> `next build` fails), never as a
  // route that quietly lets everyone through.
  if ("permissions" in options) {
    throw new Error("withAuth: `permissions` is not available until the lightweight-permissions design (§1.7) is built.");
  }
  if (options.superAdmin !== undefined && options.superAdmin !== true) {
    throw new Error("withAuth: `superAdmin` can only be `true`.");
  }
  if (options.roles !== undefined && options.roles.length === 0) {
    throw new Error("withAuth: `roles` must list at least one role (an empty list would refuse everyone).");
  }
  const roles = options.roles;

  return async (req: NextRequest, routeContext: C): Promise<Response> => {
    // CSRF is enforced HERE for every state-changing method, not left as a
    // per-route opt-in call — one forgotten validateCSRF() in one route is a
    // real gap. The refusals are uncacheable too: every response this wrapper
    // emits is, not only the handler's success path.
    if (!SAFE_METHODS.has(req.method) && !validateCSRF(req)) {
      return noStore(fail("Cross-origin request blocked", 403, "CSRF"));
    }

    const session = await lookupSessionFromRequest(req);
    // A student or parent whose branch has switched their sign-in off (task 0091): signed out, with the reason. 401 like any ended session, so every client already treats it as one.
    if (session === "closed") return noStore(fail(LOGIN_CLOSED_MESSAGE, 401, LOGIN_CLOSED_CODE));
    if (!session) {
      return noStore(fail("Authentication required", 401, "UNAUTHENTICATED"));
    }
    // Task 0197: before any question of role, so that one refusal covers every route an administrator has.
    if (!OPEN_WHILE_OWING.some((prefix) => req.nextUrl.pathname.startsWith(prefix)) && (await twoStepOwed(session.userId))) {
      return noStore(fail(TWO_STEP_REQUIRED_MESSAGE, 403, TWO_STEP_REQUIRED_CODE));
    }

    if (roles) {
      const permitted = await prisma.membership.findFirst({
        where: { userId: session.userId, role: { in: [...roles] }, deactivatedAt: null }, // a deactivated membership grants nothing
        select: { id: true },
      });
      // 403, not 401: the person IS signed in; signing in again won't help.
      if (!permitted && !(roles.includes("ADMIN") && (await isSuperAdmin(session.userId)))) {
        return noStore(fail("You don't have permission to do that", 403, "FORBIDDEN"));
      }
    }
    if (options.superAdmin && !(await isSuperAdmin(session.userId))) {
      return noStore(fail("You don't have permission to do that", 403, "FORBIDDEN"));
    }

    // An id in the URL path that can only be a mistake or an attack (a NUL byte, a control character, 5 KB of text) would reach a query and Postgres would reject it, which is
    // a 500. It is replaced, once, here, for every route with a dynamic segment, by a value no id equals: the route then answers as it does for an id that does not exist
    // (its own 404), so a malformed id and an unknown one stay indistinguishable. Done after the authorization above, so who may do what is unchanged.
    const params = await (routeContext as { params?: Promise<unknown> } | undefined)?.params;
    const clean = sanitizePathParams(params);
    const safeContext = clean === params ? routeContext : ({ ...(routeContext as object), params: Promise.resolve(clean) } as C);

    // A NUL character in the query string, or in a JSON body (of any route, including one that reads its own body), is refused here for every route, whatever the route does with
    // the value: PostgreSQL cannot store it and the request would end as a 500. After the checks above (someone who may not be here is told so first), before the handler.
    if (holdsNul([...req.nextUrl.searchParams])) {
      return noStore(fail("Some of the query parameters are not valid.", 400, "VALIDATION", [{ path: "query", message: NUL_MESSAGE }]));
    }
    if (!SAFE_METHODS.has(req.method) && (await bodyHoldsNul(req))) {
      return noStore(fail("Some of the fields are not valid.", 400, "VALIDATION", [{ path: "body", message: NUL_MESSAGE }]));
    }

    const response = await handler(req, session, safeContext);
    // Responses to an authenticated request are user-specific: never cache.
    try {
      if (!response.headers.has("Cache-Control")) {
        response.headers.set("Cache-Control", "private, no-store");
      }
    } catch {
      // Immutable headers (e.g. Response.redirect) — handlers should return a NextResponse.
    }
    return response;
  };
}
