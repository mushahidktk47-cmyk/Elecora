/**
 * Gemini provider for the AI Copilot (Stage 2).
 *
 * Plain fetch, no SDK dependency. The route is the only caller.
 *
 * Honesty rule: the app NEVER invents model text. When no API key is
 * configured, `isCopilotConnected()` is false and the route returns
 * the `not_connected` payload instead of calling anything.
 */

import { copilotToolDeclarations } from "./tools";
import {
  isUsageMissing,
  mapGeminiUsageMetadata,
  statusForProviderFailure,
  sanitizeErrorMessage,
  type UsageLoggingContext,
  type UsageTokenCounts,
} from "./usage-logging";
import type {
  ProviderReply,
  ProviderSession,
  ToolOutcome,
} from "./providers/types";

/**
 * Model used for every Copilot call. Google shut down
 * `gemini-2.0-flash` on 2026-06-01 — it now answers 404 "model no
 * longer available" for everyone, which is exactly the error the
 * Copilot showed. `gemini-3.5-flash` is Google's own recommended
 * replacement for it and works with a new free AI Studio key.
 * Overridable with a GEMINI_MODEL env var so the next retirement
 * is a setting change, not a code change.
 */
export const GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

/** True only when a Gemini API key is configured in the environment. */
export function isCopilotConnected(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** The honest payload the route returns when no key is configured. */
export const NOT_CONNECTED_PAYLOAD = {
  ok: false,
  error: "not_connected",
  message: "AI Copilot is not connected yet — add a Gemini API key to enable it.",
} as const;

/**
 * Error thrown when the Gemini API itself rejects a request. The
 * HTTP status is carried on the error so the route can tell the
 * user what actually went wrong (bad key, quota, missing model)
 * instead of one generic "could not be reached" message.
 */
export class GeminiProviderError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GeminiProviderError";
    this.status = status;
  }
}

/** 503 Response carrying the not-connected payload. */
export function notConnectedResponse(): Response {
  return Response.json(NOT_CONNECTED_PAYLOAD, { status: 503 });
}

export interface GeminiContent {
  // Gemini's generateContent only accepts "user" and "model" here.
  // Function responses are sent as "user"-role parts (see
  // appendToolRound in the copilot route) — the old "function"
  // role is rejected with HTTP 400 by current models.
  role: "user" | "model";
  parts: Record<string, unknown>[];
}

export interface GeminiFunctionCall {
  name: string;
  args: unknown;
}

export interface GeminiReply {
  /** Plain-text parts of the model's reply, concatenated (may be empty when it only called tools). */
  text: string;
  functionCalls: GeminiFunctionCall[];
  /**
   * Token counts from the response's `usageMetadata`
   * (promptTokenCount / candidatesTokenCount / totalTokenCount),
   * mapped to the shared shape. Null when Gemini sent no usable
   * usage metadata — the session then records the call with
   * usage_missing. Never prompt or response text.
   */
  usage: UsageTokenCounts | null;
  /**
   * The model's reply parts EXACTLY as Gemini returned them.
   * Gemini 3 models attach an opaque `thoughtSignature` to parts
   * (a sibling of `functionCall`, not a key inside it) and reject
   * the next request with HTTP 400 if a replayed part drops it —
   * so the tool round must send these parts back verbatim instead
   * of rebuilding them from name/args (see appendToolRound).
   * The first attempt at this (commit f32d6950) read the signature
   * from inside `functionCall`, where it never is, so the 400 kept
   * happening; this is the correction.
   */
  modelParts: Record<string, unknown>[];
}

interface GeminiApiResponse {
  candidates?: {
    content?: {
      parts?: {
        text?: string;
        functionCall?: { name: string; args?: unknown };
        // Note: thoughtSignature is a sibling of functionCall on the
        // part itself, not a key inside it — the raw parts are passed
        // through verbatim (see modelParts), so it needs no field here.
      }[];
    };
  }[];
  /** Token counts for the call (P0-3 usage accounting). */
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: { message?: string };
}

/**
 * One generateContent call. `contents` is the full conversation so
 * far (history + current message, plus any function-response parts
 * from earlier tool rounds). Returns the model's text and any
 * function calls; throws on transport or provider errors so the
 * route can turn them into a 502.
 */
export async function generateContent(options: {
  systemPrompt: string;
  contents: GeminiContent[];
  /** Aborts the fetch (per-call timeout / total deadline). */
  signal?: AbortSignal;
}): Promise<GeminiReply> {
  // Trimmed: a key pasted into Vercel with a trailing space or
  // newline is otherwise sent verbatim and Gemini rejects it.
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  const response = await fetch(GEMINI_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: options.systemPrompt }] },
      contents: options.contents,
      tools: [{ functionDeclarations: copilotToolDeclarations }],
    }),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!response.ok) {
    // Read Gemini's own error message when it gives one, so the
    // route can report the real cause instead of a bare status.
    let detail = "";
    try {
      const errBody = (await response.json()) as GeminiApiResponse;
      detail = errBody?.error?.message ?? "";
    } catch {
      // Non-JSON error body — the status alone is still useful.
    }
    throw new GeminiProviderError(
      response.status,
      `Gemini request failed with HTTP ${response.status}${detail ? `: ${detail}` : "."}`
    );
  }

  const data = (await response.json()) as GeminiApiResponse;
  if (data.error) {
    throw new Error(`Gemini error: ${data.error.message ?? "unknown error"}`);
  }

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((part) => part.text ?? "")
    .join("")
    .trim();
  const functionCalls = parts
    .filter((part) => part.functionCall)
    .map((part) => ({
      name: part.functionCall!.name,
      args: part.functionCall!.args ?? {},
    }));

  // Return the parts verbatim: rebuilding them from name/args
  // drops the part-level thoughtSignature Gemini 3 requires.
  return {
    text,
    functionCalls,
    modelParts: parts as Record<string, unknown>[],
    usage: mapGeminiUsageMetadata(data),
  };
}

/**
 * Append one tool round to the Gemini contents: the model's own
 * reply parts, verbatim, then the results. Gemini's generateContent
 * only accepts roles "user" and "model" — function responses travel
 * as a "user"-role message. The older "function" role is rejected
 * with HTTP 400 ("Role 'function' is not supported") by current
 * models, which used to fail every tool-using Copilot reply.
 *
 * The model parts go back EXACTLY as Gemini returned them (see
 * `modelParts` on GeminiReply). Gemini 3 attaches an opaque
 * `thoughtSignature` to parts — a sibling of `functionCall`, not a
 * key inside it — and rejects the next request with HTTP 400
 * ("Function call is missing a thought_signature") if a replayed
 * part drops it. Rebuilding the parts from name/args loses it; the
 * first attempt at this (commit f32d6950) read it from inside
 * `functionCall`, where it never is, so the 400 kept happening.
 * Exported for tests (and re-exported from the route, which used
 * to own this helper).
 */
export function appendToolRound(
  contents: GeminiContent[],
  modelParts: Record<string, unknown>[],
  outcomes: { name: string; ok: boolean; result: unknown; error?: string }[]
): void {
  contents.push({
    role: "model",
    parts: modelParts,
  });
  contents.push({
    role: "user",
    parts: outcomes.map((outcome) => ({
      functionResponse: {
        name: outcome.name,
        response: outcome.ok
          ? { result: outcome.result }
          : { error: outcome.error ?? "The tool failed." },
      },
    })),
  });
}

export type ProviderHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

/**
 * A Gemini session for the shared turn loop (`src/lib/ai/turn.ts`).
 * Same behaviour as the old route code: history is plain text
 * only (prior tool calls are not reconstructed), and the model's
 * reply parts are stashed so `appendToolResults` can replay them
 * verbatim. Gemini issues no tool-call ids, so the normalized
 * calls get synthetic ids (`<name>-<index>`); they are never sent
 * back to Gemini — `appendToolRound` keys results by tool name.
 * `finishReason` is null: generateContent does not surface one.
 */
export function createGeminiSession(
  systemPrompt: string,
  history: ProviderHistoryMessage[],
  userMessage: string,
  /**
   * Usage accounting (P0-3). When given, every generateContent
   * call is logged (one row per call — Gemini has no retry loop,
   * so attemptNo is always 1). The logger never throws, so logging
   * can never break the turn. When absent, the session behaves
   * exactly as before and nothing is logged.
   */
  logging?: UsageLoggingContext
): ProviderSession {
  const contents: GeminiContent[] = [
    ...history.map((row) => ({
      role: (row.role === "assistant" ? "model" : "user") as "user" | "model",
      parts: [{ text: row.content }],
    })),
    { role: "user" as const, parts: [{ text: userMessage }] },
  ];
  let lastModelParts: Record<string, unknown>[] | null = null;

  /** Is this the AbortError fetch throws when its signal aborts? */
  function isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === "AbortError";
  }

  return {
    provider: "gemini",
    model: GEMINI_MODEL,
    async complete(signal?: AbortSignal, roundNo = 1): Promise<ProviderReply> {
      const startedAt = Date.now();
      let reply: Awaited<ReturnType<typeof generateContent>>;
      try {
        reply = await generateContent({ systemPrompt, contents, signal });
      } catch (error) {
        // No key configured means no HTTP call was ever made, so
        // there is no provider call to record — the route already
        // refuses this case with `not_connected` before a session
        // is built, so this path is unreachable in production.
        const noKey =
          error instanceof Error && error.message === "Gemini API key is not configured.";
        if (logging && !noKey) {
          const aborted = isAbortError(error) || signal?.aborted === true;
          const httpStatus =
            error instanceof GeminiProviderError ? error.status : null;
          await logging.logger.log({
            userId: logging.userId,
            turnId: logging.turnId,
            provider: "gemini",
            model: GEMINI_MODEL,
            environment: logging.environment,
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            durationMs: Date.now() - startedAt,
            status: statusForProviderFailure(httpStatus, aborted),
            httpStatus,
            roundNo,
            attemptNo: 1,
            usageMissing: true,
            error: sanitizeErrorMessage(error instanceof Error ? error.message : "Gemini request failed."),
          });
        }
        throw error;
      }
      lastModelParts = reply.modelParts;
      if (logging) {
        await logging.logger.log({
          userId: logging.userId,
          turnId: logging.turnId,
          provider: "gemini",
          model: GEMINI_MODEL,
          environment: logging.environment,
          inputTokens: reply.usage?.inputTokens ?? null,
          outputTokens: reply.usage?.outputTokens ?? null,
          totalTokens: reply.usage?.totalTokens ?? null,
          durationMs: Date.now() - startedAt,
          status: "success",
          httpStatus: 200,
          roundNo,
          attemptNo: 1,
          usageMissing: isUsageMissing(reply.usage),
          error: null,
        });
      }
      return {
        text: reply.text,
        toolCalls: reply.functionCalls.map((call, index) => ({
          id: `${call.name}-${index}`,
          name: call.name,
          args: call.args,
        })),
        finishReason: null,
        // The usage rides on the reply so the turn loop can
        // reconcile the P0-4 budget reservation against it.
        usage: reply.usage ?? null,
      };
    },
    appendToolResults(_reply: ProviderReply, outcomes: ToolOutcome[]): void {
      if (!lastModelParts) {
        throw new Error("appendToolResults called before any complete() call.");
      }
      appendToolRound(contents, lastModelParts, outcomes);
      lastModelParts = null;
    },
  };
}
