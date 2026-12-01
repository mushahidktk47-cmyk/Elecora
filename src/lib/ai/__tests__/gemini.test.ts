import { describe, expect, it, afterEach, vi } from "vitest";
import {
  isCopilotConnected,
  notConnectedResponse,
  NOT_CONNECTED_PAYLOAD,
  generateContent,
  GeminiProviderError,
} from "@/lib/ai/gemini";

/**
 * The /api/copilot route returns the not-connected state (503,
 * error 'not_connected') when no Gemini key is set — but the route
 * handler itself cannot be exercised in a unit test, because it
 * authenticates through Supabase cookies (getClaims), which needs a
 * live request. So this file tests the exact helper the route uses
 * to make that decision and to build that response, and the route
 * is verified by code review + a manual request (see the handoff
 * report). No fake assistant text is produced anywhere on this path.
 */
describe("copilot connectivity (no API key)", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  it("isCopilotConnected() is false with no key set", () => {
    delete process.env.GEMINI_API_KEY;
    expect(isCopilotConnected()).toBe(false);
  });

  it("isCopilotConnected() is false for a blank key", () => {
    process.env.GEMINI_API_KEY = "   ";
    expect(isCopilotConnected()).toBe(false);
  });

  it("isCopilotConnected() is true when a key is set", () => {
    process.env.GEMINI_API_KEY = "test-key";
    expect(isCopilotConnected()).toBe(true);
  });

  it("the not-connected response is HTTP 503 with error 'not_connected'", async () => {
    const response = notConnectedResponse();
    expect(response.status).toBe(503);
    const payload = (await response.json()) as typeof NOT_CONNECTED_PAYLOAD;
    expect(payload.ok).toBe(false);
    expect(payload.error).toBe("not_connected");
    expect(payload.message).toMatch(/not connected yet/);
    // And it contains no reply text at all — no fake assistant message.
    expect("reply" in payload).toBe(false);
  });
});

/**
 * Provider failures must carry the real cause (status + Gemini's
 * own message) so the route can tell the user what went wrong,
 * and a key pasted with surrounding whitespace must still work.
 */
describe("generateContent — provider errors", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  function okResponse(text: string) {
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }

  it("sends the key trimmed — a pasted key with spaces still works", async () => {
    process.env.GEMINI_API_KEY = "  test-key-with-spaces  ";
    let sentKey: string | undefined;
    globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string> | undefined;
      sentKey = headers?.["x-goog-api-key"];
      return okResponse("4 Ω");
    });
    const reply = await generateContent({ systemPrompt: "x", contents: [] });
    expect(reply.text).toBe("4 Ω");
    expect(sentKey).toBe("test-key-with-spaces");
  });

  it("a rejected key throws a GeminiProviderError with the status and Gemini's message", async () => {
    process.env.GEMINI_API_KEY = "bad-key";
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ error: { message: "API key not valid. Please pass a valid API key." } }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    let caught: unknown;
    try {
      await generateContent({ systemPrompt: "x", contents: [] });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(GeminiProviderError);
    expect((caught as GeminiProviderError).status).toBe(400);
    expect((caught as Error).message).toContain("API key not valid");
  });

  it("returns the model's raw parts verbatim, with a part-level thoughtSignature kept as a sibling of functionCall", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: "Let me open that calculator." },
                  {
                    functionCall: {
                      name: "open_calculator",
                      args: { calculator: "ohms-law" },
                    },
                    // Part-level field — NOT inside functionCall.
                    thoughtSignature: "EiYqA1...",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    const reply = await generateContent({ systemPrompt: "x", contents: [] });
    expect(reply.functionCalls).toEqual([
      { name: "open_calculator", args: { calculator: "ohms-law" } },
    ]);
    // The tool round replays these parts exactly as returned, so the
    // signature survives (commit f32d6950 read it from inside
    // functionCall, where it never is, and the 400 kept happening).
    expect(reply.modelParts).toEqual([
      { text: "Let me open that calculator." },
      {
        functionCall: { name: "open_calculator", args: { calculator: "ohms-law" } },
        thoughtSignature: "EiYqA1...",
      },
    ]);
  });

  it("returns the raw parts verbatim when Gemini sends no signature", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: "calculate", args: {} } }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    const reply = await generateContent({ systemPrompt: "x", contents: [] });
    expect(reply.functionCalls).toEqual([{ name: "calculate", args: {} }]);
    expect(reply.modelParts).toEqual([{ functionCall: { name: "calculate", args: {} } }]);
  });
});
