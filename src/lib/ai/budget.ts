/**
 * AI budget protection (P0-4, 1 Dec 2026).
 *
 * A daily token/request budget guard layered on top of the
 * Copilot, separate from the older per-user 20/hour rate limiter
 * (src/lib/ai/rate-limit.ts) — that limiter is FAIL-OPEN and is
 * deliberately NOT changed here. P0-4 is FAIL-CLOSED: if the
 * budget reserve RPC fails, the tables/function are missing, or
 * the service-role key is not configured, the AI request is
 * REJECTED and NO provider call is made. There is never a
 * fallback to an in-memory counter or an unguarded call.
 *
 * HOW IT WORKS
 * - Before each provider call the turn loop (src/lib/ai/turn.ts)
 *   reserves an estimated token hold through the atomic Postgres
 *   RPC `reserve_ai_budget` (migration 0010). The RPC checks the
 *   global daily token total, the global daily request total, the
 *   per-user daily token total, and — for Preview — the Preview
 *   sub-budget, all in ONE transaction under a transaction-scoped
 *   advisory lock, so concurrent requests cannot exceed the caps.
 *   Daily totals are the P0-3 `ai_provider_usage` ACTUALS (source
 *   of truth, one row per real provider call) PLUS open (fresh,
 *   unreconciled) reservations PLUS orphaned reconciled actuals
 *   (migration 0011): a reconciled reservation whose usage row
 *   never arrived still counts its actual_tokens (and one
 *   request), because that is the only surviving record of the
 *   call. When a matching usage row exists, only the usage row
 *   counts — never both.
 * - After the call, the reservation is reconciled to the actual
 *   tokens the provider returned (0 when it returned none) via
 *   `reconcile_ai_budget_reservation`, in a finally block, so a
 *   failed or timed-out attempt still releases its hold.
 *   Reconciled reservations count toward the daily totals ONLY
 *   when their usage row never arrived (migration 0011 orphaned
 *   actuals): if the provider call succeeded but the usage
 *   logger failed, the reconciled row's actual_tokens is the
 *   only surviving record, so the reserve RPC counts it (and
 *   one request) unless a matching ai_provider_usage row exists
 *   for the same call — the usage row wins, never both.
 * - A reservation that is never reconciled (request dies
 *   mid-flight, timeout, crash) is treated as expired by the
 *   reserve RPC itself once it is older than the TTL (15 min,
 *   configurable): the RPC marks stale rows `expired` inside the
 *   reserve transaction, so a dead request cannot hold budget
 *   forever.
 * - If the RECONCILE call itself fails after the provider already
 *   answered, the user's answer is NOT failed over bookkeeping:
 *   the failure is logged server-side (sanitized) and the
 *   reservation is left to expire via TTL. This is the deliberate
 *   exception to fail-closed: fail-closed governs the reserve path
 *   BEFORE any provider call; a failed reconciliation after the
 *   call cannot unmake the call, and TTL expiry is the documented
 *   recovery.
 *
 * MEASURED FIGURES (1 Dec 2026, Groq openai/gpt-oss-120b,
 * Preview — use these, NEVER the old 2,100-token assumption, and
 * never the old 1,400 figure; neither appears anywhere in this
 * module or in the P0-4 tests):
 * - Plain Copilot question: 1,007 tokens total (822 in / 185 out),
 *   1 provider call.
 * - Calculator-assisted question (12 V / 3 A → 4 Ω): 2,370 tokens
 *   total across 2 calls (round 1: 1,125; round 2: 1,245).
 * - Largest single measured call: 1,245 tokens.
 *
 * CAPS AND DEFAULTS (all env-configurable; see resolveBudgetConfig):
 * - Global soft cap 160,000 tokens/day and 800 requests/day —
 *   80% of the PUBLISHED Groq free-tier limits (200,000
 *   tokens/day, 1,000 requests/day). Those published limits are
 *   NOT verified for this account (P0-15 still open) — the 80%
 *   headroom is the safety margin for that uncertainty, and the
 *   caps are labelled as assumptions, not verified limits.
 * - Per-user cap 6,400 tokens/day. In measured terms that is
 *   ≈2.7 calculator-assisted questions (2 × 2,370 = 4,740, leaving
 *   1,660 — not enough for a third at 2,370) and ≈6 plain
 *   questions (6 × 1,007 = 6,042, leaving 358). It is documented
 *   this way, NOT as "3 questions".
 * - Preview sub-budget 16,000 tokens/day — 10% of the global soft
 *   cap, test traffic only. Preview and Production SHARE the Groq
 *   allowance and the database, so without this sub-budget a
 *   Preview test run could eat Production's allowance.
 *
 * RESERVATION ESTIMATE (2,500 tokens per provider call):
 * 2,500 covers the largest measured call (1,245) with ~2x
 * headroom for longer answers and growing conversation history.
 * HONEST CONSEQUENCE: the effective limit is tighter than the
 * actuals-based ≈2.7 turns. A user who has already spent 4,740
 * actual tokens on two calculator-assisted turns will be DENIED
 * a third turn's first call, because the reserve check is
 * 4,740 + 2,500 = 7,240 > 6,400 — even though the third turn
 * would probably only cost ~2,370 actual tokens. The hold is
 * deliberately pessimistic: it must cover the call BEFORE the
 * provider answers, and the alternative (a small estimate) would
 * let concurrent calls overshoot the real cap. Reconciliation
 * returns the unused hold immediately after the call.
 *
 * SERVER-ONLY: every budget read/write goes through the
 * service-role client (src/lib/supabase/service-role.ts) — never
 * a user-JWT client. Migration 0010 enables RLS with NO policies
 * for authenticated/anon, grants only to service_role (plus
 * explicit revokes). No usage records, budget state, or privileged
 * credential ever reaches client code. The refusal message sent
 * to the user contains no internal numbers and never leaks other
 * users' usage or the global pool's remaining budget.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import {
  sanitizeErrorMessage,
  type UsageEnvironment,
} from "@/lib/ai/usage-logging";
import type { CopilotProviderId } from "@/lib/ai/providers/types";

/** Plain Copilot question, measured 1 Dec 2026 (822 in / 185 out). */
export const MEASURED_PLAIN_QUESTION_TOKENS = 1_007;
/** Calculator-assisted question (12 V / 3 A → 4 Ω), measured 1 Dec 2026, across 2 calls. */
export const MEASURED_CALCULATOR_ASSISTED_TOKENS = 2_370;
/** Largest single measured provider call (round 2 of the calculator-assisted question). */
export const MEASURED_LARGEST_SINGLE_CALL_TOKENS = 1_245;
/** Per-round split of the measured calculator-assisted question. */
export const MEASURED_CALCULATOR_ROUND_TOKENS = { round1: 1_125, round2: 1_245 } as const;

/**
 * Published Groq free-tier limits (NOT verified for this account
 * — P0-15 still open). They are the basis for the 80% global soft
 * caps below, and are labelled as published/unverified wherever
 * they are used. Do not present them as verified.
 */
export const PUBLISHED_GROQ_FREE_TIER = {
  tokensPerDay: 200_000,
  requestsPerDay: 1_000,
} as const;

/** Every budget limit, with its default. All env-configurable. */
export interface BudgetConfig {
  /** Global daily token soft cap: 160,000 = 80% of the published 200,000/day free tier. */
  globalTokenCapPerDay: number;
  /** Global daily request soft cap: 800 = 80% of the published 1,000/day free tier. */
  globalRequestCapPerDay: number;
  /**
   * Per-user daily token cap: 6,400. Measured terms: ≈2.7
   * calculator-assisted questions at 2,370 (≈6 plain questions
   * at 1,007). NOT "3 questions" — see the module header.
   */
  perUserTokenCapPerDay: number;
  /** Preview daily token cap: 16,000 = 10% of the global soft cap, test traffic only. */
  previewTokenCapPerDay: number;
  /**
   * Tokens held per provider call: 2,500 — covers the largest
   * measured call (1,245) with ~2x headroom. See the module
   * header for the honest effective-turns consequence.
   */
  reserveTokensPerCall: number;
  /** Minutes after which an unreconciled reservation is treated as expired (self-cleaned by the reserve RPC). */
  reservationTtlMinutes: number;
}

export const DEFAULT_BUDGET_CONFIG: BudgetConfig = {
  globalTokenCapPerDay: 160_000,
  globalRequestCapPerDay: 800,
  perUserTokenCapPerDay: 6_400,
  previewTokenCapPerDay: 16_000,
  reserveTokensPerCall: 2_500,
  reservationTtlMinutes: 15,
};

/** Env var names for each limit (documented in .env.example too). */
const BUDGET_ENV_VARS = {
  globalTokenCapPerDay: "AI_BUDGET_GLOBAL_TOKENS_PER_DAY",
  globalRequestCapPerDay: "AI_BUDGET_GLOBAL_REQUESTS_PER_DAY",
  perUserTokenCapPerDay: "AI_BUDGET_PER_USER_TOKENS_PER_DAY",
  previewTokenCapPerDay: "AI_BUDGET_PREVIEW_TOKENS_PER_DAY",
  reserveTokensPerCall: "AI_BUDGET_RESERVE_TOKENS_PER_CALL",
  reservationTtlMinutes: "AI_BUDGET_RESERVATION_TTL_MINUTES",
} as const satisfies Record<keyof BudgetConfig, string>;

/** Read one integer env var; an unset, non-integer or non-positive value falls back to the default. */
function readBudgetEnvInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Resolve the budget config from the environment (defaults when unset or invalid). */
export function resolveBudgetConfig(
  env: Record<string, string | undefined> = process.env
): BudgetConfig {
  return {
    globalTokenCapPerDay: readBudgetEnvInt(
      env,
      BUDGET_ENV_VARS.globalTokenCapPerDay,
      DEFAULT_BUDGET_CONFIG.globalTokenCapPerDay
    ),
    globalRequestCapPerDay: readBudgetEnvInt(
      env,
      BUDGET_ENV_VARS.globalRequestCapPerDay,
      DEFAULT_BUDGET_CONFIG.globalRequestCapPerDay
    ),
    perUserTokenCapPerDay: readBudgetEnvInt(
      env,
      BUDGET_ENV_VARS.perUserTokenCapPerDay,
      DEFAULT_BUDGET_CONFIG.perUserTokenCapPerDay
    ),
    previewTokenCapPerDay: readBudgetEnvInt(
      env,
      BUDGET_ENV_VARS.previewTokenCapPerDay,
      DEFAULT_BUDGET_CONFIG.previewTokenCapPerDay
    ),
    reserveTokensPerCall: readBudgetEnvInt(
      env,
      BUDGET_ENV_VARS.reserveTokensPerCall,
      DEFAULT_BUDGET_CONFIG.reserveTokensPerCall
    ),
    reservationTtlMinutes: readBudgetEnvInt(
      env,
      BUDGET_ENV_VARS.reservationTtlMinutes,
      DEFAULT_BUDGET_CONFIG.reservationTtlMinutes
    ),
  };
}

/** Why a reserve was denied. `unavailable` is the fail-closed reason: RPC error, missing table/function, or no service-role key. */
export type BudgetDenyReason =
  | "global_tokens"
  | "global_requests"
  | "user_tokens"
  | "preview_tokens"
  | "duplicate"
  | "unavailable";

/**
 * The honest user-facing refusal. One message for every reason:
 * it contains no internal numbers and never leaks other users'
 * usage or the global pool's remaining budget.
 */
export const BUDGET_REFUSAL_MESSAGE =
  "The daily AI budget has been reached. Please try again tomorrow.";

/**
 * Thrown when a budget reserve is denied. The route catches this
 * BEFORE generic provider-error mapping and turns it into a 429
 * `budget_exceeded` refusal with NO provider call made. The
 * `reason` is server-side only (logged, never sent to the user).
 */
export class BudgetDeniedError extends Error {
  reason: BudgetDenyReason;
  constructor(reason: BudgetDenyReason) {
    super(BUDGET_REFUSAL_MESSAGE);
    this.name = "BudgetDeniedError";
    this.reason = reason;
  }
}

/** One provider call to reserve budget for. Round/attempt match the P0-3 usage rows for the same call. */
export interface BudgetReserveInput {
  userId: string;
  turnId: string;
  provider: CopilotProviderId;
  model: string;
  environment: UsageEnvironment;
  /** 1-based tool-call round within the turn (the turn loop supplies this). */
  roundNo: number;
  /** 1-based attempt within the round (1 = the turn loop's call; 2+ = session retries). */
  attemptNo: number;
}

/** Reconcile a reservation to the actual tokens the provider returned (0 when it returned none). */
export interface BudgetReconcileInput {
  turnId: string;
  provider: CopilotProviderId;
  roundNo: number;
  attemptNo: number;
  actualTokens: number;
}

/** A granted reservation. The id is audit data; reconciliation keys off the call identity, not the id. */
export interface BudgetReservation {
  reservationId: string;
}

/**
 * The budget guard. `reserve` THROWS BudgetDeniedError when the
 * call must not be made (denied by a cap, or fail-closed on any
 * RPC/client failure) — the caller must not call the provider
 * after that. `reconcile` NEVER throws: a failed reconciliation
 * is logged server-side and the reservation is left to expire
 * via TTL (see the module header).
 */
export interface BudgetController {
  reserve(input: BudgetReserveInput): Promise<BudgetReservation>;
  reconcile(input: BudgetReconcileInput): Promise<{ ok: boolean }>;
}

/**
 * What the turn loop needs to guard a turn: the controller plus
 * the request identity the reservations are recorded under.
 * Production always builds this from the real env-based
 * controller (route.ts); tests inject a fake.
 */
export interface BudgetGuardContext {
  controller: BudgetController;
  userId: string;
  turnId: string;
  environment: UsageEnvironment;
}

type ReserveRpcRow = {
  allowed: boolean;
  reason: string | null;
  reservation_id: string | null;
};

function isBudgetDenyReason(value: string | null): value is BudgetDenyReason {
  return (
    value === "global_tokens" ||
    value === "global_requests" ||
    value === "user_tokens" ||
    value === "preview_tokens" ||
    value === "duplicate" ||
    value === "unavailable"
  );
}

/**
 * A BudgetController that calls the migration-0010 RPCs with the
 * SERVICE-ROLE client (never a user JWT) — the same server-only
 * pattern as the P0-3 usage logger.
 *
 * FAIL-CLOSED: reserve throws BudgetDeniedError("unavailable")
 * when the service-role client cannot be built, the RPC errors,
 * or the RPC returns no usable row — so until migration 0010 is
 * applied, every Copilot request is refused with 429
 * `budget_exceeded`. That is the guarantee working, not a bug.
 *
 * @param client Optional client override — TEST-ONLY injection
 * path, so tests can pass a fake client without a service-role
 * key. Production code always calls this with no argument.
 * @param config Optional config override — tests use it to set
 * small caps; production resolves from the environment.
 */
export function createBudgetController(
  client?: SupabaseClient,
  config: BudgetConfig = resolveBudgetConfig()
): BudgetController {
  const serviceRoleClient = client ?? createServiceRoleClient();
  if (!serviceRoleClient) {
    // No service-role key configured on the server: no budget
    // check is possible, so fail closed — every reserve is
    // denied, and every reconcile is reported failed.
    return {
      async reserve(): Promise<BudgetReservation> {
        console.error(
          "AI budget reserve failed: SUPABASE_SERVICE_ROLE_KEY is not configured on the server."
        );
        throw new BudgetDeniedError("unavailable");
      },
      async reconcile(): Promise<{ ok: boolean }> {
        console.error(
          "AI budget reconcile failed: SUPABASE_SERVICE_ROLE_KEY is not configured on the server."
        );
        return { ok: false };
      },
    };
  }
  const supabase = serviceRoleClient;
  return {
    async reserve(input: BudgetReserveInput): Promise<BudgetReservation> {
      try {
        const { data, error } = await supabase.rpc("reserve_ai_budget", {
          p_user_id: input.userId,
          p_turn_id: input.turnId,
          p_provider: input.provider,
          p_model: input.model,
          p_environment: input.environment,
          p_round_no: input.roundNo,
          p_attempt_no: input.attemptNo,
          p_reserved_tokens: config.reserveTokensPerCall,
          p_global_token_cap: config.globalTokenCapPerDay,
          p_global_request_cap: config.globalRequestCapPerDay,
          p_user_token_cap: config.perUserTokenCapPerDay,
          p_preview_token_cap: config.previewTokenCapPerDay,
          p_reservation_ttl_minutes: config.reservationTtlMinutes,
        });
        if (error) {
          console.error(
            `AI budget reserve failed: ${sanitizeErrorMessage(error.message) ?? "reserve RPC error"}`
          );
          throw new BudgetDeniedError("unavailable");
        }
        // A TABLE-returning function comes back as an array of
        // rows; accept a single row too, defensively.
        const row: ReserveRpcRow | undefined = Array.isArray(data)
          ? (data[0] as ReserveRpcRow | undefined)
          : (data as ReserveRpcRow | undefined);
        if (!row || typeof row.allowed !== "boolean") {
          console.error("AI budget reserve failed: reserve RPC returned no usable row.");
          throw new BudgetDeniedError("unavailable");
        }
        if (!row.allowed) {
          const reason = isBudgetDenyReason(row.reason) ? row.reason : "unavailable";
          console.error(`AI budget reserve denied: ${reason}.`);
          throw new BudgetDeniedError(reason);
        }
        if (!row.reservation_id) {
          console.error("AI budget reserve failed: reserve RPC allowed the call but returned no reservation id.");
          throw new BudgetDeniedError("unavailable");
        }
        return { reservationId: row.reservation_id };
      } catch (caught) {
        // A denial is already a BudgetDeniedError — rethrow it
        // unchanged. Anything else (network, client throw) is a
        // fail-closed denial, never an unguarded call.
        if (caught instanceof BudgetDeniedError) throw caught;
        console.error(
          `AI budget reserve failed: ${
            sanitizeErrorMessage(caught instanceof Error ? caught.message : "unknown error") ??
            "unknown error"
          }`
        );
        throw new BudgetDeniedError("unavailable");
      }
    },

    async reconcile(input: BudgetReconcileInput): Promise<{ ok: boolean }> {
      try {
        const { data, error } = await supabase.rpc(
          "reconcile_ai_budget_reservation",
          {
            p_turn_id: input.turnId,
            p_provider: input.provider,
            p_round_no: input.roundNo,
            p_attempt_no: input.attemptNo,
            p_actual_tokens: input.actualTokens,
          }
        );
        if (error) {
          console.error(
            `AI budget reconcile failed: ${sanitizeErrorMessage(error.message) ?? "reconcile RPC error"}`
          );
          return { ok: false };
        }
        // The RPC returns boolean (false when no open reservation
        // matched — e.g. it already expired). Either way the
        // caller must not fail the user's answer over this.
        if (data === false || data === null) {
          console.error(
            "AI budget reconcile failed: no open reservation matched this call (it may already have expired)."
          );
          return { ok: false };
        }
        return { ok: true };
      } catch (caught) {
        console.error(
          `AI budget reconcile failed: ${
            sanitizeErrorMessage(caught instanceof Error ? caught.message : "unknown error") ??
            "unknown error"
          }`
        );
        return { ok: false };
      }
    },
  };
}
