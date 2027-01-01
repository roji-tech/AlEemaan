// Shared constants and environment for every test process (the Playwright
// runner, each worker, and — via playwright.config.ts — the servers under test).
//
// Import this BEFORE anything from "@/lib/..." in a test: it points
// DATABASE_URL at the TEST database, so application code imported in-process
// (session lifecycle tests) can never touch the development database.

// Developer machines keep settings in .env; CI provides real env vars directly.
try {
  process.loadEnvFile(".env");
} catch {
  // no .env — fine
}

/// The "inbox": EMAIL_TRANSPORT=file appends one JSON line per message here (see tests/support/outbox.ts).
export const EMAIL_FILE = `${process.cwd()}/tests/.tmp/outbox.jsonl`;

export const HTTP_PORT = 3200; // plain-HTTP app: APP_URL=http://localhost:3200 -> unprefixed cookie
export const HTTPS_APP_PORT = 3201; // same build, APP_URL=https://localhost:3543
export const TLS_PORT = 3543; // TLS-terminating reverse proxy in front of 3201

/// A FOURTH server: the same build in "staging" mode with the dev tools on and a token required, the one place
/// the dev email inbox exists (the other three are production-shaped and must show no trace of it).
export const DEVTOOLS_PORT = 3202;
/// A FIFTH server, the only one with the breached-password check ON — pointed at a local stand-in for the public service
/// (tests/support/pwned-stub.mjs), because nothing in the suite may talk to the real one.
export const BREACH_PORT = 3203;
export const PWNED_STUB_PORT = 3204;
/// A SIXTH server (task 0086): the same build with the four sign-in portals ON (admin., staff., student., parent. of `localhost`; Chromium resolves `*.localhost` to this machine, and API tests
/// name the portal with X-Forwarded-Host, which this server is told to trust). The other servers have the portals OFF.
export const PORTALS_PORT = 3205;
export const DEV_TOOLS_TEST_TOKEN = "test-dev-tools-token-0123456789";

export const HTTP_URL = `http://localhost:${HTTP_PORT}`;
export const DEVTOOLS_URL = `http://localhost:${DEVTOOLS_PORT}`;
export const BREACH_URL = `http://localhost:${BREACH_PORT}`;
export const PORTALS_URL = `http://localhost:${PORTALS_PORT}`;
export const PWNED_STUB_URL = `http://127.0.0.1:${PWNED_STUB_PORT}`;
export const HTTPS_URL = `https://localhost:${TLS_PORT}`;

/// The database tests run against: TEST_DATABASE_URL if set, otherwise the
/// developer's DATABASE_URL with `_test` appended to the database name. It is
/// idempotent (a name already ending in `_test` is left alone), which matters
/// because this module is evaluated again inside every worker process, where
/// DATABASE_URL has already been rewritten.
function resolveTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL;
  if (!base) {
    throw new Error("Set DATABASE_URL (or TEST_DATABASE_URL) — see .env.example.");
  }
  const url = new URL(base);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!name.endsWith("_test")) {
    if (explicit) {
      throw new Error(`TEST_DATABASE_URL must name a database ending in "_test" (got "${name}").`);
    }
    url.pathname = `/${name}_test`;
  }
  return url.toString();
}

export const TEST_DATABASE_URL = resolveTestDatabaseUrl();
export const TEST_DATABASE_NAME = decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.replace(/^\//, ""));

// From here on, anything in this process that reads DATABASE_URL gets the test DB.
process.env.DATABASE_URL = TEST_DATABASE_URL;
// The pooled address (task 0077) would win over the line above for anything that reads it, so a hosted one left in a shell or in `.env` could point the tests at a real database. Set to the EMPTY string,
// not deleted: `next start` reads `.env` for any variable that is absent from the environment, and an empty one blocks that.
process.env.DATABASE_URL_POOLED = "";
// The in-process (integration) tests exercise the plain-HTTP cookie shape; the
// https project has its own server with its own APP_URL.
process.env.APP_URL = HTTP_URL;
process.env.EMAIL_TRANSPORT = "file";
process.env.EMAIL_FILE = EMAIL_FILE;
// In-process tests start from the safe default (a production-shaped environment with the dev tools off); a test
// about the dev tools sets what it needs for its own duration.
process.env.APP_ENV = "production";
process.env.DEV_TOOLS = "";
process.env.DEV_TOOLS_TOKEN = "";
// The suites are written for AlEemaan's build, also when a developer's own .env names another school (task 0196). A build made for another school then refuses to start, and says why.
process.env.NEXT_PUBLIC_SCHOOL = "aleemaan";
// No test talks to the public breach service (and its answers must not decide a test): the check is off everywhere
// except the one server (and the in-process tests) that point it at the local stand-in.
process.env.PWNED_PASSWORD_CHECK = "off";

/// A fixed key for two-step verification, so the in-process tests and both servers agree on it
/// (32 bytes, base64). Tests that need "no key" delete it from process.env for their own duration.
export const TEST_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.MFA_ENCRYPTION_KEY = TEST_MFA_KEY;

/// A fixed portal-session secret (SESSION_SECRET: at least 32 characters, see lib/portal/secret.ts), so the in-process tests and every server agree on it.
/// The app has no default and refuses to start without one (src/instrumentation.ts); a test about "no secret" deletes it for its own duration. Set here,
/// unconditionally, so a developer's own .env can never decide what is tested.
export const TEST_PORTAL_SECRET = "test-portal-session-secret-Zq7mLw0pXc9Vt3nBh8Ys2KdJf6";
process.env.SESSION_SECRET = TEST_PORTAL_SECRET;

/// Payments. The servers under test are production-shaped, so the mock gateway needs BOTH switches (lib/finance/paystack.ts `resolvePaystackMode`: FORCE_MOCK_PAYSTACK and
/// ALLOW_MOCK_PAYMENTS_IN_PRODUCTION) and a key to sign webhooks with. Fixed here, unconditionally, and deliberately NOT the public MOCK_PAYSTACK_SECRET: a webhook signed
/// with the public string must be refused by every server under test (tests/api/webhook-security.spec.ts).
export const TEST_PAYSTACK_SECRET = "sk_test_harness_key_aleemaan_0123456789";
process.env.FORCE_MOCK_PAYSTACK = "true";
process.env.ALLOW_MOCK_PAYMENTS_IN_PRODUCTION = "true";
process.env.PAYSTACK_SECRET_KEY = TEST_PAYSTACK_SECRET;
// Sign-in portals are ON by default; the tests that need them say so themselves (the portals server, tests/unit/portals.spec.ts).
process.env.PORTALS_ENABLED = "false";

/// Environment for the Next.js servers under test. Explicit and complete on
/// purpose: nothing from a developer's shell or .env may change what is tested.
/// Where the servers under test mail problem reports (task 0099).
export const TEST_DEVELOPER_EMAIL = "developer@test.example";

export function serverEnv(appUrl: string): Record<string, string> {
  const inherited = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return {
    ...inherited,
    NODE_ENV: "production",
    DATABASE_URL: TEST_DATABASE_URL,
    DATABASE_URL_POOLED: "", // see above: never a hosted address for a server under test
    APP_URL: appUrl,
    CLIENT_IP_HEADER: "x-real-ip",
    TRUSTED_PROXY_HOPS: "1",
    SCHOOL_TIME_ZONE: "UTC", // the daily limits count the UTC day, whatever the developer's .env says
    SETUP_TOKEN: "",
    EMAIL_TRANSPORT: "file",
    EMAIL_FILE,
    DEVELOPER_EMAIL: TEST_DEVELOPER_EMAIL, // where problem reports are mailed (task 0099)
    // Production-shaped, whatever the developer's own .env says: no dev tools on these servers.
    APP_ENV: "production",
    DEV_TOOLS: "",
    DEV_TOOLS_TOKEN: "",
    PWNED_PASSWORD_CHECK: "off",
    // Sign-in portals are OFF on every server but the portals one, whatever a developer's own .env says (the switch is ON by default).
    PORTALS_ENABLED: "false",
    ADMIN_SUBDOMAIN: "",
    STAFF_SUBDOMAIN: "",
    STUDENT_SUBDOMAIN: "",
    PARENT_SUBDOMAIN: "",
    SESSION_SECRET: TEST_PORTAL_SECRET,
    FORCE_MOCK_PAYSTACK: "true",
    ALLOW_MOCK_PAYMENTS_IN_PRODUCTION: "true",
    PAYSTACK_SECRET_KEY: TEST_PAYSTACK_SECRET,
    // Question pictures are kept in the server's own memory (the test harness is the only thing allowed to ask for this on a production-shaped server).
    IMAGE_STORE: "memory",
    ALLOW_MEMORY_IMAGE_STORE_IN_PRODUCTION: "true",
  };
}

/// The breach-check server: production-shaped, the check ON, asking the local stand-in instead of the public service.
export function breachServerEnv(): Record<string, string> {
  return { ...serverEnv(BREACH_URL), PWNED_PASSWORD_CHECK: "on", PWNED_PASSWORD_URL: `${PWNED_STUB_URL}/range/` };
}

/// The TLS-proxy deployment: the proxy sets X-Forwarded-Host, so the operator says to trust it (CSRF otherwise compares
/// Origin with the internal Host and refuses every write — see src/lib/auth/csrf.ts).
export function httpsServerEnv(): Record<string, string> {
  return { ...serverEnv(HTTPS_URL), TRUST_FORWARDED_HOST: "true" };
}

/// The dev-tools server: staging mode, the token required, and NO EMAIL_TRANSPORT / RESEND_API_KEY — so mail
/// goes where the app sends it by default in that mode: the in-memory dev inbox.
export function devToolsServerEnv(): Record<string, string> {
  return {
    ...serverEnv(DEVTOOLS_URL),
    EMAIL_TRANSPORT: "",
    RESEND_API_KEY: "",
    APP_ENV: "staging",
    DEV_TOOLS: "true",
    DEV_TOOLS_TOKEN: DEV_TOOLS_TEST_TOKEN,
    // The one server with NO image store: the pictures routes must answer 503 there.
    IMAGE_STORE: "",
  };
}

/// The portals server: the four portals on, and X-Forwarded-Host trusted so an API test can say which portal it is calling.
export function portalsServerEnv(): Record<string, string> {
  return {
    ...serverEnv(PORTALS_URL),
    PORTALS_ENABLED: "true",
    ADMIN_SUBDOMAIN: "admin",
    STAFF_SUBDOMAIN: "staff",
    STUDENT_SUBDOMAIN: "student",
    PARENT_SUBDOMAIN: "parent",
    TRUST_FORWARDED_HOST: "true",
  };
}
