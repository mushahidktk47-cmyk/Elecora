import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  COPILOT_RATE_LIMIT,
  COPILOT_RATE_WINDOW_MS,
  checkCopilotRateLimit,
  checkCopilotRateLimitShared,
  checkCopilotRateLimitWithFallback,
  copilotRateLimiter,
} from "@/lib/ai/rate-limit";

type RateLimitRow = { user_id: string; window_start: string; count: number };
type StoreError = { code?: string; message?: string };

/** Unwrap a possibly-null result, failing the test if it is null. */
function must<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("expected a value, got null");
  return value;
}

/**
 * Minimal in-memory fake of the supabase-js client, covering only
 * the calls the shared limiter makes: select().eq().single(),
 * insert(), and update().eq(). The repo has no Supabase mocking
 * pattern to reuse (see ownership.test.ts), so this fake lives here.
 */
function createMockSupabase(options?: {
  failSelect?: StoreError;
  failInsert?: StoreError;
  failUpdate?: StoreError;
  seed?: RateLimitRow[];
}) {
  const rows = new Map<string, RateLimitRow>(
    (options?.seed ?? []).map((row) => [row.user_id, { ...row }])
  );
  const calls = { select: 0, insert: 0, update: 0 };

  const client = {
    from(table: string) {
      if (table !== "copilot_rate_limits") {
        throw new Error(`unexpected table: ${table}`);
      }
      return {
        select() {
          return {
            eq(_column: string, userId: string) {
              return {
                single: async (): Promise<{ data: RateLimitRow | null; error: StoreError | null }> => {
                  calls.select += 1;
                  if (options?.failSelect) return { data: null, error: options.failSelect };
                  const row = rows.get(userId);
                  if (!row) return { data: null, error: { code: "PGRST116", message: "No rows found" } };
                  return { data: { ...row }, error: null };
                },
              };
            },
          };
        },
        insert(values: { user_id: string; window_start: string; count: number }) {
          return (async (): Promise<{ error: StoreError | null }> => {
            calls.insert += 1;
            if (options?.failInsert) return { error: options.failInsert };
            if (rows.has(values.user_id)) {
              return { error: { code: "23505", message: "duplicate key value" } };
            }
            rows.set(values.user_id, { ...values });
            return { error: null };
          })();
        },
        update(values: Partial<Pick<RateLimitRow, "window_start" | "count">>) {
          return {
            eq: async (_column: string, userId: string): Promise<{ error: StoreError | null }> => {
              calls.update += 1;
              if (options?.failUpdate) return { error: options.failUpdate };
              const row = rows.get(userId);
              if (!row) return { error: { code: "PGRST116", message: "No rows found" } };
              rows.set(userId, { ...row, ...values });
              return { error: null };
            },
          };
        },
      };
    },
  };

  return { client: client as unknown as SupabaseClient, rows, calls };
}

const HOUR = COPILOT_RATE_WINDOW_MS;
/** A fixed "now" on an exact hour boundary, so the window math is easy to follow. */
const NOW = Math.floor(Date.now() / HOUR) * HOUR + 5 * 60 * 1000;
const WINDOW_START_ISO = new Date(Math.floor(NOW / HOUR) * HOUR).toISOString();
const PREV_WINDOW_START_ISO = new Date(Math.floor(NOW / HOUR) * HOUR - HOUR).toISOString();

describe("shared copilot rate limit (Supabase-backed, 20 messages/hour per user)", () => {
  beforeEach(() => {
    copilotRateLimiter.clear();
    vi.restoreAllMocks();
  });

  it("allows the first message and inserts a row with count 1", async () => {
    const { client, rows, calls } = createMockSupabase();
    const result = await checkCopilotRateLimitShared(client, "user-1", NOW);

    expect(result).toEqual({ allowed: true, remaining: COPILOT_RATE_LIMIT - 1 });
    expect(calls.insert).toBe(1);
    expect(rows.get("user-1")).toEqual({ user_id: "user-1", window_start: WINDOW_START_ISO, count: 1 });
  });

  it("allows messages under the limit and increments the shared count", async () => {
    const { client, rows } = createMockSupabase();
    for (let i = 1; i <= COPILOT_RATE_LIMIT - 1; i++) {
      const result = must(await checkCopilotRateLimitShared(client, "user-1", NOW + i));
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(COPILOT_RATE_LIMIT - i);
    }
    expect(rows.get("user-1")?.count).toBe(COPILOT_RATE_LIMIT - 1);
  });

  it("blocks the 21st message with a 429-style retryAfterMs", async () => {
    const { client } = createMockSupabase();
    for (let i = 0; i < COPILOT_RATE_LIMIT; i++) {
      await checkCopilotRateLimitShared(client, "user-1", NOW + i);
    }
    const blocked = must(await checkCopilotRateLimitShared(client, "user-1", NOW + COPILOT_RATE_LIMIT));

    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(HOUR);
  });

  it("resets the count when the hour rolls over", async () => {
    const { client, rows } = createMockSupabase({
      seed: [{ user_id: "user-1", window_start: PREV_WINDOW_START_ISO, count: COPILOT_RATE_LIMIT }],
    });
    const result = await checkCopilotRateLimitShared(client, "user-1", NOW);

    expect(result).toEqual({ allowed: true, remaining: COPILOT_RATE_LIMIT - 1 });
    expect(rows.get("user-1")).toEqual({ user_id: "user-1", window_start: WINDOW_START_ISO, count: 1 });
  });

  it("limits users independently in the shared store", async () => {
    const { client } = createMockSupabase();
    for (let i = 0; i < COPILOT_RATE_LIMIT; i++) {
      await checkCopilotRateLimitShared(client, "user-a", NOW + i);
    }
    expect(must(await checkCopilotRateLimitShared(client, "user-a", NOW + 100)).allowed).toBe(false);
    expect(await checkCopilotRateLimitShared(client, "user-b", NOW + 100)).toEqual({
      allowed: true,
      remaining: COPILOT_RATE_LIMIT - 1,
    });
  });

  it("fails open when the store read fails (request allowed, error logged)", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = createMockSupabase({ failSelect: { message: "connection refused" } });

    const shared = await checkCopilotRateLimitShared(client, "user-1", NOW);
    expect(shared).toBeNull();
    expect(consoleSpy).toHaveBeenCalled();

    // The route-level check fails open through the fallback: allowed.
    const result = await checkCopilotRateLimitWithFallback(client, "user-1", NOW);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(COPILOT_RATE_LIMIT - 1);
  });

  it("fails open when migration 0006 has not been applied yet (42P01)", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = createMockSupabase({
      failSelect: { code: "42P01", message: 'relation "copilot_rate_limits" does not exist' },
    });

    expect(await checkCopilotRateLimitShared(client, "user-1", NOW)).toBeNull();
    expect(await checkCopilotRateLimitWithFallback(client, "user-1", NOW)).toMatchObject({ allowed: true });
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("fails open when the store update fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = createMockSupabase({
      seed: [{ user_id: "user-1", window_start: WINDOW_START_ISO, count: 1 }],
      failUpdate: { message: "update failed" },
    });

    expect(await checkCopilotRateLimitShared(client, "user-1", NOW)).toBeNull();
    expect(await checkCopilotRateLimitWithFallback(client, "user-1", NOW)).toMatchObject({ allowed: true });
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("uses the in-memory limiter as fallback when the store errors", async () => {
    const { client } = createMockSupabase({ failSelect: { message: "connection refused" } });
    // Fill the in-memory limiter for this user to the limit.
    for (let i = 0; i < COPILOT_RATE_LIMIT; i++) {
      checkCopilotRateLimit("user-1", NOW + i);
    }

    // The store is down, so the fallback decides — and it blocks.
    const blocked = await checkCopilotRateLimitWithFallback(client, "user-1", NOW + 100);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    // A different user is unaffected by the fallback too.
    const other = await checkCopilotRateLimitWithFallback(client, "user-2", NOW + 100);
    expect(other.allowed).toBe(true);
  });
});
