import { describe, expect, it, afterEach } from "vitest";
import {
  isCopilotConnected,
  notConnectedResponse,
  NOT_CONNECTED_PAYLOAD,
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
