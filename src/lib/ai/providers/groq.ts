/**
 * Groq chat-completions provider for the AI Copilot
 * (src/lib/ai/providers/types.ts is the contract — this module
 * implements `ProviderSession` against Groq's OpenAI-compatible
 * endpoint, with plain fetch and no new dependency).
 *
 * Why Groq: the Gemini tool-call path kept failing (400 role /
 * thought_signature errors, 503 overload, 429 quota, empty
 * responses, a 300 s hang). Groq's chat-completions API speaks
 * the standard OpenAI shape — `role: "assistant"` messages with
 * `tool_calls`, then one `role: "tool"` message per call with the
 * matching `tool_call_id` — which is exactly what the turn loop
 * needs, with no provider-specific replay tricks.
 *
 * Server-side only: the API key is read from the environment and
 * sent as a Bearer token. No user content or key is ever written
 * to a log or an error message, and no request/response body is
 * logged.
 *
 * Retries live INSIDE `complete()` (up to PROVIDER_MAX_RETRIES,
 * i.e. 3 attempts total) and only for transient failures: network
 * errors, HTTP 429 and HTTP 5xx. The `Retry-After` header is
 * honoured (seconds, capped at 10 s); otherwise the back-off is
 * 1 s, then 2 s. 400/401/404 and malformed responses are never
 * retried. An aborted signal stops retrying immediately.
 */

import { copilotToolSchemas } from "@/lib/ai/tools";
import {
  isUsageMissing,
  mapGroqUsage,
  statusForProviderFailure,
  sanitizeErrorMessage,
  type UsageLoggingContext,
  type UsageStatus,
  type UsageTokenCounts,
} from "@/lib/ai/usage-logging";
import {
  PROVIDER_MAX_RETRIES,
  ProviderError,
  ProviderTimeoutError,
  type ProviderReply,
  type ProviderSession,
  type ProviderToolCall,
  type ToolOutcome,
} from "@/lib/ai/providers/types";

/** Groq's OpenAI-compatible chat-completions endpoint. */
export const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

/** Default model when GROQ_MODEL is not set. */
export const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";

/** Resolve the model from the environment at call time. */
function resolveGroqModel(): string {
  return process.env.GROQ_MODEL?.trim() || GROQ_DEFAULT_MODEL;
}

/**
 * Model used for Groq calls, resolved when this module is first
 * imported. `createGroqSession` re-resolves per session (see
 * below), so a late environment change still applies; this export
 * is the import-time snapshot for callers that need the value
 * without creating a session.
 */
export const GROQ_MODEL = resolveGroqModel();

/** True only when a non-empty GROQ_API_KEY is set. */
export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

/** Cap on how long a Retry-After wait may be (seconds). */
const MAX_RETRY_AFTER_SECONDS = 10;

/** Back-off between retries when the provider gives no Retry-After (seconds). */
const RETRY_BACKOFF_SECONDS = [1, 2];

const ARGS_PARSE_ERROR = "The model's tool call arguments were not valid JSON.";

/** One message in the OpenAI chat-completions shape Groq expects. */
type GroqMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: {
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

/** The assistant variant of a Groq chat message (the stash type). */
type GroqAssistantMessage = Extract<GroqMessage, { role: "assistant" }>;
interface RawToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse a Retry-After header (seconds), capped at 10 s; undefined when absent/invalid. */
function parseRetryAfter(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (raw === null) return undefined;
  const seconds = Number(raw.trim());
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
}

/** True when the status may succeed on a retry (429 or any 5xx). */
function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/** Sleep, but stop at once if the caller's signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new ProviderTimeoutError());
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ProviderTimeoutError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ProviderTimeoutError();
}

/** Is this the AbortError fetch throws when its signal aborts? */
function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === "AbortError") ||
    (isRecord(error) && error.name === "AbortError")
  );
}

/**
 * Read the provider's own error detail from a non-OK response
 * body, when it is JSON with an `error.message` string. Returns
 * undefined for a non-JSON body or a body with no message — the
 * caller then reports the status only.
 */
async function readErrorDetail(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && isRecord(body.error) && typeof body.error.message === "string") {
      return body.error.message;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function createGroqSession(
  systemPrompt: string,
  history: { role: "user" | "assistant"; content: string }[],
  userMessage: string,
  /**
   * Usage accounting (P0-3). When given, every HTTP attempt this
   * session makes is logged (one row per attempt, retries
   * included) — the logger never throws, so logging can never
   * break the turn. When absent, the session behaves exactly as
   * before and nothing is logged.
   */
  logging?: UsageLoggingContext
): ProviderSession {
  // History messages are plain text: prior tool calls are NOT
  // reconstructed (same as the existing Gemini path) — only the
  // current turn's tool calls are replayed, via appendToolResults.
  const messages: GroqMessage[] = [
    { role: "system", content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.content }) as GroqMessage),
    { role: "user", content: userMessage },
  ];
  const model = resolveGroqModel();

  /**
   * The last raw assistant message, exactly as the model returned
   * it (content as sent — null when empty — plus the full
   * `tool_calls` array). `ProviderReply` (the contract type) has
   * no field for the raw message, so the stash lives here on the
   * session instead of on the reply object. `appendToolResults`
   * replays this stash verbatim: Groq rejects the follow-up call
   * unless the assistant message is complete, with every tool
   * call id present. The stash is cleared once it has been
   * replayed, so a stale message can never be appended twice.
   */
  let lastAssistantMessage: GroqAssistantMessage | null = null;

  async function complete(signal?: AbortSignal, roundNo = 1): Promise<ProviderReply> {
    throwIfAborted(signal);

    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      throw new ProviderError(
        0,
        "Groq API key is not configured. Set GROQ_API_KEY on the server."
      );
    }

    /**
     * Record one HTTP attempt (P0-3). No-op without a logging
     * context. The logger never throws, so this await can never
     * break the turn — but it IS awaited, so a row exists for the
     * attempt before the loop retries or returns.
     *
     * P0-4: a RETRIED attempt (attemptNo >= 2) also reconciles its
     * own budget reservation here, with this attempt's own usage
     * (0 when the provider sent none). The reservation itself was
     * made before the retry's fetch, at the top of the attempt
     * loop below. Attempt 1 is never reconciled here — the
     * turn-loop guard (src/lib/ai/turn.ts) owns it.
     */
    async function logAttempt(fields: {
      status: UsageStatus;
      httpStatus: number | null;
      durationMs: number;
      attemptNo: number;
      usage: UsageTokenCounts | null;
      error?: string | null;
    }): Promise<void> {
      if (!logging) return;
      await logging.logger.log({
        userId: logging.userId,
        turnId: logging.turnId,
        provider: "groq",
        model,
        environment: logging.environment,
        inputTokens: fields.usage?.inputTokens ?? null,
        outputTokens: fields.usage?.outputTokens ?? null,
        totalTokens: fields.usage?.totalTokens ?? null,
        durationMs: fields.durationMs,
        status: fields.status,
        httpStatus: fields.httpStatus,
        roundNo,
        attemptNo: fields.attemptNo,
        usageMissing: isUsageMissing(fields.usage),
        error: fields.error ?? null,
      });
      if (logging.budget && fields.attemptNo >= 2) {
        // Reconcile never throws, so this cannot break the turn.
        await logging.budget.reconcile({
          turnId: logging.turnId,
          provider: "groq",
          roundNo,
          attemptNo: fields.attemptNo,
          actualTokens: fields.usage?.totalTokens ?? 0,
        });
      }
    }

    let lastStatus: number | null = null;
    let lastRetryAfter: number | undefined;

    for (let attempt = 0; attempt <= PROVIDER_MAX_RETRIES; attempt++) {
      throwIfAborted(signal);
      // P0-4: a RETRY (attempt 2+) reserves its own budget hold
      // before the fetch — each retry is its own provider call and
      // reserves separately, like the usage rows do. A denial
      // throws BudgetDeniedError here, so no fetch is made.
      // Attempt 1 is reserved by the turn-loop guard, not here.
      if (attempt > 0 && logging?.budget) {
        await logging.budget.reserve({
          userId: logging.userId,
          turnId: logging.turnId,
          provider: "groq",
          model,
          environment: logging.environment,
          roundNo,
          attemptNo: attempt + 1,
        });
      }
      const attemptStartedAt = Date.now();
      let response: Response;
      try {
        response = await fetch(GROQ_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            tools: copilotToolSchemas,
            tool_choice: "auto",
            temperature: 0.3,
          }),
          signal,
        });
      } catch (error) {
        // Aborted by the caller: stop retrying immediately. The
        // request was in flight, so it counts as a timed-out call.
        if (isAbortError(error) || signal?.aborted) {
          await logAttempt({
            status: "timeout",
            httpStatus: null,
            durationMs: Date.now() - attemptStartedAt,
            attemptNo: attempt + 1,
            usage: null,
            error: "Provider call timed out.",
          });
          throw new ProviderTimeoutError();
        }
        // Transport failure (no HTTP status — status 0 by
        // convention): retryable, then wrapped so the route can
        // report it honestly instead of leaking a raw fetch error.
        const transportMessage = `Groq request failed: ${
          error instanceof Error ? error.message : "network error"
        }`;
        await logAttempt({
          status: "error",
          httpStatus: null,
          durationMs: Date.now() - attemptStartedAt,
          attemptNo: attempt + 1,
          usage: null,
          error: sanitizeErrorMessage(transportMessage),
        });
        if (attempt < PROVIDER_MAX_RETRIES) {
          await sleep(RETRY_BACKOFF_SECONDS[attempt] * 1000, signal);
          continue;
        }
        throw new ProviderError(0, transportMessage);
      }

      lastStatus = response.status;

      if (!response.ok) {
        const retryAfter = parseRetryAfter(response.headers);
        if (retryAfter !== undefined) lastRetryAfter = retryAfter;
        const detail = await readErrorDetail(response);
        const retryable = isRetryableStatus(response.status);
        // Log the attempt before deciding retry vs throw, so a
        // retried 429/5xx leaves one row per attempt.
        await logAttempt({
          status: statusForProviderFailure(response.status, false),
          httpStatus: response.status,
          durationMs: Date.now() - attemptStartedAt,
          attemptNo: attempt + 1,
          usage: null,
          error: sanitizeErrorMessage(
            detail ?? `Groq request failed with HTTP ${response.status}`
          ),
        });
        if (retryable && attempt < PROVIDER_MAX_RETRIES) {
          const waitSeconds = retryAfter ?? RETRY_BACKOFF_SECONDS[attempt];
          await sleep(waitSeconds * 1000, signal);
          continue;
        }
        // A 401 means the key itself was rejected — say so plainly
        // (no key value, ever) so the user gets an actionable cause.
        const message =
          response.status === 401
            ? detail
              ? `Groq request failed with HTTP 401: ${detail} Check that the GROQ_API_KEY is set correctly.`
              : "Groq request failed with HTTP 401: the Groq API key was rejected. Check that GROQ_API_KEY is set correctly."
            : detail
              ? `Groq request failed with HTTP ${response.status}: ${detail}`
              : `Groq request failed with HTTP ${response.status}`;
        throw new ProviderError(response.status, message, retryAfter);
      }

      // 200: parse and validate the shape. A malformed body is a
      // provider bug, not a transient failure — never retried. The
      // word "Malformed" is kept in the message because the route
      // maps detail containing "malformed" to an honest reply.
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        await logAttempt({
          status: "error",
          httpStatus: response.status,
          durationMs: Date.now() - attemptStartedAt,
          attemptNo: attempt + 1,
          usage: null,
          error: "Malformed response from Groq: response body was not valid JSON.",
        });
        throw new Error("Malformed response from Groq: response body was not valid JSON.");
      }
      if (
        !isRecord(body) ||
        !Array.isArray(body.choices) ||
        body.choices.length === 0 ||
        !isRecord(body.choices[0]) ||
        !isRecord(body.choices[0].message)
      ) {
        await logAttempt({
          status: "error",
          httpStatus: response.status,
          durationMs: Date.now() - attemptStartedAt,
          attemptNo: attempt + 1,
          usage: null,
          error: "Malformed response from Groq: no choices in the response.",
        });
        throw new Error("Malformed response from Groq: no choices in the response.");
      }
      const choice = body.choices[0] as Record<string, unknown>;
      const message = choice.message as Record<string, unknown>;

      const rawContent = typeof message.content === "string" ? message.content : null;
      const text = rawContent === null ? "" : rawContent.trim();
      const finishReason =
        typeof choice.finish_reason === "string" ? choice.finish_reason : null;

      const rawToolCalls: RawToolCall[] = [];
      const toolCalls: ProviderToolCall[] = [];
      if (Array.isArray(message.tool_calls)) {
        for (const raw of message.tool_calls) {
          if (!isRecord(raw) || !isRecord(raw.function)) continue;
          const id = typeof raw.id === "string" ? raw.id : "";
          const name = typeof raw.function.name === "string" ? raw.function.name : "";
          const argsJson =
            typeof raw.function.arguments === "string"
              ? raw.function.arguments
              : JSON.stringify(raw.function.arguments ?? null);
          rawToolCalls.push({
            id,
            type: "function",
            function: { name, arguments: argsJson },
          });
          // Unknown tool names are NOT filtered here — the turn
          // loop's executor rejects them.
          let args: unknown = null;
          let argsParseError: string | undefined;
          try {
            args = JSON.parse(argsJson) as unknown;
          } catch {
            args = null;
            argsParseError = ARGS_PARSE_ERROR;
          }
          toolCalls.push({ id, name, args, ...(argsParseError ? { argsParseError } : {}) });
        }
      }

      // Stash the complete assistant message for appendToolResults.
      lastAssistantMessage = {
        role: "assistant",
        content: rawContent,
        ...(rawToolCalls.length > 0 ? { tool_calls: rawToolCalls } : {}),
      };

      // Success: record the call with the usage Groq actually
      // returned (null counts + usage_missing when it sent none).
      // The same usage rides on the reply so the turn loop can
      // reconcile the P0-4 budget reservation against it.
      const usage = mapGroqUsage(body);
      await logAttempt({
        status: "success",
        httpStatus: response.status,
        durationMs: Date.now() - attemptStartedAt,
        attemptNo: attempt + 1,
        usage,
        error: null,
      });

      return { text, toolCalls, finishReason, usage };
    }

    // Unreachable: the loop either returns or throws on every path.
    // Kept so a future edit cannot silently fall through to an
    // undefined reply; status 0 means no HTTP status was ever seen.
    throw new ProviderError(
      lastStatus ?? 0,
      "Groq request failed: no response was received.",
      lastRetryAfter
    );
  }

  function appendToolResults(reply: ProviderReply, outcomes: ToolOutcome[]): void {
    if (lastAssistantMessage === null) {
      throw new Error(
        "appendToolResults called without a preceding complete() — there is no assistant message to replay."
      );
    }
    // The complete assistant message first, exactly as returned.
    const assistantMessage = lastAssistantMessage;
    messages.push(assistantMessage);
    lastAssistantMessage = null;
    // Then one tool message per outcome, in order, each carrying
    // the id of the tool call it answers. `reply` is not read for
    // ids — the stash is the source of truth — but the outcomes
    // arrive in the same order as reply.toolCalls, so pairing by
    // index is correct.
    void reply;
    const assistantCalls = assistantMessage.tool_calls ?? [];
    outcomes.forEach((outcome, index) => {
      const toolCallId = assistantCalls[index]?.id ?? "";
      messages.push({
        role: "tool",
        tool_call_id: toolCallId,
        content: JSON.stringify(
          outcome.ok
            ? { result: outcome.result }
            : { error: outcome.error ?? "Tool call failed." }
        ),
      });
    });
  }

  return { provider: "groq", model, complete, appendToolResults };
}
