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
 * When the link cannot be exchanged (expired, already used, or
 * opened in a different browser than the one it was requested
 * from — the PKCE verifier lives in the requesting browser), send
 * the user to /forgot-password with ?error=link_invalid, where the
 * reason is explained and a fresh link can be requested. Never to
 * /login: the login page shows no error, so a failed link used to
 * look like a silent dead end.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}/reset-password`);
    }
  }

  return NextResponse.redirect(`${origin}/forgot-password?error=link_invalid`);
}
