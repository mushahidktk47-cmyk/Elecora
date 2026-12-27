import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/copilot/route";

/**
 * Feature-flag gate on POST /api/copilot (27 Dec 2026).
 *
 * While the AI Copilot is disabled the route must 404 before auth,
 * body parsing, any database write or provider call — a disabled
 * Copilot costs nothing. The enabled case sends an invalid JSON
 * body, which the route rejects with 400 before auth/DB/provider,
 * proving the gate opens without needing a live provider.
 */
describe("POST /api/copilot feature flag", () => {
  const original = process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED;
    else process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = original;
  });

  function postRequest(body: string): Request {
    return new Request("http://localhost/api/copilot", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
  }

  it("returns 404 while disabled, even for a well-formed request", async () => {
    const response = await POST(
      postRequest(JSON.stringify({ mode: "tutor", message: "What is Ohm's law?" }))
    );
    expect(response.status).toBe(404);
    const json = (await response.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toBe("not_found");
  });

  it('returns 404 when the flag is "false"', async () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "false";
    const response = await POST(postRequest("not json"));
    expect(response.status).toBe(404);
  });

  it("passes the gate when enabled (invalid body is then a 400, not a 404)", async () => {
    process.env.NEXT_PUBLIC_AI_COPILOT_ENABLED = "true";
    const response = await POST(postRequest("not json"));
    expect(response.status).toBe(400);
  });
});
