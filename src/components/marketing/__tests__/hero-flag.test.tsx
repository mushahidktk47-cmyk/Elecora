import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Hero } from "@/components/marketing/hero";
import { LearnCta } from "@/components/marketing/learn-cta";

/**
 * Feature-flag gate on homepage marketing (27 Dec 2026): while the
 * AI Copilot is disabled, the hero makes no AI claim and offers
 * lessons instead of the hidden tutor; the Learn call-to-action that
 * replaces the AI section contains no AI promise either.
 */
describe("Hero feature flag", () => {
  const original = process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
    else process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = original;
  });

  it("makes no AI claim and links to lessons while disabled", () => {
    const markup = renderToStaticMarkup(<Hero />);
    expect(markup).not.toContain("AI tutor");
    expect(markup).not.toContain("Ask AI Tutor");
    expect(markup).not.toContain('href="/tutor"');
    expect(markup).toContain("Browse Lessons");
    expect(markup).toContain("Explore Calculators");
  });

  it("shows the AI tutor claim and button when enabled", () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "true";
    const markup = renderToStaticMarkup(<Hero />);
    expect(markup).toContain("Ask AI Tutor");
    expect(markup).toContain('href="/tutor"');
  });

  it("LearnCta (the disabled-state section) promises no AI", () => {
    const markup = renderToStaticMarkup(<LearnCta />);
    expect(markup).not.toContain("AI");
    expect(markup).not.toContain('href="/tutor"');
    expect(markup).toContain('href="/learn"');
  });
});
