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
