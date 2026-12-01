/**
 * Tests for AI usage accounting (P0-3, 1 Dec 2026).
 *
 * Two levels:
 * 1. Pure helpers — Groq/Gemini usage mapping, failure status,
 *    environment resolution, error truncation.
 * 2. Real call counts — the actual provider sessions, driven
 *    through the real turn loop with a capturing fake logger and
 *    a mocked fetch, asserting the recorded rows EQUAL the HTTP
 *    attempts actually made (plain = 1, calculator-assisted = 2,
 *    a retried call = one row per attempt, a failed call = error
 *    rows). No fixed numbers are assumed: the fetch mock counts
 *    the attempts, and the test compares the two counts.
 *
 * No network, no keys, no Supabase: every test runs offline.
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import {
  createSupabaseUsageLogger,
  isUsageMissing,
  mapGeminiUsageMetadata,
  mapGroqUsage,
  resolveUsageEnvironment,
  statusForProviderFailure,
  truncateError,
  type UsageLogEntry,
  type UsageLogger,
} from "@/lib/ai/usage-logging";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createGroqSession } from "@/lib/ai/providers/groq";
import { createGeminiSession } from "@/lib/ai/gemini";
import { runProviderTurn } from "@/lib/ai/turn";
import { ProviderError } from "@/lib/ai/providers/types";

const ORIGINAL_GROQ_KEY = process.env.GROQ_API_KEY;
const ORIGINAL_GEMINI_KEY = process.env.GEMINI_API_KEY;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (ORIGINAL_GROQ_KEY === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = ORIGINAL_GROQ_KEY;
  if (ORIGINAL_GEMINI_KEY === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = ORIGINAL_GEMINI_KEY;
});

/** A logger that captures every entry instead of writing to Supabase. */
function capturingLogger() {
  const entries: UsageLogEntry[] = [];
  const logger: UsageLogger = {
    async log(entry: UsageLogEntry) {
      entries.push(entry);
      return { ok: true };
    },
  };
  return { entries, logger };
}

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** A Groq chat-completions 200 body, with optional usage and tool calls. */
function groqBody(options: {
  content?: string | null;
  toolCalls?: { id: string; name: string; arguments: string }[];
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | null;
}) {
  return {
    choices: [
      {
        message: {
          role: "assistant",
          content: options.content ?? null,
          ...(options.toolCalls
            ? {
                tool_calls: options.toolCalls.map((tc) => ({
                  id: tc.id,
                  type: "function",
                  function: { name: tc.name, arguments: tc.arguments },
                })),
              }
            : {}),
        },
        finish_reason: options.toolCalls ? "tool_calls" : "stop",
      },
    ],
    ...(options.usage === undefined
      ? { usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } }
      : options.usage === null
        ? {}
        : { usage: options.usage }),
  };
}

describe("mapGroqUsage", () => {
  it("maps prompt/completion/total tokens from a Groq usage object", () => {
    expect(
      mapGroqUsage({ usage: { prompt_tokens: 800, completion_tokens: 600, total_tokens: 1400 } })
    ).toEqual({ inputTokens: 800, outputTokens: 600, totalTokens: 1400 });
  });

  it("returns null when the body carries no usage object", () => {
    expect(mapGroqUsage({ choices: [] })).toBeNull();
    expect(mapGroqUsage(null)).toBeNull();
    expect(mapGroqUsage({ usage: "not-an-object" })).toBeNull();
  });

  it("keeps usable fields and nulls unusable ones", () => {
    expect(
      mapGroqUsage({
        usage: { prompt_tokens: 10, completion_tokens: "fifty", total_tokens: -1 },
      })
    ).toEqual({ inputTokens: 10, outputTokens: null, totalTokens: null });
  });
});

describe("mapGeminiUsageMetadata", () => {
  it("maps prompt/candidates/total token counts", () => {
    expect(
      mapGeminiUsageMetadata({
        usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 80, totalTokenCount: 200 },
      })
    ).toEqual({ inputTokens: 120, outputTokens: 80, totalTokens: 200 });
  });

  it("returns null when the response carries no usageMetadata", () => {
    expect(mapGeminiUsageMetadata({ candidates: [] })).toBeNull();
    expect(mapGeminiUsageMetadata(null)).toBeNull();
  });

  it("nulls unusable fields", () => {
    expect(
      mapGeminiUsageMetadata({
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1.5, totalTokenCount: 6 },
      })
    ).toEqual({ inputTokens: 5, outputTokens: null, totalTokens: 6 });
  });
});

describe("isUsageMissing", () => {
  it("is true for a null mapping or any null count", () => {
    expect(isUsageMissing(null)).toBe(true);
    expect(
      isUsageMissing({ inputTokens: 1, outputTokens: null, totalTokens: 1 })
    ).toBe(true);
    expect(
      isUsageMissing({ inputTokens: 1, outputTokens: 2, totalTokens: 3 })
    ).toBe(false);
  });
});

describe("statusForProviderFailure", () => {
  it("classifies aborts as timeout, 429 as rate_limited, the rest as error", () => {
    expect(statusForProviderFailure(null, true)).toBe("timeout");
    expect(statusForProviderFailure(429, false)).toBe("rate_limited");
    expect(statusForProviderFailure(500, false)).toBe("error");
    expect(statusForProviderFailure(401, false)).toBe("error");
    expect(statusForProviderFailure(null, false)).toBe("error");
  });
});

describe("resolveUsageEnvironment", () => {
  it("prefers VERCEL_ENV when it names a known environment", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(resolveUsageEnvironment()).toBe("preview");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(resolveUsageEnvironment()).toBe("production");
    vi.stubEnv("VERCEL_ENV", "development");
    expect(resolveUsageEnvironment()).toBe("development");
  });

  it("falls back to NODE_ENV, treating non-production as development", () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(resolveUsageEnvironment()).toBe("production");
    vi.stubEnv("NODE_ENV", "test");
    expect(resolveUsageEnvironment()).toBe("development");
  });

  it("treats an unknown VERCEL_ENV value as unset", () => {
    vi.stubEnv("VERCEL_ENV", "staging");
    vi.stubEnv("NODE_ENV", "test");
    expect(resolveUsageEnvironment()).toBe("development");
  });
});

describe("truncateError", () => {
  it("returns null for empty input and caps long messages at 200 chars", () => {
    expect(truncateError(undefined)).toBeNull();
    expect(truncateError("   ")).toBeNull();
    expect(truncateError("short")).toBe("short");
    expect(truncateError("a".repeat(300))).toHaveLength(200);
    expect(truncateError("a".repeat(300))?.endsWith("...")).toBe(true);
    expect(truncateError("line one\nline two")).toBe("line one line two");
  });
});

describe("createSupabaseUsageLogger", () => {
  function fakeSupabase(
    insertImpl: (row: Record<string, unknown>) => Promise<{ error: { message: string } | null }>
  ): SupabaseClient {
    return {
      from: () => ({ insert: insertImpl }),
    } as unknown as SupabaseClient;
  }

  const entry: UsageLogEntry = {
    userId: "user-1",
    turnId: "turn-1",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    environment: "preview",
    inputTokens: 100,
    outputTokens: 50,
    totalTokens: 150,
    durationMs: 812,
    status: "success",
    httpStatus: 200,
    roundNo: 1,
    attemptNo: 1,
    usageMissing: false,
    error: null,
  };

  it("inserts exactly the accounting columns — no prompt or response text", async () => {
    const inserted: { table: string; row: Record<string, unknown> }[] = [];
    const client = {
      from: (table: string) => ({
        insert: async (row: Record<string, unknown>) => {
          inserted.push({ table, row });
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient;
    const logger = createSupabaseUsageLogger(client);
    await expect(logger.log(entry)).resolves.toEqual({ ok: true });
    expect(inserted).toHaveLength(1);
    expect(inserted[0].table).toBe("ai_provider_usage");
    // The exact column set is the proof: nothing else (no prompt,
    // no response text, no message content) may be stored.
    expect(Object.keys(inserted[0].row).sort()).toEqual(
      [
        "attempt_no",
        "duration_ms",
        "environment",
        "error",
        "http_status",
        "input_tokens",
        "model",
        "output_tokens",
        "provider",
        "round_no",
        "status",
        "total_tokens",
        "turn_id",
        "usage_missing",
        "user_id",
      ].sort()
    );
    expect(inserted[0].row).toMatchObject({
      user_id: "user-1",
      turn_id: "turn-1",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      environment: "preview",
      input_tokens: 100,
      output_tokens: 50,
      total_tokens: 150,
      duration_ms: 812,
      status: "success",
      http_status: 200,
      round_no: 1,
      attempt_no: 1,
      usage_missing: false,
      error: null,
    });
  });

  it("returns { ok: false } and logs (never throws) when the insert is rejected", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = fakeSupabase(async () => ({
      error: { message: 'relation "ai_provider_usage" does not exist' },
    }));
    const logger = createSupabaseUsageLogger(client);
    await expect(logger.log(entry)).resolves.toEqual({ ok: false });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("AI usage logging failed")
    );
  });

  it("returns { ok: false } and logs (never throws) when the insert itself throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = {
      from: () => ({
        insert: async () => {
          throw new Error("network down");
        },
      }),
    } as unknown as SupabaseClient;
    const logger = createSupabaseUsageLogger(client);
    await expect(logger.log(entry)).resolves.toEqual({ ok: false });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("AI usage logging failed")
    );
  });
});

describe("Groq session logging through the real turn loop", () => {
  function groqSessionWithLogging() {
    process.env.GROQ_API_KEY = "test-key";
    const { entries, logger } = capturingLogger();
    const session = createGroqSession("You are Elecora.", [], "What is 12V / 3A?", {
      logger,
      userId: "user-1",
      turnId: "turn-1",
      environment: "preview",
    });
    return { session, entries };
  }

  it("plain question: exactly 1 row for the 1 call actually made", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(groqBody({ content: "The resistance is 4 Ω." }))
    );
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = groqSessionWithLogging();
    const result = await runProviderTurn(session);
    expect(result.text).toContain("4 Ω");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(1);
    expect(entries).toHaveLength(fetchMock.mock.calls.length);
    expect(entries[0]).toMatchObject({
      userId: "user-1",
      turnId: "turn-1",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      environment: "preview",
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      status: "success",
      httpStatus: 200,
      roundNo: 1,
      attemptNo: 1,
      usageMissing: false,
      error: null,
    });
    expect(entries[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it("calculator-assisted question: exactly 2 rows (one per round)", async () => {
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return jsonResponse(
          groqBody({
            content: null,
            toolCalls: [
              {
                id: "call-1",
                name: "calculate",
                arguments: JSON.stringify({
                  slug: "ohms-law",
                  inputs: { voltage: 12, current: 3 },
                }),
              },
            ],
            usage: { prompt_tokens: 200, completion_tokens: 40, total_tokens: 240 },
          })
        );
      }
      return jsonResponse(
        groqBody({
          content: "The resistance is 4 Ω.",
          usage: { prompt_tokens: 260, completion_tokens: 30, total_tokens: 290 },
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = groqSessionWithLogging();
    const result = await runProviderTurn(session);
    expect(result.text).toContain("4 Ω");
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(entries).toHaveLength(2);
    expect(entries).toHaveLength(fetchMock.mock.calls.length);
    expect(entries[0]).toMatchObject({
      roundNo: 1,
      attemptNo: 1,
      status: "success",
      inputTokens: 200,
      totalTokens: 240,
    });
    expect(entries[1]).toMatchObject({
      roundNo: 2,
      attemptNo: 1,
      status: "success",
      inputTokens: 260,
      totalTokens: 290,
    });
    // Every row in the turn shares the turn id.
    expect(new Set(entries.map((e) => e.turnId)).size).toBe(1);
  });

  it("retried call: one row per attempt (429 then success)", async () => {
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return jsonResponse({ error: { message: "Rate limit exceeded." } }, 429, {
          "retry-after": "0",
        });
      }
      return jsonResponse(groqBody({ content: "The resistance is 4 Ω." }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = groqSessionWithLogging();
    const result = await runProviderTurn(session);
    expect(result.text).toContain("4 Ω");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(entries).toHaveLength(2);
    expect(entries).toHaveLength(fetchMock.mock.calls.length);
    expect(entries[0]).toMatchObject({
      roundNo: 1,
      attemptNo: 1,
      status: "rate_limited",
      httpStatus: 429,
      usageMissing: true,
      inputTokens: null,
      error: "Rate limit exceeded.",
    });
    expect(entries[1]).toMatchObject({
      roundNo: 1,
      attemptNo: 2,
      status: "success",
      httpStatus: 200,
      usageMissing: false,
      inputTokens: 100,
    });
  });

  it("failed call: one error row per attempt, and the turn still throws", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { message: "Internal error." } }, 500, { "retry-after": "0" })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = groqSessionWithLogging();
    await expect(runProviderTurn(session)).rejects.toThrow(ProviderError);
    // 1 initial attempt + 2 retries = 3 HTTP calls, 3 rows.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(entries).toHaveLength(3);
    expect(entries).toHaveLength(fetchMock.mock.calls.length);
    expect(entries.map((e) => e.attemptNo)).toEqual([1, 2, 3]);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        roundNo: 1,
        status: "error",
        httpStatus: 500,
        usageMissing: true,
        inputTokens: null,
        error: "Internal error.",
      });
    }
  });

  it("missing usage: the call is still recorded, with null counts and usage_missing", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(groqBody({ content: "Hello.", usage: null }))
    );
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = groqSessionWithLogging();
    const result = await runProviderTurn(session);
    expect(result.text).toBe("Hello.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      status: "success",
      httpStatus: 200,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      usageMissing: true,
    });
  });
});

describe("Gemini session logging", () => {
  function geminiResponse(options: {
    parts: unknown[];
    usageMetadata?: { promptTokenCount: number; candidatesTokenCount: number; totalTokenCount: number } | null;
  }) {
    return jsonResponse({
      candidates: [{ content: { parts: options.parts } }],
      ...(options.usageMetadata === undefined
        ? { usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 80, totalTokenCount: 200 } }
        : options.usageMetadata === null
          ? {}
          : { usageMetadata: options.usageMetadata }),
    });
  }

  function geminiSessionWithLogging() {
    process.env.GEMINI_API_KEY = "test-key";
    const { entries, logger } = capturingLogger();
    const session = createGeminiSession("You are Elecora.", [], "Explain Ohm's Law.", {
      logger,
      userId: "user-2",
      turnId: "turn-2",
      environment: "development",
    });
    return { session, entries };
  }

  it("records the call with the mapped usageMetadata counts", async () => {
    const fetchMock = vi.fn(async () =>
      geminiResponse({ parts: [{ text: "Ohm's Law: V = I × R." }] })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = geminiSessionWithLogging();
    const reply = await session.complete();
    expect(reply.text).toContain("Ohm's Law");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      userId: "user-2",
      turnId: "turn-2",
      provider: "gemini",
      model: "gemini-3.5-flash",
      environment: "development",
      inputTokens: 120,
      outputTokens: 80,
      totalTokens: 200,
      status: "success",
      httpStatus: 200,
      roundNo: 1,
      attemptNo: 1,
      usageMissing: false,
      error: null,
    });
  });

  it("missing usageMetadata: still recorded, with null counts and usage_missing", async () => {
    const fetchMock = vi.fn(async () =>
      geminiResponse({ parts: [{ text: "Hi." }], usageMetadata: null })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = geminiSessionWithLogging();
    await session.complete();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      status: "success",
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      usageMissing: true,
    });
  });

  it("429 error: one rate_limited row, and the call still throws", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { message: "Quota exceeded." } }, 429)
    );
    vi.stubGlobal("fetch", fetchMock);
    const { session, entries } = geminiSessionWithLogging();
    await expect(session.complete()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      status: "rate_limited",
      httpStatus: 429,
      usageMissing: true,
      error: expect.stringContaining("429"),
    });
  });
});
