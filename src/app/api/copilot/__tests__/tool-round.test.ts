import { describe, expect, it } from "vitest";
import { appendToolRound, copilotProviderMessage } from "@/app/api/copilot/route";
import type { GeminiContent } from "@/lib/ai/gemini";

/**
 * Regression test for the 30 Nov 2026 QA failure: every tool-using
 * Copilot reply failed with Gemini HTTP 400 "Role 'function' is
 * not supported. Please use a valid role: user, model." The route
 * sent function results with role "function"; Gemini's
 * generateContent only accepts "user" and "model", so function
 * responses must travel as a "user"-role message.
 */
describe("appendToolRound", () => {
  it("sends function results as a user-role message, never role 'function'", () => {
    const contents: GeminiContent[] = [
      { role: "user", parts: [{ text: "A 12 V battery drives 3 A. What is R?" }] },
    ];
    appendToolRound(
      contents,
      [{ functionCall: { name: "calculate", args: { calculator: "ohms-law", inputs: { voltage: 12, current: 3 } } } }],
      [{ name: "calculate", ok: true, result: { value: 4, unit: "Ω" } }]
    );

    expect(contents).toHaveLength(3);
    // The model's own reply part, verbatim.
    expect(contents[1].role).toBe("model");
    expect(contents[1].parts[0]).toEqual({
      functionCall: {
        name: "calculate",
        args: { calculator: "ohms-law", inputs: { voltage: 12, current: 3 } },
      },
    });
    // The results — role "user", carrying the functionResponse.
    expect(contents[2].role).toBe("user");
    expect(contents[2].parts[0]).toEqual({
      functionResponse: {
        name: "calculate",
        response: { result: { value: 4, unit: "Ω" } },
      },
    });
    // No message anywhere uses the rejected role.
    expect(contents.every((c) => c.role === "user" || c.role === "model")).toBe(true);
  });

  it("carries a failed tool call as an error, still under role 'user'", () => {
    const contents: GeminiContent[] = [
      { role: "user", parts: [{ text: "Bad inputs" }] },
    ];
    appendToolRound(
      contents,
      [{ functionCall: { name: "calculate", args: {} } }],
      [{ name: "calculate", ok: false, result: null, error: "Resistance must be greater than 0." }]
    );
    expect(contents[2].role).toBe("user");
    expect(contents[2].parts[0]).toEqual({
      functionResponse: {
        name: "calculate",
        response: { error: "Resistance must be greater than 0." },
      },
    });
  });

  it("replays the model's parts verbatim, with thoughtSignature as a sibling of functionCall (1 Dec 2026: Gemini 400 without it)", () => {
    const contents: GeminiContent[] = [
      { role: "user", parts: [{ text: "Explain Ohm's Law." }] },
    ];
    appendToolRound(
      contents,
      [
        {
          functionCall: { name: "open_calculator", args: { calculator: "ohms-law" } },
          thoughtSignature: "EiYqA1...",
        },
      ],
      [{ name: "open_calculator", ok: true, result: { opened: true } }]
    );
    // The signature must ride as a part-level sibling, exactly as
    // Gemini returned it — the f32d6950 attempt put it inside
    // functionCall, where Gemini never looks, so the 400 persisted.
    expect(contents[1].parts[0]).toEqual({
      functionCall: {
        name: "open_calculator",
        args: { calculator: "ohms-law" },
      },
      thoughtSignature: "EiYqA1...",
    });
  });
});

/**
 * The user-facing message must name the real cause. On 30 Nov 2026
 * every Copilot reply failed with Gemini HTTP 503 ("This model is
 * currently experiencing high demand") and users only saw the
 * generic "could not be reached" banner — the same class of
 * misdirection as the earlier "key rejected" message for a 400.
 */
describe("copilotProviderMessage", () => {
  it("names overload for a 503", () => {
    expect(
      copilotProviderMessage(
        503,
        "Gemini request failed with HTTP 503: This model is currently experiencing high demand."
      )
    ).toBe("Gemini is experiencing high demand right now. Please try again in a little while.");
  });

  it("still names the key only when the detail mentions the API key", () => {
    expect(copilotProviderMessage(400, "API key not valid. Please pass a valid API key.")).toContain(
      "Gemini rejected the API key"
    );
    expect(copilotProviderMessage(400, "Role 'function' is not supported.")).toBe(
      "The AI service could not be reached. Please try again."
    );
  });

  it("names quota for 429 and a missing model for 404", () => {
    expect(copilotProviderMessage(429, "Resource exhausted.")).toContain("free limit was reached");
    expect(copilotProviderMessage(404, "Model not found.")).toContain("could not find the model");
  });

  it("names a thought_signature 400 honestly instead of the generic banner", () => {
    expect(
      copilotProviderMessage(
        400,
        "Gemini request failed with HTTP 400: Function call is missing a thought_signature in functionCall parts."
      )
    ).toBe("The AI service couldn't process this request. Please try again.");
  });
});

/**
 * Groq provider messages (migration, 1 Dec 2026): the same helper,
 * with the provider named and the right key env var cited.
 */
describe("copilotProviderMessage — groq", () => {
  it("names Groq and GROQ_API_KEY for a rejected key", () => {
    expect(
      copilotProviderMessage(
        401,
        "Groq request failed with HTTP 401: the Groq API key was rejected. Check that GROQ_API_KEY is set correctly.",
        "groq"
      )
    ).toContain("Groq rejected the API key");
    expect(
      copilotProviderMessage(
        401,
        "Groq request failed with HTTP 401: the Groq API key was rejected. Check that GROQ_API_KEY is set correctly.",
        "groq"
      )
    ).toContain("GROQ_API_KEY");
  });

  it("names Groq for quota, missing model and overload", () => {
    expect(copilotProviderMessage(429, "Rate limit reached.", "groq")).toBe(
      "Groq's free limit was reached for now. Please wait a little and try again."
    );
    expect(copilotProviderMessage(404, "Model not found.", "groq")).toBe(
      "Groq could not find the model. Please try again."
    );
    expect(copilotProviderMessage(503, "Service unavailable.", "groq")).toBe(
      "Groq is experiencing high demand right now. Please try again in a little while."
    );
  });

  it("names a malformed provider response honestly", () => {
    expect(
      copilotProviderMessage(502, "Malformed response from Groq: no choices in the response.", "groq")
    ).toBe("The AI service returned a response that could not be understood. Please try again.");
  });

  it("defaults to the Gemini wording when no provider is given", () => {
    expect(copilotProviderMessage(429, "Resource exhausted.")).toContain("Gemini's free limit");
  });
});
