import { describe, expect, it } from "vitest";
import { createRateLimiter } from "@/lib/ai/rate-limit";

describe("copilot rate limit (20 messages/hour per user)", () => {
  it("allows the first 20 messages and blocks the 21st in an hour", () => {
    const limiter = createRateLimiter(20, 60 * 60 * 1000);
    const now = Date.now();
    for (let i = 1; i <= 20; i++) {
      const result = limiter.check("user-1", now + i);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(20 - i);
    }
    const blocked = limiter.check("user-1", now + 21);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it("allows messages again after the window passes", () => {
    const limiter = createRateLimiter(20, 60 * 60 * 1000);
    const now = Date.now();
    for (let i = 0; i < 20; i++) limiter.check("user-1", now + i);
    expect(limiter.check("user-1", now + 21).allowed).toBe(false);
    // One hour and one second later the old messages have expired.
    const after = limiter.check("user-1", now + 60 * 60 * 1000 + 1000);
    expect(after.allowed).toBe(true);
    expect(after.remaining).toBe(19);
  });

  it("limits users independently", () => {
    const limiter = createRateLimiter(20, 60 * 60 * 1000);
    const now = Date.now();
    for (let i = 0; i < 20; i++) limiter.check("user-a", now + i);
    expect(limiter.check("user-a", now + 100).allowed).toBe(false);
    expect(limiter.check("user-b", now + 100).allowed).toBe(true);
  });

  it("reset() clears one user's history", () => {
    const limiter = createRateLimiter(2, 60 * 60 * 1000);
    const now = Date.now();
    limiter.check("user-1", now);
    limiter.check("user-1", now + 1);
    expect(limiter.check("user-1", now + 2).allowed).toBe(false);
    limiter.reset("user-1");
    expect(limiter.check("user-1", now + 3).allowed).toBe(true);
  });
});
