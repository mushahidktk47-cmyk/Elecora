/**
 * Provider resolution tests (Groq migration, 1 Dec 2026).
 *
 * Exactly one provider serves a request, chosen by AI_PROVIDER:
 * "groq" by default, "gemini" for rollback. A missing key for the
 * selected provider is an honest not_connected error — never a
 * silent fall back to the other provider.
 */
import { describe, expect, it, afterEach } from "vitest";
import {
  createProviderSession,
  isCopilotConnected,
  notConnectedPayload,
  resolveProviderId,
} from "@/lib/ai/providers";

describe("resolveProviderId", () => {
  const original = process.env.AI_PROVIDER;

  afterEach(() => {
    if (original === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = original;
  });

  it("defaults to groq when AI_PROVIDER is unset", () => {
    delete process.env.AI_PROVIDER;
    expect(resolveProviderId()).toBe("groq");
  });

  it("selects gemini only for AI_PROVIDER=gemini", () => {
    process.env.AI_PROVIDER = "gemini";
    expect(resolveProviderId()).toBe("gemini");
  });

  it("treats any other value as groq (safe default)", () => {
    process.env.AI_PROVIDER = "openai";
    expect(resolveProviderId()).toBe("groq");
  });
});

describe("isCopilotConnected — provider-aware", () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalGroqKey = process.env.GROQ_API_KEY;
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroqKey;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
  });

  it("groq selected: connected only with a Groq key, even if a Gemini key exists", () => {
    process.env.AI_PROVIDER = "groq";
    process.env.GEMINI_API_KEY = "gemini-key";
    delete process.env.GROQ_API_KEY;
    expect(isCopilotConnected()).toBe(false);
    process.env.GROQ_API_KEY = "groq-key";
    expect(isCopilotConnected()).toBe(true);
  });

  it("gemini selected: connected only with a Gemini key, even if a Groq key exists", () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GROQ_API_KEY = "groq-key";
    delete process.env.GEMINI_API_KEY;
    expect(isCopilotConnected()).toBe(false);
    process.env.GEMINI_API_KEY = "gemini-key";
    expect(isCopilotConnected()).toBe(true);
  });
});

describe("notConnectedPayload — names the selected provider", () => {
  const originalProvider = process.env.AI_PROVIDER;

  afterEach(() => {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
  });

  it("groq payload mentions Groq", () => {
    process.env.AI_PROVIDER = "groq";
    const payload = notConnectedPayload();
    expect(payload.error).toBe("not_connected");
    expect(payload.message).toMatch(/Groq/);
  });

  it("gemini payload mentions Gemini", () => {
    process.env.AI_PROVIDER = "gemini";
    const payload = notConnectedPayload();
    expect(payload.error).toBe("not_connected");
    expect(payload.message).toMatch(/Gemini/);
  });
});

describe("createProviderSession — one provider per request", () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalGroqKey = process.env.GROQ_API_KEY;
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroqKey;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
  });

  it("creates a groq session by default and a gemini session on rollback", () => {
    process.env.GROQ_API_KEY = "groq-key";
    process.env.GEMINI_API_KEY = "gemini-key";
    delete process.env.AI_PROVIDER;
    expect(createProviderSession("prompt", [], "hi").provider).toBe("groq");
    process.env.AI_PROVIDER = "gemini";
    expect(createProviderSession("prompt", [], "hi").provider).toBe("gemini");
  });
});
