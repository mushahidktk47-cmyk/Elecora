import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Self-serve account deletion (P2, 29 Dec 2026): the server action
 * must reject signed-out requests, mismatched confirmation emails
 * and wrong passwords without deleting anything, and on the happy
 * path must delete Verified Blocks children-before-parents (on the
 * user's own client — service_role has no grant on that table)
 * before deleting the auth user via the service-role client. Supabase is fully mocked — no live calls.
 */

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email: string },
  passwordOk: true,
  blocks: [] as { id: string; parent_block_id: string | null }[],
  blocksError: false,
  deletedBlockIds: [] as string[],
  deleteUserCalls: [] as string[],
  signOutCalls: 0,
  redirectCalls: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        state.claims
          ? { data: { claims: state.claims }, error: null }
          : { data: null, error: new Error("no session") },
      signInWithPassword: async () =>
        state.passwordOk
          ? { data: {}, error: null }
          : { data: null, error: new Error("invalid credentials") },
      signOut: async () => {
        state.signOutCalls += 1;
        return { error: null };
      },
    },
    from: () => ({
      select: () => ({
        eq: async () =>
          state.blocksError
            ? { data: null, error: { code: "42501", message: "permission denied" } }
            : { data: state.blocks, error: null },
      }),
      delete: () => ({
        eq: (column: string, value: string) => ({
          eq: async () => {
            if (column === "id") state.deletedBlockIds.push(value);
            return { error: null };
          },
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    auth: {
      admin: {
        deleteUser: async (userId: string) => {
          state.deleteUserCalls.push(userId);
          return { data: {}, error: null };
        },
      },
    },
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: () => undefined,
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    state.redirectCalls.push(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

import { deleteAccount } from "@/app/(dashboard)/settings/actions";

const USER = { sub: "user-123", email: "student@example.com" };

beforeEach(() => {
  state.claims = { ...USER };
  state.passwordOk = true;
  state.blocks = [];
  state.blocksError = false;
  state.deletedBlockIds = [];
  state.deleteUserCalls = [];
  state.signOutCalls = 0;
  state.redirectCalls = [];
});

describe("deleteAccount server action", () => {
  it("rejects signed-out requests and deletes nothing", async () => {
    state.claims = null;
    const result = await deleteAccount(USER.email, "whatever-password");
    expect(result.success).toBe(false);
    expect(state.deleteUserCalls).toEqual([]);
    expect(state.deletedBlockIds).toEqual([]);
  });

  it("rejects a mismatched confirmation email", async () => {
    const result = await deleteAccount("other@example.com", "correct-password");
    expect(result.success).toBe(false);
    expect(result.error).toContain("does not match");
    expect(state.deleteUserCalls).toEqual([]);
  });

  it("rejects a wrong password", async () => {
    state.passwordOk = false;
    const result = await deleteAccount(USER.email, "wrong-password");
    expect(result.success).toBe(false);
    expect(state.deleteUserCalls).toEqual([]);
    expect(state.deletedBlockIds).toEqual([]);
  });

  it("deletes chained blocks children-before-parents, then the auth user", async () => {
    // Chain: grandchild -> child -> parent, plus one standalone block.
    state.blocks = [
      { id: "parent", parent_block_id: null },
      { id: "child", parent_block_id: "parent" },
      { id: "grandchild", parent_block_id: "child" },
      { id: "standalone", parent_block_id: null },
    ];

    await expect(
      deleteAccount("  Student@Example.com ", "correct-password")
    ).rejects.toThrow("NEXT_REDIRECT:/?account_deleted=1");

    const order = state.deletedBlockIds;
    expect(order.indexOf("grandchild")).toBeLessThan(order.indexOf("child"));
    expect(order.indexOf("child")).toBeLessThan(order.indexOf("parent"));
    expect(order).toContain("standalone");
    expect(state.deleteUserCalls).toEqual([USER.sub]);
    expect(state.signOutCalls).toBe(1);
    expect(state.redirectCalls).toEqual(["/?account_deleted=1"]);
  });

  it("does not delete the auth user if the blocks pre-delete fails", async () => {
    state.blocksError = true;
    const result = await deleteAccount(USER.email, "correct-password");
    expect(result.success).toBe(false);
    expect(state.deleteUserCalls).toEqual([]);
  });

  it("deletes the auth user even with no blocks", async () => {
    await expect(
      deleteAccount(USER.email, "correct-password")
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(state.deletedBlockIds).toEqual([]);
    expect(state.deleteUserCalls).toEqual([USER.sub]);
  });
});
