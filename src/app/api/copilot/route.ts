/**
 * AI Copilot API route (Stage 2): POST /api/copilot
 *
 * Flow: authenticate (401 if signed out) → validate the body →
 * rate-limit (20 messages/hour per user, shared Supabase store so
 * it holds across serverless instances, 429; fails open to the
 * in-memory limiter if the store is unreachable) → check the
 * provider is connected (503 `not_connected` when the selected
 * provider has no key — nothing is persisted on that path, and no
 * fake assistant message is ever created) → load or create the
 * conversation and persist the user's message → run one provider
 * turn (Groq by default, Gemini as rollback — see
 * src/lib/ai/providers/) with the mode's system prompt and the
 * three tools → execute any tool calls server-side against the
 * real registry/lessons and feed the results back for a final
 * answer → persist the assistant message and return it.
 *
 * The route never invents model text: the reply always comes from
 * the provider, or the request fails with an honest error.
 *
 * Timeouts: the provider phase is bounded (20 s per call, 55 s
 * total — see src/lib/ai/providers/types.ts) and the route sets
 * `maxDuration = 60`, so a hung provider can never leave the user
 * on "Thinking…" until Vercel's 300 s function timeout, as Gemini
 * did on 1 Dec 2026.
 *
 * If migration 0004_stage2_workspace.sql has not been applied yet,
 * the database calls fail and the route returns a clear 503
 * (`storage_unavailable`) instead of crashing.
 *
 * Budget protection (P0-4): the provider phase is guarded by a
 * daily token/request budget (src/lib/ai/budget.ts). The route
 * builds ONE env-based budget controller, passes it to the turn
 * loop (which reserves before every provider call and reconciles
 * in a finally block) and into the session's logging context (so
 * Groq retries reserve separately). A denied reserve throws
 * BudgetDeniedError, caught below BEFORE generic provider-error
 * mapping, and returned as 429 `budget_exceeded` with NO provider
 * call made. Until migration 0010 is applied the reserve RPC is
 * missing, so the controller fails closed and every Copilot
 * request is refused this way — that is the guarantee working,
 * not a bug.
 */

import { createClient } from "@/lib/supabase/server";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";
import { getCopilotMode, isCopilotModeId } from "@/lib/ai/prompts/modes";
import { modeMismatchMessage } from "@/lib/copilot/mode-lock";
import { checkCopilotRateLimitWithFallback } from "@/lib/ai/rate-limit";
import {
  createProviderSession,
  isCopilotConnected,
  notConnectedResponse,
  resolveProviderId,
} from "@/lib/ai/providers";
import { runProviderTurn, type TurnError } from "@/lib/ai/turn";
import {
  BUDGET_REFUSAL_MESSAGE,
  BudgetDeniedError,
  createBudgetController,
} from "@/lib/ai/budget";
import {
  createSupabaseUsageLogger,
  resolveUsageEnvironment,
  type UsageLoggingContext,
} from "@/lib/ai/usage-logging";
import { sanitizeMessageLinks } from "@/lib/ai/link-safety";
import {
  ProviderError,
  ProviderTimeoutError,
  type CopilotProviderId,
  type ProviderDiagnostics,
} from "@/lib/ai/providers/types";
import type { ProviderHistoryMessage } from "@/lib/ai/gemini";

// The Gemini tool-round helper lives in the Gemini provider module
// now; it is re-exported here so the existing regression tests keep
// importing it from the route.
export { appendToolRound } from "@/lib/ai/gemini";

/**
 * Hard cap on this route's execution time (seconds). Vercel's
 * platform limit for this project was observed at 300 s (the
 * Gemini hang on 1 Dec 2026 hit it); 60 s keeps every Copilot
 * request far inside that limit while leaving room for the 55 s
 * provider-phase deadline plus the database work around it.
 */
export const maxDuration = 60;

const MAX_HISTORY_MESSAGES = 20;

function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || /relation .* does not exist/i.test(error.message ?? "");
}

function storageUnavailableResponse(): Response {
  return Response.json(
    {
      ok: false,
      error: "storage_unavailable",
      message: "AI conversations are not available yet — the database tables have not been set up.",
    },
    { status: 503 }
  );
}

/**
 * The user-facing message for a provider failure, chosen from the
 * provider's own status and detail — never a guess.
 * The "key rejected" message is only for errors that actually
 * mention the API key: a bare 400 can also be a malformed
 * request (that is how a wrong message role used to surface),
 * and blaming the key for it sends everyone down the wrong
 * path — as happened on 30 Nov 2026. A 503 means the model is
 * overloaded on the provider's side, which is temporary; the
 * generic message must not hide that either. Exported for tests.
 *
 * `provider` names the provider in the message ("Gemini" or
 * "Groq") and picks the right key env var name. It defaults to
 * "gemini" so the older call sites keep their wording.
 */
export function copilotProviderMessage(
  status: number,
  detail: string,
  provider: CopilotProviderId = "gemini"
): string {
  const providerName = provider === "groq" ? "Groq" : "Gemini";
  const keyEnv = provider === "groq" ? "GROQ_API_KEY" : "GEMINI_API_KEY";
  if (detail.toLowerCase().includes("api key")) {
    return `${providerName} rejected the API key. Please check the key saved in Vercel as ${keyEnv} — it may be wrong, expired, or restricted to certain websites or IP addresses.`;
  }
  if (status === 429) {
    return `${providerName}'s free limit was reached for now. Please wait a little and try again.`;
  }
  if (detail.toLowerCase().includes("thought_signature")) {
    return "The AI service couldn't process this request. Please try again.";
  }
  if (detail.toLowerCase().includes("malformed")) {
    return "The AI service returned a response that could not be understood. Please try again.";
  }
  if (status === 404) {
    return `${providerName} could not find the model. Please try again.`;
  }
  if (status === 503) {
    return `${providerName} is experiencing high demand right now. Please try again in a little while.`;
  }
  return "The AI service could not be reached. Please try again.";
}

/** One sanitized diagnostics line per turn (no user content, no keys, no raw bodies). */
function logDiagnostics(diagnostics: ProviderDiagnostics): void {
  console.info(`Copilot diagnostics: ${JSON.stringify(diagnostics)}`);
}

export async function POST(request: Request): Promise<Response> {
  // Feature flag (27 Dec 2026): while the AI Copilot is disabled the
  // route does not exist — 404 before auth, body parsing, any
  // database write or provider call, so a disabled Copilot costs
  // nothing. See src/lib/ai/feature-flag.ts.
  if (!isCopilotEnabled()) {
    return Response.json(
      { ok: false, error: "not_found", message: "Not found." },
      { status: 404 }
    );
  }

  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { ok: false, error: "invalid_body", message: "Send a JSON body." },
        { status: 400 }
      );
    }

    const { conversationId, mode, message } = (body ?? {}) as {
      conversationId?: unknown;
      mode?: unknown;
      message?: unknown;
    };

    if (typeof message !== "string" || message.trim() === "") {
      return Response.json(
        { ok: false, error: "invalid_body", message: "Send a non-empty message." },
        { status: 400 }
      );
    }
    if (!isCopilotModeId(mode)) {
      return Response.json(
        { ok: false, error: "invalid_body", message: "Send a valid copilot mode." },
        { status: 400 }
      );
    }
    if (conversationId !== undefined && typeof conversationId !== "string") {
      return Response.json(
        { ok: false, error: "invalid_body", message: "conversationId must be a string." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    if (claimsError || !claimsData) {
      return Response.json(
        { ok: false, error: "unauthorized", message: "You must be signed in to use the AI Copilot." },
        { status: 401 }
      );
    }
    const userId = claimsData.claims.sub as string;
    const copilotMode = getCopilotMode(mode)!;
    const providerId = resolveProviderId();

    // Shared rate limit (Supabase-backed, so it holds across
    // serverless instances). If the store is unreachable the check
    // fails open to the in-memory limiter instead of blocking the
    // user — see checkCopilotRateLimitWithFallback. Auth (401) has
    // already run above, so this only ever sees signed-in users.
    const rate = await checkCopilotRateLimitWithFallback(supabase, userId);
    if (!rate.allowed) {
      return Response.json(
        {
          ok: false,
          error: "rate_limited",
          message: "You have sent 20 messages in the last hour. Please wait a little before sending another.",
          retryAfterMs: rate.retryAfterMs,
        },
        { status: 429 }
      );
    }

    // No key, no call, no fake reply — and nothing persisted.
    if (!isCopilotConnected()) {
      return notConnectedResponse();
    }

    const trimmedMessage = message.trim();

    // --- Load or create the conversation (owned by this user) ---
    let conversationRowId: string;
    if (conversationId) {
      const { data, error } = await supabase
        .from("ai_conversations")
        .select("id, user_id, mode")
        .eq("id", conversationId)
        .eq("user_id", userId)
        .single();
      if (error || !data) {
        if (isMissingTable(error)) return storageUnavailableResponse();
        return Response.json(
          { ok: false, error: "not_found", message: "That conversation could not be found." },
          { status: 404 }
        );
      }
      // P4 — the mode is locked at creation: a request for an
      // existing conversation must use the mode stored on its row.
      const mismatch = modeMismatchMessage(data.mode, copilotMode.id);
      if (mismatch) {
        return Response.json({ ok: false, error: "mode_locked", message: mismatch }, { status: 400 });
      }
      conversationRowId = data.id as string;
    } else {
      const { data, error } = await supabase
        .from("ai_conversations")
        .insert({
          user_id: userId,
          title: trimmedMessage.slice(0, 80),
          mode: copilotMode.id,
        })
        .select("id")
        .single();
      if (error || !data) {
        if (isMissingTable(error)) return storageUnavailableResponse();
        return Response.json(
          { ok: false, error: "storage_error", message: "Could not start a conversation. Please try again." },
          { status: 500 }
        );
      }
      conversationRowId = data.id as string;
    }

    // --- Persist the user's message, then load recent history ---
    const { error: userMessageError } = await supabase.from("ai_messages").insert({
      conversation_id: conversationRowId,
      role: "user",
      content: trimmedMessage,
      tool_calls: null,
    });
    if (userMessageError) {
      if (isMissingTable(userMessageError)) return storageUnavailableResponse();
      return Response.json(
        { ok: false, error: "storage_error", message: "Could not save your message. Please try again." },
        { status: 500 }
      );
    }

    const { data: historyRows } = await supabase
      .from("ai_messages")
      .select("role, content")
      .eq("conversation_id", conversationRowId)
      .order("created_at", { ascending: false })
      .limit(MAX_HISTORY_MESSAGES + 1);

    // The just-inserted user message is the newest row; everything
    // older is history, in chronological order. History is plain
    // text only — prior tool calls are not reconstructed (same as
    // the Gemini path always did).
    const history: ProviderHistoryMessage[] = (historyRows ?? [])
      .slice(1)
      .reverse()
      .map((row) => ({
        role: row.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: row.content as string,
      }));

    // --- Run one provider turn, executing tool calls server-side ---
    // The turn loop lives in src/lib/ai/turn.ts and is provider
    // agnostic: it calls the session, runs each tool call through
    // the real registry/lessons, and feeds results back. Each
    // stored call keeps its success/failure status (`ok` and
    // `error`) alongside the result — the UI badge is driven by
    // this stored status, never by the model's words (P1+P5).
    //
    // Usage accounting (P0-3): one turn_id per Copilot request,
    // shared by every provider call in the turn (all rounds and
    // retries). The logger writes with the SERVICE-ROLE client
    // (never this request's user-JWT client), so no signed-in user
    // can insert usage rows directly; until migration 0008 is
    // applied those inserts fail and the logger swallows the
    // failure, so the Copilot keeps working unlogged.
    const turnId = crypto.randomUUID();
    const environment = resolveUsageEnvironment();
    // Budget protection (P0-4): one controller for the whole turn,
    // built with no argument so it uses the service-role client
    // (never this request's user-JWT client). It goes to the turn
    // loop (reserve before every provider call) and into the
    // session's logging context (so Groq retries reserve
    // separately). See src/lib/ai/budget.ts.
    const budgetController = createBudgetController();
    const usageLogging: UsageLoggingContext = {
      logger: createSupabaseUsageLogger(),
      userId,
      turnId,
      environment,
      budget: budgetController,
    };
    const session = createProviderSession(
      copilotMode.systemPrompt,
      history,
      trimmedMessage,
      usageLogging
    );
    let finalText: string;
    let toolCalls: {
      name: string;
      args: unknown;
      ok: boolean;
      result: unknown;
      error?: string;
    }[];
    try {
      const turn = await runProviderTurn(session, {
        budget: { controller: budgetController, userId, turnId, environment },
      });
      finalText = turn.text;
      toolCalls = turn.toolCalls;
      logDiagnostics(turn.diagnostics);
    } catch (error) {
      // Budget denial comes FIRST, before generic provider-error
      // mapping: it is not a provider failure, no provider call
      // was made, and the user gets the honest refusal (429
      // `budget_exceeded`), never a "provider unreachable" lie.
      if (error instanceof BudgetDeniedError) {
        console.error(`Copilot budget denied: ${error.reason}.`);
        return Response.json(
          { ok: false, error: "budget_exceeded", message: BUDGET_REFUSAL_MESSAGE },
          { status: 429 }
        );
      }
      // Log the provider's own status server-side (Vercel logs) so
      // the real cause is visible there, plus the sanitized
      // diagnostics (provider, model, duration, status, finish
      // reason, rounds, whether a calculation succeeded). The user
      // only ever sees the friendly message from
      // copilotProviderMessage — never the key or raw details.
      const diagnostics = (error as TurnError).diagnostics;
      if (diagnostics) logDiagnostics(diagnostics);
      if (error instanceof ProviderTimeoutError) {
        console.error("Copilot provider error: provider call timed out.");
        return Response.json(
          {
            ok: false,
            error: "provider_error",
            message: "The AI service is taking too long. Please try again in a little while.",
          },
          { status: 502 }
        );
      }
      if (error instanceof ProviderError) {
        console.error(
          `Copilot provider error: HTTP ${error.status} — ${error.message}`
        );
        return Response.json(
          {
            ok: false,
            error: "provider_error",
            message: copilotProviderMessage(error.status, error.message, providerId),
          },
          { status: 502 }
        );
      }
      if (error instanceof Error && error.message.toLowerCase().includes("malformed")) {
        console.error(`Copilot provider error: ${error.message}`);
        return Response.json(
          {
            ok: false,
            error: "provider_error",
            message: copilotProviderMessage(502, error.message, providerId),
          },
          { status: 502 }
        );
      }
      console.error(
        "Copilot provider error:",
        error instanceof Error ? error.message : "unknown"
      );
      return Response.json(
        {
          ok: false,
          error: "provider_error",
          message: "The AI service could not be reached. Please try again.",
        },
        { status: 502 }
      );
    }

    if (finalText === "") {
      return Response.json(
        {
          ok: false,
          error: "provider_error",
          message: "The AI service returned an empty response. Please try again.",
        },
        { status: 502 }
      );
    }

    // P3 — server-side link safety, AFTER the provider turn (so
    // after the budget reserve/reconcile) and BEFORE the answer is
    // stored or returned. Only the answer TEXT is rewritten; the
    // stored tool calls are untouched, so the verified-calculation
    // badges and the usage accounting are unaffected. A fabricated
    // link never reaches the database or the UI, whatever the
    // model wrote.
    const safeText = sanitizeMessageLinks(finalText);

    // --- Persist the assistant message (never a fake one) ---
    const { error: assistantMessageError } = await supabase.from("ai_messages").insert({
      conversation_id: conversationRowId,
      role: "assistant",
      content: safeText,
      tool_calls: toolCalls.length > 0 ? toolCalls : null,
    });
    if (assistantMessageError) {
      if (isMissingTable(assistantMessageError)) return storageUnavailableResponse();
      return Response.json(
        { ok: false, error: "storage_error", message: "The reply could not be saved. Please try again." },
        { status: 500 }
      );
    }

    await supabase
      .from("ai_conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", conversationRowId)
      .eq("user_id", userId);

    return Response.json({
      ok: true,
      conversationId: conversationRowId,
      mode: copilotMode.id,
      reply: safeText,
      toolCalls,
    });
  } catch {
    return Response.json(
      { ok: false, error: "server_error", message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
