/**
 * Tests for the shared Copilot turn loop (Groq migration, 1 Dec 2026).
 *
 * The loop is provider-agnostic, so these tests drive it with a
 * scripted fake session instead of a real provider: each scripted
 * reply is what Groq (or Gemini) would return, and the tool calls
 * execute against the REAL deterministic calculator registry. That
 * is what makes Tests B–D meaningful here — a 4 Ω answer only
 * counts when the real `calculate` tool ran and the stored status
 * derives to a verified calculation.
 *
 * No network, no keys, no Supabase: every test runs offline.
 */
import { describe, expect, it, vi } from "vitest";
import { runProviderTurn } from "@/lib/ai/turn";
import { deriveCalculationStatus } from "@/lib/ai/verified-calculations";
import type {
  ProviderReply,
  ProviderSession,
  ToolOutcome,
} from "@/lib/ai/providers/types";

/** A session that returns scripted replies, one per complete() call. */
function scriptedSession(replies: ProviderReply[]): ProviderSession & {
  completeCalls: number;
  appended: { reply: ProviderReply; outcomes: ToolOutcome[] }[];
} {
  let index = 0;
  const session = {
    provider: "groq" as const,
    model: "openai/gpt-oss-120b",
    completeCalls: 0,
    appended: [] as { reply: ProviderReply; outcomes: ToolOutcome[] }[],
    async complete(): Promise<ProviderReply> {
      session.completeCalls += 1;
      const reply = replies[Math.min(index, replies.length - 1)];
      index += 1;
      return reply;
    },
    appendToolResults(reply: ProviderReply, outcomes: ToolOutcome[]): void {
      session.appended.push({ reply, outcomes });
    },
  };
  return session;
}

function toolReply(
  calls: { id: string; name: string; args: unknown; argsParseError?: string }[],
  text = ""
): ProviderReply {
  return {
    text,
    toolCalls: calls.map((c) => ({
      id: c.id,
      name: c.name,
      args: c.args,
      ...(c.argsParseError ? { argsParseError: c.argsParseError } : {}),
    })),
    finishReason: "tool_calls",
  };
}

function textReply(text: string): ProviderReply {
  return { text, toolCalls: [], finishReason: "stop" };
}

describe("runProviderTurn — Test A: ordinary response", () => {
  it("returns the model's text with no tool calls and no verification badge", async () => {
    const session = scriptedSession([
      textReply("Ohm's Law describes how voltage, current, and resistance relate: V = I × R."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.text).toContain("Ohm's Law");
    expect(result.toolCalls).toEqual([]);
    // Plain prose is labelled an explanation, never verified.
    expect(deriveCalculationStatus(result.toolCalls)).toEqual({ verified: [], failed: [] });
    expect(result.diagnostics.finalTextReturned).toBe(true);
    expect(result.diagnostics.toolCallsReturned).toBe(false);
    expect(result.diagnostics.rounds).toBe(1);
    expect(session.completeCalls).toBe(1);
  });
});

describe("runProviderTurn — Test B: resistance calculation (12 V / 3 A = 4 Ω)", () => {
  it("runs the real calculator and derives a verified 4 Ω result", async () => {
    const session = scriptedSession([
      // Empty content + a valid tool call is NOT an empty response.
      toolReply([
        { id: "call-1", name: "calculate", args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } } },
      ]),
      textReply("The resistance is 4 Ω. I used the Ohm's Law calculator (R = V / I)."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.text).toContain("4 Ω");
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].ok).toBe(true);
    const status = deriveCalculationStatus(result.toolCalls);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0]).toMatchObject({
      value: 4,
      unit: "Ω",
      formula: "R = V / I",
      slug: "ohms-law",
    });
    expect(status.failed).toEqual([]);
    expect(result.diagnostics.calculationSucceeded).toBe(true);
    expect(result.diagnostics.toolCallsReturned).toBe(true);
    expect(session.completeCalls).toBe(2);
    // The tool result went back with its matching call id.
    expect(session.appended).toHaveLength(1);
    expect(session.appended[0].outcomes[0].ok).toBe(true);
  });
});

describe("runProviderTurn — Test C: parallel resistance (6 Ω ‖ 6 Ω = 3 Ω)", () => {
  it("verifies the parallel total", async () => {
    const session = scriptedSession([
      toolReply([
        { id: "call-1", name: "calculate", args: { slug: "parallel-resistance", inputs: { resistances: [6, 6] } } },
      ]),
      textReply("The equivalent resistance is 3 Ω."),
    ]);
    const result = await runProviderTurn(session);
    const status = deriveCalculationStatus(result.toolCalls);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0].value).toBe(3);
    expect(status.verified[0].unit).toBe("Ω");
  });
});

describe("runProviderTurn — Test D: power (230 V × 2 A = 460 W)", () => {
  it("verifies the power result", async () => {
    const session = scriptedSession([
      toolReply([
        { id: "call-1", name: "calculate", args: { slug: "power", inputs: { voltage: 230, current: 2 } } },
      ]),
      textReply("The power is 460 W."),
    ]);
    const result = await runProviderTurn(session);
    const status = deriveCalculationStatus(result.toolCalls);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0].value).toBe(460);
    expect(status.verified[0].unit).toBe("W");
  });
});

describe("runProviderTurn — Test E: failure handling", () => {
  it("never badges a failed calculation: negative resistance is a failed outcome, not verified", async () => {
    const session = scriptedSession([
      toolReply([
        { id: "call-1", name: "calculate", args: { slug: "ohms-law", inputs: { voltage: 12, resistance: -5 } } },
      ]),
      textReply("That resistance is not valid — resistance must be greater than zero."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.toolCalls[0].ok).toBe(false);
    const status = deriveCalculationStatus(result.toolCalls);
    expect(status.verified).toEqual([]);
    expect(status.failed).toHaveLength(1);
    expect(result.diagnostics.calculationSucceeded).toBe(false);
  });

  it("rejects an unknown tool name without executing anything", async () => {
    const session = scriptedSession([
      toolReply([{ id: "call-1", name: "delete_database", args: {} }]),
      textReply("I cannot run that tool."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.toolCalls[0].ok).toBe(false);
    expect(result.toolCalls[0].error).toMatch(/Unknown tool/);
    expect(deriveCalculationStatus(result.toolCalls)).toEqual({ verified: [], failed: [] });
  });

  it("never executes a tool call with malformed JSON arguments", async () => {
    const session = scriptedSession([
      toolReply([
        {
          id: "call-1",
          name: "calculate",
          args: null,
          argsParseError: "The model's tool call arguments were not valid JSON.",
        },
      ]),
      textReply("The tool call was malformed, so I did not run it."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.toolCalls[0].ok).toBe(false);
    expect(result.toolCalls[0].error).toMatch(/not valid JSON/);
    expect(deriveCalculationStatus(result.toolCalls).verified).toEqual([]);
  });

  it("reports an empty model response honestly: no text, no tool calls, no fake answer", async () => {
    const session = scriptedSession([{ text: "", toolCalls: [], finishReason: "stop" }]);
    const result = await runProviderTurn(session);
    expect(result.text).toBe("");
    expect(result.diagnostics.finalTextReturned).toBe(false);
    expect(result.toolCalls).toEqual([]);
  });

  it("executes multiple tool calls in one reply sequentially, in order", async () => {
    const session = scriptedSession([
      toolReply([
        { id: "call-1", name: "calculate", args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } } },
        { id: "call-2", name: "open_calculator", args: { slug: "ohms-law" } },
      ]),
      textReply("The resistance is 4 Ω — see the Ohm's Law calculator."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.toolCalls).toHaveLength(2);
    expect(result.toolCalls.map((c) => c.name)).toEqual(["calculate", "open_calculator"]);
    expect(result.toolCalls.every((c) => c.ok)).toBe(true);
    // One append carrying both outcomes, in order.
    expect(session.appended).toHaveLength(1);
    expect(session.appended[0].outcomes.map((o) => o.name)).toEqual(["calculate", "open_calculator"]);
  });
});

describe("runProviderTurn — loop bounds and preamble text", () => {
  it("stops after MAX_TOOL_ROUNDS provider calls even if the model keeps calling tools", async () => {
    const session = scriptedSession([
      toolReply([{ id: "call-1", name: "find_lesson", args: { query: "ohm" } }]),
    ]);
    const result = await runProviderTurn(session);
    // The scripted reply repeats, so the loop must stop itself.
    expect(session.completeCalls).toBe(3);
    expect(result.toolCalls).toHaveLength(3);
    expect(result.diagnostics.rounds).toBe(3);
  });

  it("does not let preamble text alongside tool calls stand in for the final answer", async () => {
    const session = scriptedSession([
      toolReply(
        [{ id: "call-1", name: "calculate", args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } } }],
        "Let me calculate that for you."
      ),
      textReply("The resistance is 4 Ω."),
    ]);
    const result = await runProviderTurn(session);
    expect(result.text).toBe("The resistance is 4 Ω.");
  });

  it("propagates a provider error with sanitized diagnostics attached", async () => {
    const session = scriptedSession([]);
    const failure = new Error("Groq request failed with HTTP 503.");
    (failure as { status?: number }).status = 503;
    session.complete = vi.fn(async () => {
      throw failure;
    });
    await expect(runProviderTurn(session)).rejects.toThrow("Groq request failed with HTTP 503.");
    try {
      await runProviderTurn(session);
    } catch (error) {
      const diagnostics = (error as { diagnostics?: unknown }).diagnostics as
        | { provider: string; rounds: number; finalTextReturned: boolean }
        | undefined;
      expect(diagnostics?.provider).toBe("groq");
      expect(diagnostics?.finalTextReturned).toBe(false);
    }
  });
});
