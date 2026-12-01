/**
 * Gemini session adapter tests (Groq migration, 1 Dec 2026).
 *
 * The rollback path must keep working through the same
 * ProviderSession interface the Groq session implements: one
 * complete() per model turn, synthetic tool-call ids (Gemini
 * issues none), and appendToolResults replaying the model's
 * parts verbatim (thoughtSignature included).
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { createGeminiSession } from "@/lib/ai/gemini";

describe("createGeminiSession", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  function okResponse(parts: unknown[]) {
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }

  it("returns text and tool calls with synthetic ids, and replays parts verbatim", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const bodies: unknown[] = [];
    globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(init?.body as string));
      if (bodies.length === 1) {
        return okResponse([
          {
            functionCall: { name: "calculate", args: { slug: "ohms-law" } },
            thoughtSignature: "EiYqA1...",
          },
        ]);
      }
      return okResponse([{ text: "The resistance is 4 Ω." }]);
    });

    const session = createGeminiSession("system", [], "A 12 V battery drives 3 A. What is R?");
    expect(session.provider).toBe("gemini");
    const reply = await session.complete();
    expect(reply.text).toBe("");
    expect(reply.toolCalls).toEqual([
      { id: "calculate-0", name: "calculate", args: { slug: "ohms-law" } },
    ]);
    expect(reply.finishReason).toBeNull();

    session.appendToolResults(reply, [
      { name: "calculate", ok: true, result: { value: 4, unit: "Ω" } },
    ]);
    const second = await session.complete();
    expect(second.text).toBe("The resistance is 4 Ω.");

    // The second request replayed the model's parts verbatim —
    // the thoughtSignature survived as a part-level sibling.
    const secondBody = bodies[1] as {
      contents: { role: string; parts: Record<string, unknown>[] }[];
    };
    expect(secondBody.contents[1]).toEqual({
      role: "model",
      parts: [
        {
          functionCall: { name: "calculate", args: { slug: "ohms-law" } },
          thoughtSignature: "EiYqA1...",
        },
      ],
    });
    expect(secondBody.contents[2].role).toBe("user");
  });

  it("returns plain text with no tool calls for an ordinary reply", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = async () => okResponse([{ text: "Ohm's Law: V = I × R." }]);
    const session = createGeminiSession("system", [], "Explain Ohm's Law.");
    const reply = await session.complete();
    expect(reply.text).toBe("Ohm's Law: V = I × R.");
    expect(reply.toolCalls).toEqual([]);
  });

  it("throws when appendToolResults is called before any complete()", () => {
    const session = createGeminiSession("system", [], "hi");
    expect(() =>
      session.appendToolResults({ text: "", toolCalls: [], finishReason: null }, [])
    ).toThrow(/before any complete/);
  });
});
