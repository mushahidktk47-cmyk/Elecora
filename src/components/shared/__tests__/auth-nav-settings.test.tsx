import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthNav } from "@/components/shared/auth-nav";

/**
 * Settings link in the account area (P2, 29 Dec 2026): signed-in
 * users get a Settings link; guests do not. Router and the browser
 * Supabase client are stubbed — renderToStaticMarkup does not run
 * effects, and neither is what this tests.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
    },
  }),
}));

vi.mock("@/lib/supabase/auth-actions", () => ({
  signOut: async () => undefined,
}));

describe("AuthNav Settings link", () => {
  it("shows Settings to signed-in users", () => {
    const markup = renderToStaticMarkup(<AuthNav isSignedIn={true} />);
    expect(markup).toContain('href="/settings"');
    expect(markup).toContain("Settings");
  });

  it("hides Settings from guests", () => {
    const markup = renderToStaticMarkup(<AuthNav isSignedIn={false} />);
    expect(markup).not.toContain('href="/settings"');
    expect(markup).toContain("Log in");
  });
});
