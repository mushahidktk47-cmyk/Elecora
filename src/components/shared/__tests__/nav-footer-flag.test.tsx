import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Navbar } from "@/components/shared/navbar";
import { Footer } from "@/components/shared/footer";

/**
 * Feature-flag gate on navigation (27 Dec 2026): while the AI
 * Copilot is disabled, neither the navbar nor the footer may show
 * an "AI Tutor" link. Theme toggle and auth controls are stubbed —
 * they need theme/router context and are not what this tests.
 */
vi.mock("@/components/shared/theme-toggle", () => ({
  ThemeToggle: () => null,
}));

vi.mock("@/components/shared/auth-nav", () => ({
  AuthNav: () => null,
}));

describe("Navbar/Footer AI Tutor link feature flag", () => {
  const original = process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
    else process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = original;
  });

  it("navbar has no AI Tutor link while disabled", () => {
    const markup = renderToStaticMarkup(<Navbar isSignedIn={false} />);
    expect(markup).not.toContain("AI Tutor");
    expect(markup).not.toContain('href="/tutor"');
    expect(markup).toContain("Calculators");
  });

  it("footer has no AI Tutor link while disabled", () => {
    const markup = renderToStaticMarkup(<Footer />);
    expect(markup).not.toContain("AI Tutor");
    expect(markup).not.toContain('href="/tutor"');
    expect(markup).toContain("Calculators");
  });

  it("navbar and footer show the AI Tutor link when enabled", () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "true";
    expect(renderToStaticMarkup(<Navbar isSignedIn={false} />)).toContain("AI Tutor");
    expect(renderToStaticMarkup(<Footer />)).toContain("AI Tutor");
  });
});
