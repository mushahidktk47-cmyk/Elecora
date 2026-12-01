/**
 * AI Copilot API route (Stage 2): POST /api/copilot
 *
 * Flow: authenticate (401 if signed out) → validate the body →
 * rate-limit (20 messages/hour per user, shared Supabase store so
 * it holds across serverless instances, 429; fails open to the
 * in-memory limiter if the store is unreachable) → check the provider
 * is connected (503 `not_connected` when no Gemini key — nothing is
 * persisted on that path, and no fake assistant message is ever
 * created) → load or create the conversation and persist the user's
 * message → call Gemini with the mode's system prompt and the three
 * tools → execute any tool calls server-side against the real
 * registry/lessons and feed the results back for a final answer →
 * persist the assistant message and return it.
 *
 * The route never invents model text: the reply always comes from
 * Gemini, or the request fails with an honest error.
 *
 * If migration 0004_stage2_workspace.sql has not been applied yet,
 * the database calls fail and the route returns a clear 503
 * (`storage_unavailable`) instead of crashing.
 */

import { createClient } from "@/lib/supabase/server";
import { getCopilotMode, isCopilotModeId } from "@/lib/ai/prompts/modes";
import { modeMismatchMessage } from "@/lib/copilot/mode-lock";
import { executeToolCall } from "@/lib/ai/tools";
import { checkCopilotRateLimitWithFallback } from "@/lib/ai/rate-limit";
import {
  generateContent,
  GeminiProviderError,
  isCopilotConnected,
  notConnectedResponse,
  type GeminiContent,
} from "@/lib/ai/gemini";

const MAX_TOOL_ROUNDS = 3;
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
 * The user-facing message for a Gemini provider failure, chosen
 * from the provider's own status and detail — never a guess.
 * The "key rejected" message is only for errors that actually
 * mention the API key: a bare 400 can also be a malformed
 * request (that is how a wrong message role used to surface),
 * and blaming the key for it sends everyone down the wrong
 * path — as happened on 30 Nov 2026. A 503 means the model is
 * overloaded on Google's side, which is temporary; the generic
 * message must not hide that either. Exported for tests.
 */
export function copilotProviderMessage(status: number, detail: string): string {
  if (detail.toLowerCase().includes("api key")) {
    return "Gemini rejected the API key. Please check the key saved in Vercel as GEMINI_API_KEY — it may be wrong, expired, or restricted to certain websites or IP addresses.";
  }
  if (status === 429) {
    return "Gemini's free limit was reached for now. Please wait a little and try again.";
  }
  if (detail.toLowerCase().includes("thought_signature")) {
    return "The AI service couldn't process this request. Please try again.";
  }
  if (status === 404) {
    return "Gemini could not find the model. Please try again.";
  }
  if (status === 503) {
    return "Gemini is experiencing high demand right now. Please try again in a little while.";
  }
  return "The AI service could not be reached. Please try again.";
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
 * Exported for tests.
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

export async function POST(request: Request): Promise<Response> {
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
    // older is history, in chronological order.
    const history: GeminiContent[] = (historyRows ?? [])
      .slice(1)
      .reverse()
      .map((row) => ({
        role: row.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: row.content as string }],
      }));

    const contents: GeminiContent[] = [
      ...history,
      { role: "user", parts: [{ text: trimmedMessage }] },
    ];

    // --- Call Gemini, executing tool calls server-side ---
    // Each stored call keeps its success/failure status (`ok` and
    // `error`) alongside the result — the UI badge is driven by this
    // stored status, never by the model's words (P1+P5).
    const toolCalls: {
      name: string;
      args: unknown;
      ok: boolean;
      result: unknown;
      error?: string;
    }[] = [];
    let finalText = "";
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const reply = await generateContent({ systemPrompt: copilotMode.systemPrompt, contents });

        if (reply.text) finalText = reply.text;

        if (reply.functionCalls.length === 0) break;

        // Feed the model's own reply back verbatim, then the results.
        const outcomes = reply.functionCalls.map((call) => {
          const outcome = executeToolCall(call.name, call.args);
          toolCalls.push({
            name: call.name,
            args: call.args,
            ok: outcome.ok,
            result: outcome.result,
            ...(outcome.error ? { error: outcome.error } : {}),
          });
          return {
            name: call.name,
            ok: outcome.ok,
            result: outcome.result,
            error: outcome.error,
          };
        });
        appendToolRound(contents, reply.modelParts, outcomes);

        // If the model only called tools and gave no text, loop for
        // the final answer. If this was the last round, finalText
        // stays whatever text was produced (possibly empty).
      }
    } catch (error) {
      // Log the provider's own status server-side (Vercel logs) so
      // the real cause is visible there. The user only ever sees
      // the friendly message from copilotProviderMessage — never
      // the key or raw details.
      if (error instanceof GeminiProviderError) {
        console.error(
          `Copilot provider error: HTTP ${error.status} — ${error.message}`
        );
        return Response.json(
          {
            ok: false,
            error: "provider_error",
            message: copilotProviderMessage(error.status, error.message),
          },
          { status: 502 }
        );
      } else {
        console.error(
          "Copilot provider error:",
          error instanceof Error ? error.message : "unknown"
        );
      }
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

    // --- Persist the assistant message (never a fake one) ---
    const { error: assistantMessageError } = await supabase.from("ai_messages").insert({
      conversation_id: conversationRowId,
      role: "assistant",
      content: finalText,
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
      reply: finalText,
      toolCalls,
    });
  } catch {
    return Response.json(
      { ok: false, error: "server_error", message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
