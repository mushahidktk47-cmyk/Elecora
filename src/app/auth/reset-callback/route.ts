import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Password-reset callback. Separate from /auth/callback on purpose:
 * the reset flow's redirectTo must match a Redirect URL in Supabase
 * exactly, and the old flow used
 * /auth/callback?next=/reset-password — that URL (with the query
 * string) was NOT in the Redirect URLs list, so Supabase ignored
 * the redirectTo and the reset link landed on the homepage instead
 * of the reset page. This route has no query string, so it can be
 * allow-listed exactly, and it always lands on /reset-password.
 *
 * Two link formats are accepted:
 * - ?token_hash=...&type=recovery — the current format. The whole
 *   token travels in the email itself (the Reset Password email
 *   template links here with {{ .TokenHash }}), so the link works
 *   in ANY browser or device, not just the one that requested it.
 *   Verified with supabase.auth.verifyOtp().
 * - ?code=... — the older PKCE format, kept so links sent before
 *   the template change still work. Its verifier lives in the
 *   requesting browser's cookies, so those links only work there.
 *   Exchanged with supabase.auth.exchangeCodeForSession().
 *
 * When neither works (expired, already used, or a tampered link),
 * send the user to /forgot-password with ?error=link_invalid,
 * where the reason is explained and a fresh link can be requested.
 * Never to /login: the login page shows no error, so a failed link
 * used to look like a silent dead end.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  const supabase = await createClient();

  if (tokenHash && type === "recovery") {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });
    if (!error) {
      return NextResponse.redirect(`${origin}/reset-password`);
    }
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}/reset-password`);
    }
  }

  return NextResponse.redirect(`${origin}/forgot-password?error=link_invalid`);
}
