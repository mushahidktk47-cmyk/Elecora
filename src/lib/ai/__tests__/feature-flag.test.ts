import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";

/**
 * AI Copilot feature flag (27 Dec 2026): disabled by default, enabled
 * only by the exact value "true". The safe default matters — a fresh
 * deploy with no env var set must never expose the AI.
 */
describe("isCopilotEnabled", () => {
  const original = process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
    else process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = original;
  });

  it("is disabled when the env var is unset", () => {
    expect(isCopilotEnabled()).toBe(false);
  });

  it('is disabled when the env var is "false"', () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "false";
    expect(isCopilotEnabled()).toBe(false);
  });

  it("is disabled for any other value", () => {
    for (const value of ["1", "yes", "TRUE", " true", ""]) {
      process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = value;
      expect(isCopilotEnabled()).toBe(false);
    }
  });

  it('is enabled only when the env var is exactly "true"', () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "true";
    expect(isCopilotEnabled()).toBe(true);
  });
});
