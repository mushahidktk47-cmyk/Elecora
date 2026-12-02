/**
 * AI usage accounting (P0-3, 1 Dec 2026; security fix 1 Dec 2026).
 *
 * Records ONE row per actual provider API call (Groq or Gemini),
 * including retries, in the `ai_provider_usage` table (migration
 * 0008). The row carries counts only — never prompt or response
 * text, never a key, never a request/response body.
 *
 * SECURITY MODEL (corrected 1 Dec 2026): writes are server-side
 * ONLY, through the Supabase service-role key. The logger builds
 * its client from `createServiceRoleClient()` (src/lib/supabase/
 * service-role.ts) — never from the request-scoped user-JWT
 * client. Migration 0008 grants INSERT only to `service_role`
 * and explicitly revokes INSERT from `anon` and `authenticated`,
 * with NO policy for either role: `service_role` bypasses RLS in
 * Supabase, so the grant (not a policy) is what authorises the
 * server-side writes, and an ordinary signed-in user cannot
 * insert fabricated usage rows through the Supabase API at all.
 * The unique constraint (turn_id, provider, round_no, attempt_no)
 * makes a double-recorded call fail loudly instead of silently
 * inflating the accounts.
 *
 * ERROR SANITIZATION: the `error` column can only ever hold a
 * short provider error string. Provider error messages are API
 * errors that by design do not echo user content, and — more
 * importantly — the logger's input type has no prompt/response
 * field at all (proven by the exact-key-set test), so prompt or
 * response text structurally cannot reach the insert. On top of
 * that structural guarantee, `sanitizeErrorMessage` is
 * defence-in-depth: it redacts anything resembling a secret
 * (API keys, Bearer tokens, JWTs), collapses to one line, and
 * caps at 200 chars.
 *
 * A logging failure (table missing, insert rejected, duplicate
 * row, network error, service-role key not configured) is
 * swallowed here: the logger returns `{ ok: false }` and logs a
 * sanitized line, and must NEVER throw into the Copilot turn or
 * break the user's answer. Until migration 0008 is applied the
 * inserts fail (42P01) and the Copilot keeps working unlogged —
 * that is the designed behaviour, not a bug.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { BudgetController } from "./budget";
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
  /**
   * AI budget protection (P0-4). When given, the Groq session
   * reserves a budget hold before each RETRY attempt (attempt 2+)
   * and reconciles it with that attempt's own usage, at the same
   * site where the attempt is logged — so retries reserve
   * separately, like the usage rows do. Attempt 1 is reserved and
   * reconciled by the turn-loop guard (src/lib/ai/turn.ts), never
   * by the session. Gemini has no retry loop, so it never uses
   * this. Optional, so existing callers and tests that build
   * sessions without a budget keep working unchanged.
   */
  budget?: BudgetController;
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

/**
 * Patterns for anything resembling a secret. The sanitizer
 * redacts the value and keeps a short label, so a leaked key in
 * a provider error message can never be stored (or printed in a
 * server log) in full.
 */
const SECRET_PATTERNS: [RegExp, string][] = [
  // OpenAI-style keys: sk- followed by 8+ key characters.
  [/sk-[A-Za-z0-9_-]{8,}/g, "[redacted-secret]"],
  // Bearer tokens.
  [/Bearer\s+[A-Za-z0-9._~+/-]+/gi, "Bearer [redacted]"],
  // JWTs (three base64url segments).
  [/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted-token]"],
  // Named credentials: api_key=..., apikey: ..., secret=..., token=..., password=...
  [
    /(api[_-]?key|apikey|secret|token|password)\s*[:=]\s*['"]?[^\s'"]+/gi,
    "$1 [redacted]",
  ],
];

/**
 * Sanitize an error string before it is stored (or logged).
 * Redacts anything resembling a secret (see SECRET_PATTERNS),
 * collapses to a single line, and caps at 200 chars; null when
 * empty. Provider error messages by design do not echo user
 * content, and the logger's input type has no prompt/response
 * field — this is defence-in-depth on top of that structural
 * guarantee, not the only protection.
 */
export function sanitizeErrorMessage(
  message: string | undefined | null,
  maxLength = 200
): string | null {
  if (!message) return null;
  let cleaned = message;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  const singleLine = cleaned.replace(/\s+/g, " ").trim();
  if (singleLine === "") return null;
  return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength - 3)}...` : singleLine;
}

/** Postgres unique-violation code: the same call recorded twice. */
const UNIQUE_VIOLATION_CODE = "23505";

/**
 * A UsageLogger that inserts one row per provider call into
 * `ai_provider_usage` with the SERVICE-ROLE client (see
 * src/lib/supabase/service-role.ts) — never with a user JWT, so
 * no signed-in user can write usage rows directly. Never throws:
 * any insert failure is logged (sanitized — no prompts, no keys,
 * no bodies) and reported as `{ ok: false }`. A unique-violation
 * (the same turn/provider/round/attempt recorded twice) is
 * reported separately and never retried.
 *
 * @param client Optional client override — TEST-ONLY injection
 * path, so tests can pass a fake client without a service-role
 * key. Production code always calls this with no argument.
 */
export function createSupabaseUsageLogger(client?: SupabaseClient): UsageLogger {
  const serviceRoleClient = client ?? createServiceRoleClient();
  if (!serviceRoleClient) {
    // No service-role key configured on the server: logging is
    // impossible, so every call fails loudly on the server (never
    // throws, never breaks the Copilot turn).
    return {
      async log(): Promise<{ ok: boolean }> {
        console.error(
          "AI usage logging failed: SUPABASE_SERVICE_ROLE_KEY is not configured on the server."
        );
        return { ok: false };
      },
    };
  }
  const supabase = serviceRoleClient;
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
          error: sanitizeErrorMessage(entry.error),
        });
        if (error) {
          if (error.code === UNIQUE_VIOLATION_CODE) {
            console.error(
              "AI usage logging failed: duplicate usage record ignored (turn_id/provider/round_no/attempt_no already recorded)."
            );
          } else {
            console.error(
              `AI usage logging failed: ${sanitizeErrorMessage(error.message) ?? "insert error"}`
            );
          }
          return { ok: false };
        }
        return { ok: true };
      } catch (caught) {
        console.error(
          `AI usage logging failed: ${
            sanitizeErrorMessage(caught instanceof Error ? caught.message : "unknown error") ??
            "unknown error"
          }`
        );
        return { ok: false };
      }
    },
  };
}
