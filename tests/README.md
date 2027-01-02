# Tests

One runner — [Playwright Test](https://playwright.dev/docs/intro) — for everything: pure logic,
modules against a real Postgres, real HTTP against a production build, real Chromium (desktop and
phone viewports), and real Chromium over real TLS. The suites exist to prove the auth design in
`docs/development-history/domain-implementation-plan.md` §0.5.1.5–0.5.1.6 *repeatably*; the write-up of what
they found is `docs/development-history/phases/phase-0.5.1.6-octalve-sync.md` (and, for the
reference implementation, Octalve Edu's `phase-0.5.1-auth.md`).

## Running

Prerequisites: Node 22, pnpm, a reachable Postgres (`docker compose up -d db`, port 5434 here), Chromium
(`pnpm exec playwright install chromium`, once), and `openssl` on the PATH (for the throwaway TLS
certificate).

| Command | What it does |
| :--- | :--- |
| `pnpm test` | `pnpm build`, then every project. **Use this before opening a PR** — the servers under test are a *production* build, so a stale `.next` would silently test old code. |
| `pnpm test:fast` | Every project, reusing the existing build (fine when only `tests/` changed). |
| `pnpm test:unit` / `test:api` / `test:e2e` / `test:https` | One layer. |
| `pnpm typecheck` | `tsc --noEmit` — also enforces the compile-time `@ts-expect-error` checks (`tests/unit/with-auth.types.ts`). |
| `pnpm exec playwright test <file> --headed` | Watch a spec run. `PWDEBUG=1` for the inspector. |
| `pnpm exec playwright show-report` / `show-trace <trace.zip>` | After a failure: HTML report, or the trace (DOM snapshots, network, console). |

The suites are written for AlEemaan's build, and `tests/support/env.ts` tells the test servers so. With another school in your `.env`, build with `NEXT_PUBLIC_SCHOOL=aleemaan` first
(`NEXT_PUBLIC_SCHOOL=aleemaan pnpm test`); the servers refuse a build made for another school.

The four ports in `tests/support/env.ts` (`HTTP_PORT`, `HTTPS_APP_PORT`, `TLS_PORT`, `DEVTOOLS_PORT`) must be free (the config never reuses a running server, so a stale one
can't be tested by accident).

## The database

Tests run against **`<your database>_test`** (e.g. `aleemaan_test`), never your dev database.
`tests/setup/database.setup.ts` creates it if missing, applies every migration with
`prisma migrate deploy` (exactly as production would — never `db push`), and empties it. Override
with `TEST_DATABASE_URL` (its database name **must** end in `_test`). Every destructive helper
re-checks `current_database()` and refuses to run against anything else.

## Layout — what each project proves

| Project | Folder | Runs against | Proves |
| :--- | :--- | :--- | :--- |
| `setup` | `setup/` | Postgres | The test database exists, is migrated, and is empty. Everything else depends on it. |
| `unit` | `unit/` | nothing | **The CSP's shape** (`csp.spec.ts`: 128-bit never-repeating nonce, exact directives, no `unsafe-inline`/`unsafe-eval` in production, https-only `upgrade-insecure-requests`); the rate limiter (reserve-then-refund, sliding window, LRU bound, atomicity under concurrency, which IP header is trusted), password hashing (constant-time path, bcrypt's 72-byte limit), and that `withAuth` refuses `roles`/`permissions` until §0.5.2. **Two-step verification's crypto** (`totp.spec.ts`, `mfa-crypto.spec.ts`): TOTP/HOTP against the RFC 4226/6238 *published* vectors, base32, the ±1 drift window and replay rule, the AES-GCM secret box (tamper, wrong owner, wrong key, fail-closed without a key) and recovery codes (format, distribution, keyed hash). **The dev-tools gate** (`dev-tools.spec.ts`): every environment combination (1,344 of them) obeys the invariants — production never gets the tools, a typo in `APP_ENV` is production, staging needs a token — and the inbox ring buffer (cap, order, `globalThis`, truncation). |
| `integration` | `integration/` | modules + Postgres | `proxy.spec.ts` calls `src/proxy.ts` in-process (fresh nonce per call; the same policy forwarded on the *request* headers, where Next reads it; `CSP_REPORT_ONLY` flips only the header name); Session lifecycle: only a hash is stored, two-level expiry, the two modes ("Keep me signed in" → 30 d idle / 90 d absolute; not remembered → a 12-hour cap held by the server), sliding clamped to the cap, per-user cap, purge, revoke, cookie attributes (persistent vs browser-session); `withAuth`'s CSRF-before-session ordering and cache headers. **Two-step verification** (`mfa*.spec.ts`): the sign-in challenge lifecycle (hash at rest, five attempts spent atomically, single use, bounded growth), enrolment/confirm/verify/recovery/disable against Postgres **under concurrency** (ten simultaneous uses of one code or one recovery code: exactly one wins), a password reset leaving MFA on, the 503 paths called in-process with no key, and `scripts/mfa-reset.mjs` run as a child process. **The dev email inbox** (`dev-inbox.spec.ts`): transport selection (explicit wins; `inbox` fails loudly where the tools are off; the log line never carries the body) and the routes called in-process per environment (404 in production even with the token, open in development, token + per-IP limit + CSRF in staging). |
| `api` | `api/` | `next start` over HTTP | Login/logout/me/setup/**branches** end to end (`branches.spec.ts` is this repo's consumer of `withAuth`'s `roles`: 401 vs 403, every non-admin role, admin anchored to another branch, demotion effective on the next request, audit trail): guard order, CSRF variants, enumeration-safe errors, timing parity, all three rate-limit layers, spoofed `X-Forwarded-For` ignored, hash-at-rest checked in the database, rotation, fixation, `Set-Cookie` attributes, security headers, `no-store` everywhere; **the nonce CSP** (`csp.spec.ts`: policy on pages/404/redirects, every `<script>` — inline ones too — carries this response's nonce, a new nonce per request, no inline styles, the API's static policy, `upgrade-insecure-requests` per deployment scheme); `remember` is a strict boolean whose default (not remembered) yields a session cookie **and** a 12-hour row. **Two-step sign-in and management** (`mfa-login.spec.ts`, `mfa-account.spec.ts`): step 1 hands out a challenge and *no* cookie or session, step 2 is the only thing that creates one (remember carried by the challenge, replay refused incl. under concurrency, all three limits, typos refunded), enrol/confirm/disable/recovery routes with their re-authentication, sessions revoked, emails and audit rows. **The dev inbox over HTTP** (`dev-inbox.spec.ts`): the three production-shaped servers 404 it and show no launcher; the staging-mode server needs the token, delivers forgot-password mail into the inbox and the link really resets the password. |
| `e2e-desktop`, `e2e-mobile` | `e2e/` | Chromium, 1280×720 and a Pixel 7 | Real user flows: sign-in ok/fail, focus management, validation, the paused state (fake clock), keyboard-only use, show/hide password, "Keep me signed in" (unchecked by default, persistent vs session cookie, survives a failed attempt), double-submit, reload persistence, sign-out + Back, cross-tab sign-out, revoked/expired sessions, credentials never in the URL, the whole setup → sign-in → dashboard journey; **the light/dark theme** (`theme.spec.ts`: server-rendered from a cookie, no flash, toggle by mouse and keyboard, survives reload and navigation, hostile cookie values ignored); **the brand** (`brand.spec.ts` — the one spec that differs between the two repos); **the app shell** (`shell.spec.ts`: sidebar and top bar on a desktop; tab bar and the modal "More" sheet on a phone — current-page marking, skip link, the account menu's open/Escape/outside-click/focus behaviour, sign-out from either, a non-administrator's reduced navigation and the refused `/branches`, revoked sessions on every page); **the Branches page** (`branches-page.spec.ts`: real member counts, creating a branch end to end — announced, listed, focus returned, audited — and every failure path: blank, duplicate, too long, double-click, server error, offline, refused, session ended); **CSP in a real browser** (`csp.spec.ts`: attacker markup spliced into the real response — inline `<script>`, `onerror=`, foreign `<script src>`, `javascript:` link, `<base>` — is inert and reported); axe-core WCAG 2.2 A/AA on every screen **and state, in both themes**; no horizontal scroll; ≥ 44 px tap targets on phones. **Two-step verification** (`two-step.spec.ts`): turn it on through the UI, the **QR code decoded with `jsqr` to prove it encodes the key shown**, sign in through both steps, recovery codes, back/expiry/lock-out states, download and clipboard, turning it off; axe in both themes on every new state. **The dev inbox widget** (`dev-inbox.spec.ts`): unlock, unread badge, read the mail and click the link, Escape/focus, hostile markup rendered inert; axe in both themes on every state. |
| `https` | `https/` | Chromium over TLS | The production cookie shape: `__Host-` accepted on login (Chromium only accepts it if Secure + `Path=/` + no Domain) — as a persistent cookie when remembered and a browser-session cookie when not — and **actually removed on logout** — the auth review's P0 #4. |

The `https` project runs the *same build* a second time with `APP_URL=https://localhost:<TLS_PORT>`
behind `tests/support/tls-proxy.mjs`, a small TLS-terminating reverse proxy with a throwaway
self-signed certificate. Like a correctly configured Caddy/nginx it overwrites `X-Real-IP` with the
real peer address; the only test hook (`x-test-client-ip` → `X-Real-IP`) lives in the proxy, never
in the app.

## Conventions

- **Independent tests.** Each test creates its own users (`createUser`) and gets its own client IP
  (`clientIp` fixture / `uniqueIp()`), sent as `X-Real-IP` — the header the servers trust, exactly as
  in production — so tests can't exhaust each other's rate-limit buckets. One worker, no file-level
  parallelism, because the suites share a database and `setup-handoff.spec.ts` deliberately starts
  from an empty one.
- **No retries.** A flaky test is a bug to fix (`retries: 0`), not something to retry away.
- **The breached-password check is OFF on every server except one.** `support/env.ts` sets `PWNED_PASSWORD_CHECK=off` for the in-process tests and all test servers; the **fifth server** (`BREACH_PORT`, `breachServerEnv()`) has it ON and asks a local stand-in
  (`support/pwned-stub.mjs`, `PWNED_STUB_PORT`) that also records the range requests, so a test can prove only the five-character prefix was ever sent. Nothing in the suite may call the public service. In-process breach tests replace `globalThis.fetch` and use `withEnv({ PWNED_PASSWORD_CHECK: "on" }, …)`.
- **CSRF and the proxy.** The HTTPS server runs with `TRUST_FORWARDED_HOST=true` (`httpsServerEnv()`), and `support/tls-proxy.mjs` **rewrites `Host`** to the upstream's address and sets `X-Forwarded-Host` to the browser's — the deployment that setting exists for. Do not make the proxy pass `Host` through again: the HTTPS tests would no longer need the setting and could not notice it breaking.
- **Mutation runner.** `python3 scripts/mutations/run-mutations.py scripts/mutations/0.5.G-mutations.py <results.jsonl> [--baseline] [ids…]` (needs `TEST_DATABASE_URL` naming a `_test` database and a clean tracked tree); results of the 0.5.G pass are in `phases/phase-0.5.G-api-infrastructure.md`.
- **API tests use plain `fetch`**, not Playwright's request context: that keeps a cookie jar which
  would silently attach a session to a request meant to be anonymous.
- **Prove the test can fail.** Every security-relevant assertion here was *mutation-checked*: inject
  the bug the test claims to catch (skip the dummy bcrypt, believe `X-Forwarded-For`, bare
  `cookies.delete()`, drop CSRF, store the plaintext token, …) and confirm the suite goes red, then
  restore. A test that has never been seen failing has not been shown to test anything — and run it
  *unmutated* first: a test that fails both ways proves nothing (the `pageshow` test once looked
  "caught" only because it always failed). The record is in the phase doc.
- **Selectors: role and label first.** Next.js renders its own `<next-route-announcer role="alert">`,
  so scope alerts to `<main>` (`alerts(page)` in `e2e/helpers.ts`). The sign-in brand panel is
  `aria-hidden` and repeats the product name, so a bare `getByText("AlEemaan")` is a strict-mode
  violation on a phone — scope it (`getByRole("main")`). Inside the app shell the same page has a
  sidebar (or tab bar), a breadcrumb and an account menu: name the landmark (`getByRole("navigation",
  { name: "Main" })`) rather than searching the whole page.
- **The inbox.** The servers run with `EMAIL_TRANSPORT=file`; every message they send is a JSON line in `tests/.tmp/outbox.jsonl`. `support/outbox.ts` reads it (`waitForMail(to)`, `mailAfterGrace(to)` for "nothing was sent", `tokenFrom`/`linkFrom`). Mail goes out *after* the HTTP response, so poll; use a unique address per test and tests never see each other's mail. **The inbox is strict:** `readOutbox()` returns `[]` **only** when the file does not exist; a line that is not JSON **throws** "outbox.jsonl is corrupt (entry N …)" instead of reading as "no mail" (a corrupt file once made every mail test fail with a misleading "found 0", and made "no mail was sent" checks pass for the wrong reason), and the setup project empties the file at the start of every run (`resetOutbox()`; `tests/unit/outbox.spec.ts`).
- **The dev tools have their own server.** Besides the three production-shaped servers (plain HTTP, https-flavoured, and the TLS proxy), the config starts a **fourth** — `DEVTOOLS_PORT`, `devToolsServerEnv()` in `support/env.ts` — the same build in `APP_ENV=staging` with `DEV_TOOLS=true`, a token (`DEV_TOOLS_TEST_TOKEN`) and *no* `EMAIL_TRANSPORT`, so mail goes where the app sends it by default in that mode: the in-memory dev inbox. It is the only server where that inbox exists; the other three set `APP_ENV=production` explicitly (whatever a developer's own `.env` says) and the specs assert they 404 it and render no launcher. A spec that uses it does `test.use({ baseURL: DEVTOOLS_URL })` (API tests pass `baseUrl: DEVTOOLS_URL`) and **clears the shared in-memory inbox first** (`DELETE` with the token) — it is one buffer for every test. In-process tests start from `APP_ENV=production` and set what they need with a `withEnv()` helper that restores every variable.
- **Pictures are kept in memory.** The three production-shaped servers run with `IMAGE_STORE=memory` (and `ALLOW_MEMORY_IMAGE_STORE_IN_PRODUCTION=true`, which only this harness sets), so the question picture routes can be exercised end to end; the dev-tools server sets `IMAGE_STORE` empty, which is the one place the routes' 503 "Image storage is not configured." is checked. A picture lives in the memory of the server that took it, so a test reads it back from the same server.
- **Two-step verification.** `support/db.ts` has `enableMfa(userId)` (a confirmed credential + ten recovery codes straight into the database, returning the secret and the codes — for tests about *sign-in*; enrolment itself is driven through the real routes/UI), `codeFor(secret, offsetSteps)` (the code an authenticator would show *now*) and `rewindMfa(userId)` (forgets the last accepted step — "time has passed"; never call it in a test about replay). **Clock rule:** the server accepts the current 30 s step ±1, so `offset 0` is safe even if a step boundary passes mid-request, and a code the server must *refuse* uses `±3` — never `±2`, which would be flaky at a boundary. The in-process tests and both servers share one fixed `TEST_MFA_KEY` (`support/env.ts`); "no key" tests delete it from `process.env` for their own duration.
- **Every browser test is a CSP test.** The auto `csp` fixture (`support/fixtures.ts`) records every `securitypolicyviolation` and fails the test if any occurred. A test that *provokes* one calls `csp.take()`, which returns and clears them. To test markup injection, splice the payload into the real server response with `page.route` — not `page.evaluate(createElement("script"))`: `'strict-dynamic'` trusts script made by trusted script and DevTools-evaluated code is exempt, so that "attack" simply runs.
- **Identity-changing flows (profile, email change, sessions).** Limits are per *account*, so one test's assertions share
  one budget — count them, or give each assertion its own `signedIn()` person (the profile-refusal tests are split for
  exactly that reason). A "second device" is `browser.newContext({ userAgent, extraHTTPHeaders: { "x-real-ip": uniqueIp() } })`
  signed in through the UI (the `context` fixture's IP header applies only to the default context). To start from a live
  confirmation link without driving the request flow, call `createEmailChangeToken(userId, newEmail)` in-process and open
  `/confirm-email#token=…`. Anything that must be *identical* for two inputs (a free and a taken address, a foreign and an
  unknown session id, every kind of dead link) is asserted as `expect(a.json).toEqual(b.json)` plus status and headers —
  not "both are errors". `withAuth` routes send `Cache-Control: private, no-store`, public ones `no-store`; assert exactly.
- **Both themes, every time.** `checkScreen()` in `responsive-and-a11y.spec.ts` runs axe and the
  overflow check in the dark *and* the light theme (flipping `data-theme` — the colours are CSS
  variables, so that is exactly what the toggle changes), after waiting for CSS transitions and the page
  `<title>` to settle (two flakes were exactly those races); the toggle itself is covered by `theme.spec.ts`.
- **`test.skip(fn)` is only valid at `describe` level.** Inside a test body use the boolean form with
  the fixture: `async ({ page, isMobile }) => { test.skip(isMobile, "…"); … }`.
- **Sign-in and sign-out helpers.** `signInThroughUi(page, user, { remember: true })` and
  `loginAs(user, { remember: true })` take the "Keep me signed in" choice explicitly — left out they
  exercise the default (not remembered), so a test that asserts a long cookie lifetime has to ask for it.
  `signOut(page)` uses whatever the screen offers (here: the account menu).
- **Testing "the API says no" from a browser test:** send `Origin` (`headers: { origin: HTTP_URL }`) —
  Playwright's request context doesn't, and without it the CSRF guard refuses first, so the test would
  pass for the wrong reason. Assert the error *code* (`FORBIDDEN`, not just 403).
- Adding a route that uses `withAuth`? Add API tests for 401/403 and an integration test for any
  new behaviour; adding a screen? Add it to `responsive-and-a11y.spec.ts` (every state that changes
  the DOM, not just first paint).

## The Users and invitations specs (0.5.H)

| Spec | Proves |
| :--- | :--- |
| `unit/users-model` | Relative-expiry wording, `displayName`, `escapeLike`, token shape/hash, invitation status precedence. |
| `integration/invitations` | The lifecycle against the real database: hash at rest, one live link per address (and two administrators at once), resend/revoke/list, preview, accept — **deterministic lost races** (`whileHeld()`: a second connection holds a change uncommitted while the accept blocks on it), atomic rollback, an existing account attached only by its owner. |
| `integration/members` | Authority rules, **administrators counted by person under a row lock** (incl. two at once), self-changes, deactivation signs out only on the last membership. |
| `integration/deactivated-members` | Each reader treats a deactivated membership as absent (`getUserMemberships`, the sign-in admin policy). |
| `integration/users-migration` | The migration is additive on a database with existing people (it is stepped back inside a rolled-back transaction); the partial unique index and lower-case CHECK hold. |
| `api/members`, `api/invitations` | Every route over HTTP: role matrix, strict bodies, paging, CSRF, rate limits, mail, audit, a deactivated administrator is a 403 everywhere, an HTTP race. |
| `e2e/users`, `e2e/accept-invite` | The Users page and the accept page in Chromium, desktop and phone. `accept-invite` runs against the breach-check server (`BREACH_URL`). |
| `e2e/responsive-and-a11y` — "Users and invitation screens" | axe in both themes, no overflow, ≥ 44 px tap targets, for every state. |

Conventions these specs add: a spec whose assertions count **all** administrators or people starts with `resetDatabase()` + `seedInstance()` (the specs share one database, run one at a time); a test of the breached-password refusal must send the request to `BREACH_URL` (only that server asks the stand-in); a test that steps the schema back inside a transaction must not reuse the same `SELECT *` text before and after (Prisma caches the plan).

## Known limits

- Chromium only. Firefox/WebKit would be the next step; the cookie and CSRF behaviour under test is
  standard, but engine differences (bfcache, cookie-prefix enforcement) are exactly where
  browsers diverge.
- The timing-parity check is statistical (medians, generous bounds). It reliably catches a skipped
  bcrypt (≈ 1000× faster); it cannot detect sub-millisecond leaks and isn't meant to.
- Chromium doesn't put `no-store` pages into the back/forward cache, so the `pageshow` revalidation
  path is driven with a synthetic `pageshow` event rather than a real cache restore.
- The rate limiter is in-process memory (correct for Solo and single-instance SaaS). A Redis-backed
  limiter — required before any multi-instance deployment — will need these limiter tests re-pointed
  at it.

- **Branch scoping (attendance and student reads).** `tests/api/attendance.spec.ts` (branch-scoping block, 8 tests) and `tests/api/students.spec.ts` ("who may read", 3 tests): 403 for STUDENT/PARENT/no membership, 404 for a foreign branch or student, a foreign student id refuses the whole marking request and writes nothing, another branch's record is never overwritten, no active session is 409, a malformed date is 400, an administrator still reaches everything. The suites sign in with a membership **in the branch under test** (`createUser({ role })` uses the first seeded branch, which is not the Primary one).
- **Branch administrators and superadmins (ADR 0014).** `tests/integration/super-admin.spec.ts` (the migration's backfill on legacy rows, rolled back; `canAdminister` / `resolveBranchRole` / `branchIdsFor` truth table), `tests/integration/members.spec.ts` (last-superadmin rule, counted by person, the deactivate-each-other and revoke-each-other races, a branch administrator's scope), `tests/integration/make-superadmin-script.spec.ts` (the real script as a child process), `tests/api/branch-admins.spec.ts` (members, invitations, the superadmin route over HTTP) and `tests/api/branch-admin-scope.spec.ts` (students, academic sessions and periods, branches, settings). `createUser({ role: ADMIN })` makes a **superadmin** by default (what the migration does to every existing administrator); pass `superAdmin: false` for a branch administrator. Service-level tests that are not about the caller's authority pass `EVERY_BRANCH` as the scope. **Run these on one worker**: the specs share one database and reset it.

