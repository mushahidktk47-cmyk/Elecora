/**
 * AI usage accounting (P0-3, 1 Dec 2026).
 *
 * Records ONE row per actual provider API call (Groq or Gemini),
 * including retries, in the `ai_provider_usage` table (migration
 * 0008). The row carries counts only — never prompt or response
 * text, never a key, never a request/response body.
 *
 * Writes happen server-side only, from the Copilot API route's
 * provider sessions. A logging failure (table missing, insert
 * rejected, network error) is swallowed here: the logger returns
 * `{ ok: false }` and logs a sanitized line, and must NEVER throw
 * into the Copilot turn or break the user's answer. Until
 * migration 0008 is applied the inserts fail (42P01) and the
 * Copilot keeps working unlogged — that is the designed behaviour,
 * not a bug.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CopilotProviderId } from "./providers/types";

/** Status of one provider call, as stored in the usage table. */
export type UsageStatus = "success" | "error" | "timeout" | "rate_limited";

/** Deployment environment a provider call ran in. */
export type UsageEnvironment = "production" | "preview" | "development";

/** Token counts from one provider response; null per field when the provider gave no usable value. */
export interface UsageTokenCounts {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

/**
 * One provider call to record. No prompt text, no response text,
 * no request/response bodies — counts and metadata only.
 */
export interface UsageLogEntry extends UsageTokenCounts {
  userId: string;
  turnId: string;
  provider: CopilotProviderId;
  model: string;
  environment: UsageEnvironment;
  /** Milliseconds the provider call took (fetch + parse). */
  durationMs: number;
  status: UsageStatus;
  /** HTTP status seen, or null (transport failure / timeout before any response). */
  httpStatus: number | null;
  /** 1-based tool-call round within the turn (the turn loop supplies this). */
  roundNo: number;
  /** 1-based attempt within the round (retries inside a provider session). */
  attemptNo: number;
  /** True when the provider response carried no usable usage object. */
  usageMissing: boolean;
  /** Short error string (provider detail or status), or null on success. Never a body. */
  error: string | null;
}

/**
 * A sink for usage rows. `log` NEVER throws: it returns
 * `{ ok: false }` when the row could not be recorded, so a
 * logging failure can never break a Copilot turn.
 */
export interface UsageLogger {
  log(entry: UsageLogEntry): Promise<{ ok: boolean }>;
}

/** What a provider session needs to log its own calls. */
export interface UsageLoggingContext {
  logger: UsageLogger;
  userId: string;
  turnId: string;
  environment: UsageEnvironment;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A token count is usable only as a finite, non-negative integer. */
function validTokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * Map a Groq (OpenAI-compatible) response body to token counts.
 * Groq returns `usage: { prompt_tokens, completion_tokens,
 * total_tokens }` on a 200. Returns null when the body carries no
 * `usage` object at all; per-field nulls when a field is missing
 * or unusable (the caller then marks the row usage_missing).
 */
export function mapGroqUsage(body: unknown): UsageTokenCounts | null {
  if (!isRecord(body) || !isRecord(body.usage)) return null;
  const usage = body.usage;
  return {
    inputTokens: validTokenCount(usage.prompt_tokens),
    outputTokens: validTokenCount(usage.completion_tokens),
    totalTokens: validTokenCount(usage.total_tokens),
  };
}

/**
 * Map a Gemini generateContent response to token counts. Gemini
 * returns `usageMetadata: { promptTokenCount,
 * candidatesTokenCount, totalTokenCount }` on a 200. Returns null
 * when the response carries no `usageMetadata` object at all;
 * per-field nulls when a field is missing or unusable.
 */
export function mapGeminiUsageMetadata(data: unknown): UsageTokenCounts | null {
  if (!isRecord(data) || !isRecord(data.usageMetadata)) return null;
  const usage = data.usageMetadata;
  return {
    inputTokens: validTokenCount(usage.promptTokenCount),
    outputTokens: validTokenCount(usage.candidatesTokenCount),
    totalTokens: validTokenCount(usage.totalTokenCount),
  };
}

/** True when a mapped usage object carries no usable count at all. */
export function isUsageMissing(counts: UsageTokenCounts | null): boolean {
  return (
    counts === null ||
    counts.inputTokens === null ||
    counts.outputTokens === null ||
    counts.totalTokens === null
  );
}

/**
 * Classify a failed provider call: an aborted call is a timeout,
 * HTTP 429 is rate-limited, everything else is a plain error.
 * (Success is decided by the caller — a 200 with a parsed reply.)
 */
export function statusForProviderFailure(
  httpStatus: number | null,
  aborted: boolean
): UsageStatus {
  if (aborted) return "timeout";
  if (httpStatus === 429) return "rate_limited";
  return "error";
}

/**
 * Normalize the deployment environment for usage rows. Vercel
 * sets VERCEL_ENV to "production" | "preview" | "development";
 * anywhere else NODE_ENV decides, and anything that is not
 * production is development (tests run as NODE_ENV=test).
 */
export function resolveUsageEnvironment(): UsageEnvironment {
  const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
  if (vercelEnv === "production" || vercelEnv === "preview" || vercelEnv === "development") {
    return vercelEnv;
  }
  return process.env.NODE_ENV === "production" ? "production" : "development";
}

/** Shorten an error string for storage (max 200 chars, single line); null when empty. */
export function truncateError(message: string | undefined | null, maxLength = 200): string | null {
  if (!message) return null;
  const singleLine = message.replace(/\s+/g, " ").trim();
  if (singleLine === "") return null;
  return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength - 3)}...` : singleLine;
}

/**
 * A UsageLogger that inserts one row per provider call into
 * `ai_provider_usage` with the route's request-scoped Supabase
 * client (the user's own JWT, so the RLS INSERT policy
 * `auth.uid() = user_id` holds). Never throws: any insert failure
 * is logged (sanitized — no prompts, no keys, no bodies) and
 * reported as `{ ok: false }`.
 */
export function createSupabaseUsageLogger(supabase: SupabaseClient): UsageLogger {
  return {
    async log(entry: UsageLogEntry): Promise<{ ok: boolean }> {
      try {
        const { error } = await supabase.from("ai_provider_usage").insert({
          user_id: entry.userId,
          turn_id: entry.turnId,
          provider: entry.provider,
          model: entry.model,
          environment: entry.environment,
          input_tokens: entry.inputTokens,
          output_tokens: entry.outputTokens,
          total_tokens: entry.totalTokens,
          duration_ms: entry.durationMs,
          status: entry.status,
          http_status: entry.httpStatus,
          round_no: entry.roundNo,
          attempt_no: entry.attemptNo,
          usage_missing: entry.usageMissing,
          error: entry.error,
        });
        if (error) {
          console.error(
            `AI usage logging failed: ${truncateError(error.message) ?? "insert error"}`
          );
          return { ok: false };
        }
        return { ok: true };
      } catch (caught) {
        console.error(
          `AI usage logging failed: ${
            truncateError(caught instanceof Error ? caught.message : "unknown error") ??
            "unknown error"
          }`
        );
        return { ok: false };
      }
    },
  };
}
