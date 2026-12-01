/**
 * Test F — all six Copilot modes through the Groq session
 * (Groq migration, 1 Dec 2026).
 *
 * The migration preserves the six mode definitions and their
 * system prompts unchanged (src/lib/ai/prompts/modes.ts is
 * untouched). This test proves each mode's prompt actually reaches
 * Groq as the system message — a mocked fetch captures the
 * request body per mode. No network, no key.
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { COPILOT_MODES } from "@/lib/ai/prompts/modes";
import { createGroqSession } from "@/lib/ai/providers/groq";

describe("Test F — every Copilot mode sends its own system prompt to Groq", () => {
  const originalKey = process.env.GROQ_API_KEY;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalKey;
  });

  it("all six modes are present with distinct prompts", () => {
    expect(COPILOT_MODES).toHaveLength(6);
    expect(COPILOT_MODES.map((m) => m.id)).toEqual([
      "tutor",
      "problem-solver",
      "concept-explainer",
      "exam-coach",
      "study-assistant",
      "engineering-assistant",
    ]);
    const prompts = new Set(COPILOT_MODES.map((m) => m.systemPrompt));
    expect(prompts.size).toBe(6);
    // Every mode carries the shared accuracy rules.
    for (const mode of COPILOT_MODES) {
      expect(mode.systemPrompt).toContain("NEVER invent a numeric result");
    }
  });

  it.each(COPILOT_MODES)(
    "mode $id: its system prompt is the system message of the Groq request",
    async (mode) => {
      process.env.GROQ_API_KEY = "test-key";
      let sentBody: {
        messages: { role: string; content: string }[];
      } | null = null;
      globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        sentBody = JSON.parse(init?.body as string) as typeof sentBody;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Test answer.", tool_calls: [] }, finish_reason: "stop" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      });
      const session = createGroqSession(mode.systemPrompt, [], "Test question.");
      const reply = await session.complete();
      expect(reply.text).toBe("Test answer.");
      expect(sentBody).not.toBeNull();
      expect(sentBody!.messages[0]).toEqual({ role: "system", content: mode.systemPrompt });
      expect(sentBody!.messages.at(-1)).toEqual({ role: "user", content: "Test question." });
    }
  );
});
