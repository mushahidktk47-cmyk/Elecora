import { describe, expect, it, afterEach, vi } from "vitest";
import {
  createGroqSession,
  isGroqConfigured,
  GROQ_ENDPOINT,
} from "@/lib/ai/providers/groq";
import { ProviderError, ProviderTimeoutError } from "@/lib/ai/providers/types";
import { copilotToolSchemas, copilotToolDeclarations } from "@/lib/ai/tools";

/**
 * Groq provider unit tests. Every test mocks global fetch with
 * vi.stubGlobal — no real API key is ever used and no request
 * leaves the process. Follows the established mock pattern from
 * src/lib/ai/__tests__/gemini.test.ts (Response objects built
 * from JSON bodies).
 */

const ORIGINAL_KEY = process.env.GROQ_API_KEY;
const ORIGINAL_MODEL = process.env.GROQ_MODEL;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  if (ORIGINAL_KEY === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = ORIGINAL_KEY;
  if (ORIGINAL_MODEL === undefined) delete process.env.GROQ_MODEL;
  else process.env.GROQ_MODEL = ORIGINAL_MODEL;
});

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** A Groq chat-completions body whose message carries text and/or tool calls. */
function chatResponse(options: {
  content?: string | null;
  toolCalls?: { id: string; name: string; arguments: string }[];
  finishReason?: string | null;
}) {
  return jsonResponse({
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
        finish_reason: options.finishReason ?? "stop",
      },
    ],
  });
}

function session() {
  process.env.GROQ_API_KEY = "test-key";
  return createGroqSession("You are Elecora.", [], "What is 12V / 3A?");
}

describe("complete — ordinary replies", () => {
  it("returns trimmed reply text with no tool calls", async () => {
    const fetchMock = vi.fn(async () => chatResponse({ content: "  4 Ω  " }));
    vi.stubGlobal("fetch", fetchMock);
    const reply = await session().complete();
    expect(reply.text).toBe("4 Ω");
    expect(reply.toolCalls).toEqual([]);
    expect(reply.finishReason).toBe("stop");
  });

  it("sends one POST to the Groq endpoint with the key, model, tools and temperature 0.3", async () => {
    const fetchMock = vi.fn(async () => chatResponse({ content: "hi" }));
    vi.stubGlobal("fetch", fetchMock);
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";
    await session().complete();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(GROQ_ENDPOINT);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.model).toBe("openai/gpt-oss-120b");
    expect(body.temperature).toBe(0.3);
    expect(body.tool_choice).toBe("auto");
    expect(body.tools).toEqual(copilotToolSchemas);
    expect(body.messages).toEqual([
      { role: "system", content: "You are Elecora." },
      { role: "user", content: "What is 12V / 3A?" },
    ]);
  });

  it("includes history messages between system and the current user message", async () => {
    const fetchMock = vi.fn(async () => chatResponse({ content: "hi" }));
    vi.stubGlobal("fetch", fetchMock);
    process.env.GROQ_API_KEY = "test-key";
    const s = createGroqSession("sys", [{ role: "user", content: "first" }], "second");
    await s.complete();
    const firstCall = fetchMock.mock.calls[0] as unknown as [unknown, RequestInit];
    const body = JSON.parse(firstCall[1].body as string) as Record<string, unknown>;
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "first" },
      { role: "user", content: "second" },
    ]);
  });
});

describe("complete — tool calls", () => {
  it("empty content + valid tool_calls is NOT an empty response: toolCalls are returned, text is ''", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        chatResponse({
          content: null,
          finishReason: "tool_calls",
          toolCalls: [
            {
              id: "call_1",
              name: "calculate",
              arguments: JSON.stringify({ slug: "ohms-law", inputs: { voltage: 12, current: 3 } }),
            },
          ],
        })
      )
    );
    const reply = await session().complete();
    expect(reply.text).toBe("");
    expect(reply.finishReason).toBe("tool_calls");
    expect(reply.toolCalls).toEqual([
      {
        id: "call_1",
        name: "calculate",
        args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } },
      },
    ]);
  });

  it("malformed arguments JSON gives args null + argsParseError and never throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        chatResponse({
          content: null,
          finishReason: "tool_calls",
          toolCalls: [{ id: "call_bad", name: "calculate", arguments: "{not json" }],
        })
      )
    );
    const reply = await session().complete();
    expect(reply.toolCalls).toHaveLength(1);
    expect(reply.toolCalls[0].args).toBeNull();
    expect(reply.toolCalls[0].argsParseError).toBe(
      "The model's tool call arguments were not valid JSON."
    );
  });

  it("returns multiple tool calls in one response, in order", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        chatResponse({
          content: null,
          finishReason: "tool_calls",
          toolCalls: [
            { id: "call_a", name: "open_calculator", arguments: JSON.stringify({ slug: "ohms-law" }) },
            { id: "call_b", name: "find_lesson", arguments: JSON.stringify({ query: "capacitor" }) },
            { id: "call_c", name: "calculate", arguments: JSON.stringify({ slug: "power" }) },
          ],
        })
      )
    );
    const reply = await session().complete();
    expect(reply.toolCalls.map((tc) => tc.id)).toEqual(["call_a", "call_b", "call_c"]);
    expect(reply.toolCalls.map((tc) => tc.name)).toEqual([
      "open_calculator",
      "find_lesson",
      "calculate",
    ]);
    expect(reply.toolCalls[1].args).toEqual({ query: "capacitor" });
  });

  it("does not filter unknown tool names here — the turn loop's executor rejects them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        chatResponse({
          content: null,
          finishReason: "tool_calls",
          toolCalls: [{ id: "call_x", name: "invent_number", arguments: "{}" }],
        })
      )
    );
    const reply = await session().complete();
    expect(reply.toolCalls).toEqual([{ id: "call_x", name: "invent_number", args: {} }]);
  });
});

describe("appendToolResults", () => {
  it("pushes the complete assistant message (tool_calls, content null when text was empty) then tool messages with matching ids in order", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(init?.body as string) as Record<string, unknown>);
      // First call: model asks for two tools. Second call: final text.
      return bodies.length === 1
        ? chatResponse({
            content: null,
            finishReason: "tool_calls",
            toolCalls: [
              { id: "call_1", name: "calculate", arguments: JSON.stringify({ slug: "ohms-law" }) },
              { id: "call_2", name: "open_calculator", arguments: JSON.stringify({ slug: "ohms-law" }) },
            ],
          })
        : chatResponse({ content: "4 Ω" });
    });
    vi.stubGlobal("fetch", fetchMock);

    const s = session();
    const reply = await s.complete();
    s.appendToolResults(reply, [
      { name: "calculate", ok: true, result: { value: 4, unit: "Ω" } },
      { name: "open_calculator", ok: false, result: null, error: "Unknown calculator slug." },
    ]);
    const finalReply = await s.complete();
    expect(finalReply.text).toBe("4 Ω");

    const messages = bodies[1].messages as Record<string, unknown>[];
    expect(messages).toHaveLength(5);
    // The assistant message is replayed complete: content null
    // (the text was empty) with the full tool_calls array.
    expect(messages[2]).toEqual({
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "calculate", arguments: JSON.stringify({ slug: "ohms-law" }) },
        },
        {
          id: "call_2",
          type: "function",
          function: { name: "open_calculator", arguments: JSON.stringify({ slug: "ohms-law" }) },
        },
      ],
    });
    // One tool message per outcome, ids matching in order.
    expect(messages[3]).toEqual({
      role: "tool",
      tool_call_id: "call_1",
      content: JSON.stringify({ result: { value: 4, unit: "Ω" } }),
    });
    expect(messages[4]).toEqual({
      role: "tool",
      tool_call_id: "call_2",
      content: JSON.stringify({ error: "Unknown calculator slug." }),
    });
  });

  it("throws a plain Error when called without a preceding complete()", () => {
    const s = session();
    expect(() =>
      s.appendToolResults({ text: "", toolCalls: [], finishReason: null }, [])
    ).toThrow(/without a preceding complete/);
  });
});

describe("complete — HTTP errors and retries", () => {
  it("401 throws ProviderError status 401 mentioning the key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          jsonResponse({ error: { message: "Incorrect API key provided." } }, 401)
      )
    );
    let caught: unknown;
    try {
      await session().complete();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(401);
    expect((caught as Error).message).toMatch(/401/);
    expect((caught as Error).message).toMatch(/key/i);
    expect((caught as Error).message).toContain("Incorrect API key provided.");
  });

  it("429 throws ProviderError 429 with retryAfterSeconds from the header", async () => {
    const fetchMock = vi.fn(
      async () => jsonResponse({ error: { message: "Rate limit exceeded." } }, 429, { "Retry-After": "1" })
    );
    vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try {
      await session().complete();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(429);
    expect((caught as ProviderError).retryAfterSeconds).toBe(1);
    // 429 is retryable: 3 attempts total, ~2 s of Retry-After waits.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("503 throws ProviderError 503", async () => {
    const fetchMock = vi.fn(
      async () =>
        jsonResponse({ error: { message: "Service unavailable." } }, 503, { "Retry-After": "0" })
    );
    vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try {
      await session().complete();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(503);
    expect((caught as Error).message).toContain("Service unavailable.");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("a 429 followed by success retries once and returns the reply (fetch called twice)", async () => {
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return jsonResponse({ error: { message: "Slow down." } }, 429, { "Retry-After": "0" });
      }
      return chatResponse({ content: "4 Ω" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const reply = await session().complete();
    expect(reply.text).toBe("4 Ω");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a network error followed by success retries once", async () => {
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) throw new TypeError("fetch failed");
      return chatResponse({ content: "4 Ω" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const reply = await session().complete();
    expect(reply.text).toBe("4 Ω");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a 400 is NOT retried (fetch called once) and throws ProviderError 400", async () => {
    const fetchMock = vi.fn(
      async () => jsonResponse({ error: { message: "Bad request." } }, 400)
    );
    vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try {
      await session().complete();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a non-JSON error body reports the status only", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Bad Request", { status: 400 }))
    );
    let caught: unknown;
    try {
      await session().complete();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect((caught as ProviderError).status).toBe(400);
    expect((caught as Error).message).toBe("Groq request failed with HTTP 400");
  });
});

describe("complete — abort and malformed responses", () => {
  it("an already-aborted AbortSignal throws ProviderTimeoutError without calling fetch", async () => {
    const fetchMock = vi.fn(async () => chatResponse({ content: "hi" }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    let caught: unknown;
    try {
      await session().complete(controller.signal);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderTimeoutError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a fetch that aborts mid-flight throws ProviderTimeoutError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation was aborted.", "AbortError");
      })
    );
    let caught: unknown;
    try {
      await session().complete(new AbortController().signal);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderTimeoutError);
  });

  it("a 200 response with no choices throws an Error mentioning 'Malformed' (and is not retried)", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try {
      await session().complete();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/Malformed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("isGroqConfigured and model resolution", () => {
  it("isGroqConfigured() is false with no key, false for a blank key, true when set", () => {
    delete process.env.GROQ_API_KEY;
    expect(isGroqConfigured()).toBe(false);
    process.env.GROQ_API_KEY = "   ";
    expect(isGroqConfigured()).toBe(false);
    process.env.GROQ_API_KEY = "test-key";
    expect(isGroqConfigured()).toBe(true);
  });

  it("GROQ_MODEL defaults to openai/gpt-oss-120b when GROQ_MODEL is unset", async () => {
    delete process.env.GROQ_MODEL;
    vi.resetModules();
    const mod = await import("@/lib/ai/providers/groq");
    expect(mod.GROQ_MODEL).toBe("openai/gpt-oss-120b");
  });

  it("GROQ_MODEL follows a GROQ_MODEL env override (trimmed)", async () => {
    process.env.GROQ_MODEL = "  groq/llama-test  ";
    vi.resetModules();
    const mod = await import("@/lib/ai/providers/groq");
    expect(mod.GROQ_MODEL).toBe("groq/llama-test");
  });

  it("a session uses the GROQ_MODEL env override", () => {
    process.env.GROQ_API_KEY = "test-key";
    process.env.GROQ_MODEL = "groq/llama-test";
    expect(createGroqSession("sys", [], "hi").model).toBe("groq/llama-test");
  });
});

describe("copilotToolSchemas (OpenAI format)", () => {
  it("covers the same three tools with the same descriptions as the Gemini declarations", () => {
    expect(copilotToolSchemas.map((s) => s.function.name)).toEqual([
      "calculate",
      "open_calculator",
      "find_lesson",
    ]);
    const geminiByName = new Map(copilotToolDeclarations.map((d) => [d.name, d]));
    for (const schema of copilotToolSchemas) {
      expect(schema.type).toBe("function");
      expect(schema.function.description).toBe(geminiByName.get(schema.function.name)?.description);
    }
  });

  it("uses valid JSON Schema with lowercase type names (no uppercase types)", () => {
    const seen = JSON.stringify(copilotToolSchemas);
    expect(seen).not.toContain('"OBJECT"');
    expect(seen).not.toContain('"STRING"');
    for (const schema of copilotToolSchemas) {
      expect(schema.function.parameters.type).toBe("object");
      for (const property of Object.values(schema.function.parameters.properties)) {
        expect(["string", "object"]).toContain(property.type);
      }
      for (const required of schema.function.parameters.required) {
        expect(Object.keys(schema.function.parameters.properties)).toContain(required);
      }
    }
  });
});
