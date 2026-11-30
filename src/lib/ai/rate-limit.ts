import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Per-user rate limit for the AI Copilot: 20 messages per hour.
 *
 * Pure, in-memory, and deliberately testable: `createRateLimiter`
 * takes no I/O, so tests can drive the clock. One process-wide
 * limiter (`copilotRateLimiter`) is what the route uses; a server
 * restart resets the counters, which is acceptable for a 20/hour
 * abuse guard (it is not billing).
 */

export interface RateLimitResult {
  allowed: boolean;
  /** How many more messages this user may send in the current window. */
  remaining: number;
  /** Milliseconds until the oldest message in the window expires (only when blocked). */
  retryAfterMs?: number;
}

export interface RateLimiter {
  check: (userId: string, now?: number) => RateLimitResult;
  reset: (userId: string) => void;
  clear: () => void;
}

export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  const hits = new Map<string, number[]>();

  return {
    check(userId: string, now: number = Date.now()): RateLimitResult {
      const timestamps = hits.get(userId) ?? [];
      const cutoff = now - windowMs;
      const recent = timestamps.filter((t) => t > cutoff);

      if (recent.length >= limit) {
        const oldest = Math.min(...recent);
        hits.set(userId, recent);
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs: oldest + windowMs - now,
        };
      }

      recent.push(now);
      hits.set(userId, recent);
      return { allowed: true, remaining: limit - recent.length };
    },

    reset(userId: string): void {
      hits.delete(userId);
    },

    clear(): void {
      hits.clear();
    },
  };
}

export const COPILOT_RATE_LIMIT = 20;
export const COPILOT_RATE_WINDOW_MS = 60 * 60 * 1000;

export const copilotRateLimiter = createRateLimiter(COPILOT_RATE_LIMIT, COPILOT_RATE_WINDOW_MS);

/** The limiter check the /api/copilot route uses. */
export function checkCopilotRateLimit(userId: string, now?: number): RateLimitResult {
  return copilotRateLimiter.check(userId, now);
}

/**
 * Shared (Supabase-backed) rate limit for the AI Copilot.
 *
 * The in-memory limiter above cannot be enforced on Vercel
 * serverless: every function instance keeps its own counter, so a
 * user spread across instances could send far more than 20
 * messages/hour. This store keeps one row per user in the
 * `copilot_rate_limits` table (migration 0006), so the count is
 * shared across instances.
 *
 * Window semantics: a FIXED hourly window anchored at the UTC hour
 * boundary (window_start = floor(now / 1h)), not the sliding window
 * the in-memory limiter uses. A sliding window would need the
 * per-message timestamps stored and a read-modify-write per message
 * — racy across instances and heavier. A fixed window needs one row
 * per user and one increment per message, which plain supabase-js
 * calls can do without an RPC function. The one trade-off: a user
 * can send 20 messages at 10:59 and 20 more at 11:00. That is
 * acceptable for a 20/hour abuse guard (it is not billing).
 *
 * The read-then-write below can over-admit by a message or two when
 * two requests for the same user race each other; that is also
 * acceptable for an abuse guard.
 *
 * Returns null when the store cannot be reached — including when
 * migration 0006 has not been applied yet (Postgres 42P01 surfaces
 * as a read error) — so the caller can fail open. It logs the
 * failure server-side (console.error) and never throws for a
 * storage problem.
 */
export async function checkCopilotRateLimitShared(
  supabase: SupabaseClient,
  userId: string,
  now: number = Date.now()
): Promise<RateLimitResult | null> {
  const windowStartMs = Math.floor(now / COPILOT_RATE_WINDOW_MS) * COPILOT_RATE_WINDOW_MS;
  const windowStartIso = new Date(windowStartMs).toISOString();

  const { data, error } = await supabase
    .from("copilot_rate_limits")
    .select("window_start, count")
    .eq("user_id", userId)
    .single();

  if (error) {
    // No row yet: first message in this window for this user.
    if (error.code === "PGRST116") {
      const { error: insertError } = await supabase
        .from("copilot_rate_limits")
        .insert({ user_id: userId, window_start: windowStartIso, count: 1 });
      if (insertError) {
        // A 23505 here just means another request for this user
        // inserted the row first; either way, fail open.
        console.error("Copilot rate limit store insert failed:", insertError.message);
        return null;
      }
      return { allowed: true, remaining: COPILOT_RATE_LIMIT - 1 };
    }
    console.error("Copilot rate limit store read failed:", error.message);
    return null;
  }

  if (!data) {
    console.error("Copilot rate limit store returned no row and no error.");
    return null;
  }

  const row = data as { window_start: string; count: number };

  // New hour: reset the row to the fresh window.
  if (new Date(row.window_start).getTime() !== windowStartMs) {
    const { error: resetError } = await supabase
      .from("copilot_rate_limits")
      .update({ window_start: windowStartIso, count: 1 })
      .eq("user_id", userId);
    if (resetError) {
      console.error("Copilot rate limit store reset failed:", resetError.message);
      return null;
    }
    return { allowed: true, remaining: COPILOT_RATE_LIMIT - 1 };
  }

  if (row.count >= COPILOT_RATE_LIMIT) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: windowStartMs + COPILOT_RATE_WINDOW_MS - now,
    };
  }

  const { error: updateError } = await supabase
    .from("copilot_rate_limits")
    .update({ count: row.count + 1 })
    .eq("user_id", userId);
  if (updateError) {
    console.error("Copilot rate limit store update failed:", updateError.message);
    return null;
  }
  return { allowed: true, remaining: COPILOT_RATE_LIMIT - (row.count + 1) };
}

/**
 * The check the /api/copilot route uses: the shared Supabase store
 * first, so the limit holds across serverless instances. When the
 * store is unreachable, fall back to the in-memory limiter (which on
 * a fresh serverless instance is empty, so the request is allowed —
 * a database hiccup never blocks a legitimate user). The in-memory
 * limiter is only a fallback here, never the primary.
 */
export async function checkCopilotRateLimitWithFallback(
  supabase: SupabaseClient,
  userId: string,
  now?: number
): Promise<RateLimitResult> {
  const shared = await checkCopilotRateLimitShared(supabase, userId, now);
  if (shared !== null) return shared;
  return copilotRateLimiter.check(userId, now);
}
