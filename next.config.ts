import type { NextConfig } from "next";

/**
 * Security headers applied to every page. These do not change what
 * the app does — they tell the browser how to treat it:
 * - HSTS: only ever load this site over HTTPS.
 * - X-Content-Type-Options: do not guess a file's type.
 * - X-Frame-Options + CSP frame-ancestors: the site cannot be
 *   embedded in another page (clickjacking).
 * - Referrer-Policy: do not leak the full page address to other sites.
 * - Permissions-Policy: the site never asks for camera, microphone
 *   or location.
 * - Content-Security-Policy: scripts, styles and connections may
 *   only come from this site (and Supabase, the auth/database
 *   backend). 'unsafe-inline'/'unsafe-eval' are kept because
 *   Next.js needs them for its own runtime; the policy still blocks
 *   scripts from any other origin.
 */
const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self'",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
