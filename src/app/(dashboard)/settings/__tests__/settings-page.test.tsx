import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * Settings page guard (P2, 29 Dec 2026): signed-out visitors are
 * redirected to login; signed-in users see the danger zone with
 * the deletion warning. Supabase is mocked — no live calls.
 */

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email: string },
  redirectCalls: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        state.claims
          ? { data: { claims: state.claims }, error: null }
          : { data: null, error: new Error("no session") },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    state.redirectCalls.push(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

import SettingsPage from "@/app/(dashboard)/settings/page";

beforeEach(() => {
  state.claims = null;
  state.redirectCalls = [];
});

describe("Settings page", () => {
  it("redirects signed-out visitors to login", async () => {
    await expect(SettingsPage()).rejects.toThrow(
      "NEXT_REDIRECT:/login?next=/settings"
    );
    expect(state.redirectCalls).toEqual(["/login?next=/settings"]);
  });

  it("shows the danger zone to signed-in users", async () => {
    state.claims = { sub: "user-123", email: "student@example.com" };
    const markup = renderToStaticMarkup(await SettingsPage());
    expect(markup).toContain("Settings");
    expect(markup).toContain("student@example.com");
    expect(markup).toContain("Danger zone");
    expect(markup).toContain("This cannot be undone");
    expect(markup).toContain("Delete my account permanently");
  });
});
