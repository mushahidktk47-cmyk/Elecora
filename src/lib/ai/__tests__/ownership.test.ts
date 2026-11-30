import { describe, expect, it } from "vitest";
import { isOwner } from "@/lib/copilot/ownership";

/**
 * Ownership enforcement for AI conversations.
 *
 * The actions in src/lib/copilot/conversations.ts enforce ownership
 * in two layers: every query filters `.eq("user_id", userId)`, AND
 * every loaded row is checked with the pure `isOwner()` helper
 * below before it is returned, renamed, or deleted. RLS on
 * ai_conversations / ai_messages (migration 0004) is the third layer.
 *
 * What this file CAN test: the pure helper itself.
 *
 * What it CANNOT test without a live Supabase project: the actions
 * end-to-end (they call supabase.auth.getClaims(), which needs real
 * auth cookies). That path was verified by code review only — the
 * repo has no Supabase mocking pattern to reuse — so a live check is
 * still needed: sign in as user A, create a conversation, then sign
 * in as user B and confirm the conversation id returns 404 / an
 * empty list for B. See the handoff report.
 */
describe("isOwner — conversation ownership check", () => {
  it("returns true only when the ids match exactly", () => {
    expect(isOwner("user-a", "user-a")).toBe(true);
  });

  it("returns false for a different user id (the cross-user case)", () => {
    expect(isOwner("user-b", "user-a")).toBe(false);
  });

  it("returns false for null, empty, or non-string owner values", () => {
    expect(isOwner(null, "user-a")).toBe(false);
    expect(isOwner("", "user-a")).toBe(false);
    expect(isOwner("user-a", null)).toBe(false);
    expect(isOwner("user-a", undefined)).toBe(false);
    expect(isOwner("user-a", 123)).toBe(false);
  });
});
