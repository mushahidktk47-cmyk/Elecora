/**
 * The shared Copilot turn loop (Groq migration, 1 Dec 2026).
 *
 * Provider-agnostic: it drives any `ProviderSession` (Groq or
 * Gemini) through the same tool-call cycle and only ever sees the
 * normalized `ProviderReply` shape. The deterministic calculator
 * execution is the same `executeToolCall` the Gemini route used —
 * the model never computes anything itself, and the stored tool
 * calls keep their `ok`/`error` status so `deriveCalculationStatus`
 * can badge them (green verified only on a real success).
 *
 * Cycle (one user message):
 * 1. Call the provider once.
 * 2. If the reply has no tool calls, its text is the final answer.
 * 3. Otherwise execute each tool call server-side, SEQUENTIALLY
 *    and in order, record the stored outcome, and feed the results
 *    back through `session.appendToolResults()`.
 * 4. Repeat, bounded by MAX_TOOL_ROUNDS (3) provider calls.
 *
 * Edge cases, decided here so no provider re-decides them:
 * - A reply with empty text but valid tool calls is NOT an empty
 *   final response: the loop continues for the final answer.
 * - Text is only accepted as the final answer from a reply with
 *   NO tool calls. Text that arrives alongside tool calls is a
 *   preamble ("Let me calculate that…"), not the answer — keeping
 *   it would let a stale preamble stand in for a missing final
 *   answer.
 * - A tool call whose arguments JSON was malformed is never
 *   executed: it is recorded as a failed outcome with the parse
 *   error, and the model gets the failure back like any other.
 * - An unknown tool name is rejected by `executeToolCall` (ok:
 *   false) — the model gets the error, and no badge is ever made.
 * - A failed `calculate` call is stored with ok: false, so
 *   `deriveCalculationStatus` shows the red failure badge, never
 *   the green one.
 * - The loop never runs forever: MAX_TOOL_ROUNDS bounds provider
 *   calls, and the provider-phase deadline aborts a hung provider.
 *
 * Timeouts: the caller never waits indefinitely. A per-call
 * timeout (PROVIDER_CALL_TIMEOUT_MS) aborts a single slow call,
 * and a total deadline (PROVIDER_PHASE_DEADLINE_MS) aborts the
 * whole provider phase — the Gemini failure mode that hung the
 * route for 5 minutes until Vercel's 300 s function timeout.
 * On a provider error the original error is rethrown with the
 * sanitized diagnostics attached as `error.diagnostics`, so the
 * route can log what happened without leaking user content.
 *
 * Budget guard (P0-4): when `options.budget` is given, every
 * `complete()` call is wrapped in a reserve/reconcile pair. The
 * turn loop reserves (round_no, attempt_no = 1) BEFORE the call
 * and reconciles in a finally block with the reply's usage
 * `totalTokens` (0 when the call failed or the provider sent no
 * usage), so a failed or timed-out attempt still releases its
 * hold. A denied reserve throws BudgetDeniedError and NO provider
 * call is made — fail-closed, always. Retries INSIDE a session
 * (Groq's 429/5xx retry loop) hold their own reservations
 * (attempt 2+), reserved by the session itself through the budget
 * controller in its logging context — the turn loop only ever
 * owns attempt 1 of each round. The option is optional so tests
 * and non-Copilot callers keep working; the route ALWAYS passes
 * the real env-based controller, and a missing guard in the route
 * would be a wiring bug, pinned by the route-wiring test.
 */

import { executeToolCall } from "./tools";
import {
  type BudgetGuardContext,
} from "./budget";
import {
  MAX_TOOL_ROUNDS,
  PROVIDER_CALL_TIMEOUT_MS,
  PROVIDER_PHASE_DEADLINE_MS,
  ProviderTimeoutError,
  type ProviderDiagnostics,
  type ProviderSession,
  type ToolOutcome,
} from "./providers/types";

/** A tool call as stored on the ai_messages row (and returned to the UI). */
export interface StoredToolCall {
  name: string;
  args: unknown;
  ok: boolean;
  result: unknown;
  error?: string;
}

export interface TurnResult {
  /** Final assistant text ("" when the provider produced none). */
  text: string;
  /** Every tool call executed this turn, with its stored status. */
  toolCalls: StoredToolCall[];
  diagnostics: ProviderDiagnostics;
}

export type TurnError = Error & { diagnostics?: ProviderDiagnostics };

function buildDiagnostics(
  session: ProviderSession,
  startedAt: number,
  partial: Omit<ProviderDiagnostics, "provider" | "model" | "durationMs">
): ProviderDiagnostics {
  return {
    provider: session.provider,
    model: session.model,
    durationMs: Date.now() - startedAt,
    ...partial,
  };
}

/**
 * Run one Copilot turn against a provider session. `signal` (when
 * given) aborts the whole turn, e.g. when the HTTP request is
 * cancelled; the internal deadline applies regardless.
 * `options.budget` (when given) guards every provider call with
 * the P0-4 budget reserve/reconcile pair — see the module header.
 */
export async function runProviderTurn(
  session: ProviderSession,
  options?: { signal?: AbortSignal; budget?: BudgetGuardContext }
): Promise<TurnResult> {
  const startedAt = Date.now();
  const deadline = AbortSignal.timeout(PROVIDER_PHASE_DEADLINE_MS);
  const deadlineSignal = options?.signal
    ? AbortSignal.any([options.signal, deadline])
    : deadline;
  const budget = options?.budget;

  const toolCalls: StoredToolCall[] = [];
  let text = "";
  let rounds = 0;
  let toolCallsReturned = false;
  let calculationSucceeded = false;
  let lastFinishReason: string | null = null;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (deadlineSignal.aborted) {
        throw new ProviderTimeoutError(
          "The provider took too long to answer. Please try again."
        );
      }
      const perCall = AbortSignal.timeout(PROVIDER_CALL_TIMEOUT_MS);
      const signal = AbortSignal.any([deadlineSignal, perCall]);

      // P0-4 budget guard: reserve BEFORE the provider is called.
      // A denial throws BudgetDeniedError here, so no provider
      // call is made at all. The reservation is reconciled in the
      // finally below — with the reply's actual totalTokens, or 0
      // when the call failed — so the hold is always released.
      // This is attempt 1 of the round; a session's own retries
      // (attempt 2+) reserve separately inside the session.
      let reserved = false;
      if (budget) {
        await budget.controller.reserve({
          userId: budget.userId,
          turnId: budget.turnId,
          provider: session.provider,
          model: session.model,
          environment: budget.environment,
          roundNo: round + 1,
          attemptNo: 1,
        });
        reserved = true;
      }

      // The round number (1-based) goes to the session so usage
      // accounting (P0-3) can record which round each provider
      // call belongs to.
      let reply: Awaited<ReturnType<typeof session.complete>> | undefined;
      try {
        reply = await session.complete(signal, round + 1);
      } finally {
        if (budget && reserved) {
          const actualTokens =
            reply?.usage && typeof reply.usage.totalTokens === "number"
              ? reply.usage.totalTokens
              : 0;
          // Reconcile never throws (the controller logs and
          // returns { ok: false } on failure), so this cannot mask
          // a provider error or break the turn.
          await budget.controller.reconcile({
            turnId: budget.turnId,
            provider: session.provider,
            roundNo: round + 1,
            attemptNo: 1,
            actualTokens,
          });
        }
      }
      rounds += 1;
      lastFinishReason = reply.finishReason;

      // Only a reply with NO tool calls carries the final answer.
      // Text alongside tool calls is a preamble, not the answer.
      if (reply.toolCalls.length === 0) {
        if (reply.text) text = reply.text;
        break;
      }

      toolCallsReturned = true;
      const outcomes: ToolOutcome[] = [];
      for (const call of reply.toolCalls) {
        if (call.argsParseError) {
          const error = call.argsParseError;
          toolCalls.push({ name: call.name, args: null, ok: false, result: null, error });
          outcomes.push({ name: call.name, ok: false, result: null, error });
          continue;
        }
        const outcome = executeToolCall(call.name, call.args);
        if (call.name === "calculate" && outcome.ok) calculationSucceeded = true;
        toolCalls.push({
          name: call.name,
          args: call.args,
          ok: outcome.ok,
          result: outcome.result,
          ...(outcome.error ? { error: outcome.error } : {}),
        });
        outcomes.push({
          name: call.name,
          ok: outcome.ok,
          result: outcome.result,
          error: outcome.error,
        });
      }
      session.appendToolResults(reply, outcomes);
      // Loop for the final answer. If this was the last round,
      // `text` stays whatever a tool-call-free reply set (possibly
      // "" — the route then reports an honest empty response).
    }
  } catch (error) {
    const diagnostics = buildDiagnostics(session, startedAt, {
      status:
        error instanceof Error && "status" in error && typeof (error as { status: unknown }).status === "number"
          ? (error as { status: number }).status
          : null,
      finishReason: lastFinishReason,
      toolCallsReturned,
      rounds,
      calculationSucceeded,
      finalTextReturned: false,
    });
    (error as TurnError).diagnostics = diagnostics;
    throw error;
  }

  return {
    text,
    toolCalls,
    diagnostics: buildDiagnostics(session, startedAt, {
      status: 200,
      finishReason: lastFinishReason,
      toolCallsReturned,
      rounds,
      calculationSucceeded,
      finalTextReturned: text !== "",
    }),
  };
}
