import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import TutorPage from "../page";

/**
 * Feature-flag gate on the /tutor page (27 Dec 2026): while the AI
 * Copilot is disabled the page is an honest 404 (notFound), before
 * any auth or database work. Supabase, the conversation list and the
 * client workspace are mocked — the enabled case only proves the
 * page renders again for a signed-in user.
 */
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: "test-user" } } }),
    },
  }),
}));

vi.mock("@/lib/copilot/conversations", () => ({
  listConversations: async () => [],
}));

vi.mock("@/components/copilot/tutor-workspace", () => ({
  TutorWorkspace: () => <div>Tutor workspace</div>,
}));

describe("Tutor page feature flag", () => {
  const original = process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
    else process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = original;
  });

  it("404s (notFound) while disabled", async () => {
    await expect(
      TutorPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow();
  });

  it("renders the workspace when enabled and signed in", async () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "true";
    const element = await TutorPage({ searchParams: Promise.resolve({}) });
    expect(renderToStaticMarkup(element)).toContain("Tutor workspace");
  });
});
