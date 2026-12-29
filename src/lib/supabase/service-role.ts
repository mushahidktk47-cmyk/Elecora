/**
 * SERVER ONLY — service-role Supabase client.
 *
 * This module MUST NEVER be imported from client components (or
 * from any code that runs in the browser). The service-role key
 * bypasses Row-Level Security entirely: anyone who holds it can
 * read and write every row in the database. It lives only in the
 * server environment (`SUPABASE_SERVICE_ROLE_KEY`, never
 * `NEXT_PUBLIC_*`), and it is used for exactly three purposes:
 * server-side AI usage logging (`ai_provider_usage` inserts from
 * src/lib/ai/usage-logging.ts), server-side AI budget
 * protection (the migration-0010 reserve/reconcile RPCs from
 * src/lib/ai/budget.ts), and self-serve account deletion
 * (auth.admin.deleteUser() from
 * src/app/(dashboard)/settings/actions.ts, after the server has
 * verified the signed-in user's email confirmation and password).
 * Those are the documented, real uses for
 * the key — it was previously set in Vercel but unused, which
 * was the audit's open P0-11 question; this module resolves it.
 *
 * The client is built with no session persistence and no token
 * auto-refresh: it carries no user identity, so it must only ever
 * be used for server-side writes that do not depend on the
 * signed-in user (the usage logger records the authenticated
 * user_id from the route, which already verified the user with
 * getClaims() before any provider call is made).
 *
 * Returns null when the URL or the key is not configured, so
 * callers can fail loudly on the server without ever throwing
 * into a user-facing request.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function createServiceRoleClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
