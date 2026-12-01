/**
 * AI Copilot provider boundary (Groq migration, 1 Dec 2026).
 *
 * The Copilot talks to exactly ONE provider per request. Each
 * provider implements `ProviderSession`: one `complete()` call per
 * model turn, plus `appendToolResults()` to feed executed tool
 * results back. The shared turn loop lives in
 * `src/lib/ai/turn.ts` and only ever sees this normalized shape —
 * it never touches provider-specific request/response formats.
 *
 * Why a boundary at all: the Gemini integration grew provider
 * details (generateContent parts, thoughtSignature replay, the
 * "function" role) into the route itself. When Gemini's tool-call
 * path kept failing (400 role, 400 thought_signature, 503, 429,
 * empty responses, a 300 s hang), swapping the provider meant
 * surgery on the route. The boundary keeps the route and the
 * deterministic calculator engine provider-agnostic; adding or
 * removing a provider is a new module, not a route rewrite.
 */

/** Which provider a session talks to. */
export type CopilotProviderId = "groq" | "gemini";

/** One tool call the model asked for, in provider-neutral form. */
export interface ProviderToolCall {
  /** Provider-issued call id — Groq requires the matching id on the tool result. */
  id: string;
  /** Tool name, e.g. "calculate". Must be one of the registered tools. */
  name: string;
  /**
   * Parsed function arguments, or null when the model's arguments
   * JSON was malformed. A malformed call is never executed — the
   * turn loop records it as a failed tool outcome instead.
   */
  args: unknown;
  /** Set when the model's arguments JSON could not be parsed. */
  argsParseError?: string;
}

/** One model turn, normalized across providers. */
export interface ProviderReply {
  /** Plain-text parts concatenated (may be empty when it only called tools). */
  text: string;
  /** Tool calls in this turn, in the order the model returned them. */
  toolCalls: ProviderToolCall[];
  /** The provider's own stop reason (e.g. "stop", "tool_calls"), or null. */
  finishReason: string | null;
  /**
   * Token counts the provider reported for THIS call (null when it
   * sent none). P0-4: the turn loop reconciles the budget
   * reservation against `totalTokens` in a finally block (0 when
   * absent). Same shape as `UsageTokenCounts` in usage-logging.ts;
   * kept as its own type here so the provider boundary does not
   * import the logging module.
   */
  usage?: ProviderUsageCounts | null;
}

/** Token counts for one provider call: null per field when the provider gave no usable value. */
export interface ProviderUsageCounts {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

/** One executed tool outcome, fed back to the model. */
export interface ToolOutcome {
  name: string;
  ok: boolean;
  result: unknown;
  error?: string;
}

/**
 * A provider conversation: history + the current user message,
 * already loaded. `complete()` makes ONE provider call; the turn
 * loop calls it again after `appendToolResults()` when the model
 * asked for tools.
 */
export interface ProviderSession {
  provider: CopilotProviderId;
  model: string;
  /**
   * One provider call. `signal` aborts the call (per-call timeout /
   * total deadline). `roundNo` is the 1-based tool-call round
   * within the turn, supplied by the turn loop for usage
   * accounting (P0-3) — sessions that log their calls record it
   * on every row; it defaults to 1 when a caller does not pass it.
   */
  complete(signal?: AbortSignal, roundNo?: number): Promise<ProviderReply>;
  /**
   * Append the model's own tool-call reply and the executed
   * results to the conversation, exactly as the provider's
   * protocol requires (Groq: the complete assistant message with
   * `tool_calls`, then one `role: "tool"` message per call with
   * the matching `tool_call_id`; Gemini: the model parts verbatim,
   * then a user-role functionResponse message).
   */
  appendToolResults(reply: ProviderReply, outcomes: ToolOutcome[]): void;
}

/**
 * Error thrown when the provider API itself rejects a request.
 * The HTTP status is carried so the route can tell the user what
 * actually went wrong instead of one generic message.
 */
export class ProviderError extends Error {
  status: number;
  /** Seconds the provider asked us to wait (Retry-After), if it said so. */
  retryAfterSeconds?: number;
  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Thrown when a provider call is aborted by the per-call timeout or the total deadline. */
export class ProviderTimeoutError extends Error {
  constructor(message = "The provider call timed out.") {
    super(message);
    this.name = "ProviderTimeoutError";
  }
}

/** Sanitized diagnostics for one provider turn — no user content, no keys, no raw bodies. */
export interface ProviderDiagnostics {
  provider: CopilotProviderId;
  model: string;
  /** Total provider-phase time in ms (all rounds + retries). */
  durationMs: number;
  /** Last HTTP status seen from the provider, or null (network/timeout). */
  status: number | null;
  /** Last finish reason seen, or null. */
  finishReason: string | null;
  /** Whether any round returned tool calls. */
  toolCallsReturned: boolean;
  /** Number of provider calls made in this turn. */
  rounds: number;
  /** Whether a `calculate` tool call executed successfully. */
  calculationSucceeded: boolean;
  /** Whether the turn ended with usable final text. */
  finalTextReturned: boolean;
}

/**
 * Hard bound on tool-call rounds per user message. The loop stops
 * after this many provider calls even if the model keeps asking
 * for tools — this is what prevents an infinite tool-call loop.
 * Kept at 3, the same bound the Gemini route used, so behaviour
 * does not change for the rollback path.
 */
export const MAX_TOOL_ROUNDS = 3;

/**
 * Per-call provider timeout. Groq answers gpt-oss-120b turns in
 * seconds; a call that has not returned in 20 s is not going to
 * produce a useful answer in this request. The turn loop aborts
 * it instead of letting the user sit on "Thinking…" — the Gemini
 * failure mode that hung for 5 minutes.
 */
export const PROVIDER_CALL_TIMEOUT_MS = 20_000;

/**
 * Total provider-phase deadline per user message (all rounds and
 * retries). The live Gemini route hit Vercel's 300 s function
 * timeout on 1 Dec 2026; this deadline keeps the whole provider
 * phase an order of magnitude inside it. The route also sets
 * `maxDuration = 60` so the platform enforces the same bound.
 */
export const PROVIDER_PHASE_DEADLINE_MS = 55_000;

/** Max retries after the first attempt, for transient failures only (network, 429, 5xx). */
export const PROVIDER_MAX_RETRIES = 2;
