import type { NextConfig } from "next";
import { distDirFrom } from "./src/lib/build/dist-dir";
import { API_CSP } from "./src/lib/security/csp";
import { schoolFor } from "./src/schools/all";

// Baseline response headers for every route (domain-implementation-plan.md
// §0.5.1, "Decisions made during implementation" #14).
//
// Deliberately absent: Strict-Transport-Security. `headers()` here is fixed at
// build time but the scheme is a runtime setting (APP_URL), and TLS terminates
// at the reverse proxy — so HSTS is the proxy's job (the Solo installer's
// Caddyfile), not the app's.
//
// The page CSP (nonce-based, per request) is src/proxy.ts — it can't live here, since `headers()` is
// fixed at build time and a nonce must be fresh for every response (§0.5.B). What stays here is static:
// framing, sniffing, referrers, and the JSON API's own policy (it loads nothing and can't be framed).
const securityHeaders = [
  // Clickjacking. X-Frame-Options for old browsers (the page CSP carries frame-ancestors for the rest).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Tenant codes and record IDs appear in paths; other origins get the origin only.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // No screen uses the camera, the microphone or the location, so no script may ask for them.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

// NEXT_DIST_DIR gives a production build its own folder (src/lib/build/dist-dir.ts); unset, nothing changes.
const distDir = distDirFrom(process.env.NEXT_DIST_DIR);

// The school this build is for. A name that is not a school stops the build here.
const school = schoolFor(process.env.NEXT_PUBLIC_SCHOOL);

const nextConfig: NextConfig = {
  ...(distDir ? { distDir } : {}),
  poweredByHeader: false,
  // Written into every bundle, the browser's and the server's, so that they always agree, also when the variable is not set, and so that changing it later changes nothing until the next build.
  env: { NEXT_PUBLIC_SCHOOL: school.id },
  async rewrites() {
    return {
      beforeFiles: [
        // `src/app/favicon.ico` is AlEemaan's logo and a file cannot choose: every other school's tab icon is its own app icon.
        ...(school.id === "aleemaan" ? [] : [{ source: "/favicon.ico", destination: "/icon" }]),
        // `/` is AlEemaan's own website. A school that has none shows its start page there; the choice is made here so that AlEemaan's home page loads nothing of the other.
        ...(school.website ? [] : [{ source: "/", destination: "/product" }]),
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: API_CSP }] },
    ];
  },
};

export default nextConfig;
