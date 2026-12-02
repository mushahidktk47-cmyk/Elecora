/**
 * Tests for AI budget protection (P0-4, 1 Dec 2026).
 *
 * Levels:
 * 1. Config + measured quotas — defaults, env overrides, and the
 *    arithmetic that ties every cap to the MEASURED figures
 *    (plain 1,007; calculator-assisted 2,370; largest call 1,245).
 *    No 1,400 / 2,100 assumption appears anywhere here.
 * 2. Controller with a mocked Supabase client — allowed/denied
 *    per cap, fail-closed on RPC error / missing function /
 *    missing service-role key, reconcile never throws.
 * 3. Stateful ledger fake — reserve/reconcile against a fake
 *    that implements the RPC's cap logic (actuals + open holds +
 *    orphaned reconciled actuals per migration 0011, TTL expiry),
 *    including a concurrency test: N concurrent reserves that
 *    together exceed the cap admit only the fitting ones. HONEST
 *    LIMIT: the fake models the RPC as atomic,
 *    exactly as the advisory lock makes the real RPC atomic — so
 *    this proves the controller and the cap arithmetic under
 *    concurrent load, NOT Postgres locking itself. True Postgres
 *    concurrency is proven only by the live test after migration
 *    0010 is applied.
 * 4. Turn loop + real Groq session — multi-round turns reserve
 *    and reconcile per call, denial means no provider call,
 *    failed/timeout attempts reconcile to 0, and a retried call
 *    reserves and reconciles its second attempt separately; and
 *    the orphaned-actuals end-to-end tests (a failed usage logger
 *    still counts — the P0-4 gap fix).
 * 5. Route wiring (source-level, same pattern as the P0-3
 *    route-wiring test) and migration-0010/0011 SQL guards.
 *
 * No network, no keys, no Supabase: every test runs offline.
 */
import { describe, expect, it, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BUDGET_REFUSAL_MESSAGE,
  BudgetDeniedError,
  DEFAULT_BUDGET_CONFIG,
  MEASURED_CALCULATOR_ASSISTED_TOKENS,
  MEASURED_CALCULATOR_ROUND_TOKENS,
  MEASURED_LARGEST_SINGLE_CALL_TOKENS,
  MEASURED_PLAIN_QUESTION_TOKENS,
  PUBLISHED_GROQ_FREE_TIER,
  createBudgetController,
  resolveBudgetConfig,
  type BudgetConfig,
  type BudgetController,
  type BudgetDenyReason,
  type BudgetReconcileInput,
  type BudgetReserveInput,
} from "@/lib/ai/budget";
import { runProviderTurn } from "@/lib/ai/turn";
import { createGroqSession } from "@/lib/ai/providers/groq";
import type {
  ProviderReply,
  ProviderSession,
} from "@/lib/ai/providers/types";
import type { UsageEnvironment } from "@/lib/ai/usage-logging";
import type { SupabaseClient } from "@supabase/supabase-js";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) delete process.env[key];
  }
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    process.env[key] = value;
  }
});

// ---------------------------------------------------------------- config

describe("resolveBudgetConfig", () => {
  it("uses the documented defaults when nothing is set", () => {
    const config = resolveBudgetConfig({});
    expect(config).toEqual({
      globalTokenCapPerDay: 160_000,
      globalRequestCapPerDay: 800,
      perUserTokenCapPerDay: 6_400,
      previewTokenCapPerDay: 16_000,
      reserveTokensPerCall: 2_500,
      reservationTtlMinutes: 15,
    });
    expect(config).toEqual(DEFAULT_BUDGET_CONFIG);
  });

  it("reads every limit from the environment", () => {
    const config = resolveBudgetConfig({
      AI_BUDGET_GLOBAL_TOKENS_PER_DAY: "1000",
      AI_BUDGET_GLOBAL_REQUESTS_PER_DAY: "10",
      AI_BUDGET_PER_USER_TOKENS_PER_DAY: "500",
      AI_BUDGET_PREVIEW_TOKENS_PER_DAY: "100",
      AI_BUDGET_RESERVE_TOKENS_PER_CALL: "250",
      AI_BUDGET_RESERVATION_TTL_MINUTES: "5",
    });
    expect(config).toEqual({
      globalTokenCapPerDay: 1000,
      globalRequestCapPerDay: 10,
      perUserTokenCapPerDay: 500,
      previewTokenCapPerDay: 100,
      reserveTokensPerCall: 250,
      reservationTtlMinutes: 5,
    });
  });

  it("falls back to the default for an unset, non-integer, or non-positive value", () => {
    const config = resolveBudgetConfig({
      AI_BUDGET_GLOBAL_TOKENS_PER_DAY: "not-a-number",
      AI_BUDGET_PER_USER_TOKENS_PER_DAY: "-5",
      AI_BUDGET_RESERVATION_TTL_MINUTES: "0",
    });
    expect(config.globalTokenCapPerDay).toBe(160_000);
    expect(config.perUserTokenCapPerDay).toBe(6_400);
    expect(config.reservationTtlMinutes).toBe(15);
  });
});

// ------------------------------------------------------- measured quotas

describe("measured quotas — every figure traces to 1 Dec 2026", () => {
  it("records the measured figures, not the old assumptions", () => {
    expect(MEASURED_PLAIN_QUESTION_TOKENS).toBe(1_007);
    expect(MEASURED_CALCULATOR_ASSISTED_TOKENS).toBe(2_370);
    expect(MEASURED_LARGEST_SINGLE_CALL_TOKENS).toBe(1_245);
    expect(MEASURED_CALCULATOR_ROUND_TOKENS).toEqual({ round1: 1_125, round2: 1_245 });
    // The two rounds add up to the measured assisted total.
    expect(
      MEASURED_CALCULATOR_ROUND_TOKENS.round1 + MEASURED_CALCULATOR_ROUND_TOKENS.round2
    ).toBe(MEASURED_CALCULATOR_ASSISTED_TOKENS);
  });

  it("per-user cap 6,400 covers 2 calculator-assisted turns with 1,660 left — not a third", () => {
    const cap = DEFAULT_BUDGET_CONFIG.perUserTokenCapPerDay;
    // 2 × 2,370 = 4,740; 6,400 − 4,740 = 1,660; a third turn needs
    // 2,370, so the cap is ≈2.7 assisted questions, NOT "3".
    expect(2 * MEASURED_CALCULATOR_ASSISTED_TOKENS).toBe(4_740);
    expect(cap - 2 * MEASURED_CALCULATOR_ASSISTED_TOKENS).toBe(1_660);
    expect(cap).toBeLessThan(3 * MEASURED_CALCULATOR_ASSISTED_TOKENS); // 7,110
    expect(cap / MEASURED_CALCULATOR_ASSISTED_TOKENS).toBeCloseTo(2.7, 1);
  });

  it("per-user cap 6,400 covers ≈6 plain questions", () => {
    const cap = DEFAULT_BUDGET_CONFIG.perUserTokenCapPerDay;
    expect(6 * MEASURED_PLAIN_QUESTION_TOKENS).toBe(6_042);
    expect(6 * MEASURED_PLAIN_QUESTION_TOKENS).toBeLessThanOrEqual(cap);
    expect(7 * MEASURED_PLAIN_QUESTION_TOKENS).toBe(7_049);
    expect(7 * MEASURED_PLAIN_QUESTION_TOKENS).toBeGreaterThan(cap);
  });

  it("the 2,500-token estimate covers the largest measured call with ~2x headroom", () => {
    const estimate = DEFAULT_BUDGET_CONFIG.reserveTokensPerCall;
    expect(estimate).toBeGreaterThanOrEqual(2 * MEASURED_LARGEST_SINGLE_CALL_TOKENS); // 2,490
    expect(estimate).toBe(2_500);
  });

  it("EFFECTIVE-TURNS consequence: after 2 assisted turns (4,740 spent), a third turn's first call is denied", () => {
    // The reserve check adds the 2,500 hold to the actuals:
    // 4,740 + 2,500 = 7,240 > 6,400 — even though the third turn
    // would probably only cost ~2,370 actual tokens. The hold is
    // deliberately pessimistic; the effective limit is tighter
    // than the actuals-based ≈2.7 turns.
    const cap = DEFAULT_BUDGET_CONFIG.perUserTokenCapPerDay;
    const estimate = DEFAULT_BUDGET_CONFIG.reserveTokensPerCall;
    const spentAfterTwoAssistedTurns = 2 * MEASURED_CALCULATOR_ASSISTED_TOKENS; // 4,740
    expect(spentAfterTwoAssistedTurns + estimate).toBe(7_240);
    expect(spentAfterTwoAssistedTurns + estimate).toBeGreaterThan(cap);
    // …while the first two turns were each admittable: 0 + 2,500
    // and 2,370 + 2,500 are both ≤ 6,400.
    expect(0 + estimate).toBeLessThanOrEqual(cap);
    expect(MEASURED_CALCULATOR_ASSISTED_TOKENS + estimate).toBeLessThanOrEqual(cap); // 4,870
  });

  it("global caps are 80% of the PUBLISHED (unverified) Groq free tier, Preview is 10% of the global cap", () => {
    expect(PUBLISHED_GROQ_FREE_TIER.tokensPerDay).toBe(200_000);
    expect(PUBLISHED_GROQ_FREE_TIER.requestsPerDay).toBe(1_000);
    expect(DEFAULT_BUDGET_CONFIG.globalTokenCapPerDay).toBe(
      0.8 * PUBLISHED_GROQ_FREE_TIER.tokensPerDay
    );
    expect(DEFAULT_BUDGET_CONFIG.globalRequestCapPerDay).toBe(
      0.8 * PUBLISHED_GROQ_FREE_TIER.requestsPerDay
    );
    expect(DEFAULT_BUDGET_CONFIG.previewTokenCapPerDay).toBe(
      0.1 * DEFAULT_BUDGET_CONFIG.globalTokenCapPerDay
    );
  });

  it("the refusal message promises nothing it cannot keep and leaks no numbers", () => {
    expect(BUDGET_REFUSAL_MESSAGE).toBe(
      "The daily AI budget has been reached. Please try again tomorrow."
    );
    expect(BUDGET_REFUSAL_MESSAGE).not.toMatch(/\d/);
  });
});

// ------------------------------------------------- controller: canned RPC

type RpcResult = { data: unknown; error: { message: string } | null };

function cannedRpcClient(
  impl: (fn: string, params: Record<string, unknown>) => Promise<RpcResult>
): { calls: { fn: string; params: Record<string, unknown> }[]; client: SupabaseClient } {
  const calls: { fn: string; params: Record<string, unknown> }[] = [];
  const client = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      calls.push({ fn, params });
      return impl(fn, params);
    },
  } as unknown as SupabaseClient;
  return { calls, client };
}

function reserveInput(overrides: Partial<BudgetReserveInput> = {}): BudgetReserveInput {
  return {
    userId: "user-1",
    turnId: "turn-1",
    provider: "groq",
    model: "openai/gpt-oss-120b",
    environment: "preview",
    roundNo: 1,
    attemptNo: 1,
    ...overrides,
  };
}

describe("createBudgetController — reserve/reconcile via the RPCs", () => {
  it("allows a call under the caps and passes the estimate, caps and TTL to the RPC", async () => {
    const { calls, client } = cannedRpcClient(async () => ({
      data: [{ allowed: true, reason: null, reservation_id: "res-1" }],
      error: null,
    }));
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).resolves.toEqual({
      reservationId: "res-1",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe("reserve_ai_budget");
    expect(calls[0].params).toMatchObject({
      p_user_id: "user-1",
      p_turn_id: "turn-1",
      p_provider: "groq",
      p_model: "openai/gpt-oss-120b",
      p_environment: "preview",
      p_round_no: 1,
      p_attempt_no: 1,
      p_reserved_tokens: 2_500,
      p_global_token_cap: 160_000,
      p_global_request_cap: 800,
      p_user_token_cap: 6_400,
      p_preview_token_cap: 16_000,
      p_reservation_ttl_minutes: 15,
    });
  });

  it("uses the injected config caps when given", async () => {
    const { calls, client } = cannedRpcClient(async () => ({
      data: [{ allowed: true, reason: null, reservation_id: "res-1" }],
      error: null,
    }));
    const config: BudgetConfig = {
      globalTokenCapPerDay: 1000,
      globalRequestCapPerDay: 10,
      perUserTokenCapPerDay: 500,
      previewTokenCapPerDay: 100,
      reserveTokensPerCall: 250,
      reservationTtlMinutes: 5,
    };
    const controller = createBudgetController(client, config);
    await controller.reserve(reserveInput());
    expect(calls[0].params).toMatchObject({
      p_reserved_tokens: 250,
      p_global_token_cap: 1000,
      p_global_request_cap: 10,
      p_user_token_cap: 500,
      p_preview_token_cap: 100,
      p_reservation_ttl_minutes: 5,
    });
  });

  it.each([
    "global_tokens",
    "global_requests",
    "user_tokens",
    "preview_tokens",
    "duplicate",
  ] as BudgetDenyReason[])(
    "denies with BudgetDeniedError(%s) when the RPC says so — and the caller must not call the provider",
    async (reason) => {
      const { client } = cannedRpcClient(async () => ({
        data: [{ allowed: false, reason, reservation_id: null }],
        error: null,
      }));
      const controller = createBudgetController(client);
      const caught = await controller
        .reserve(reserveInput())
        .catch((error: unknown) => error);
      expect(caught).toBeInstanceOf(BudgetDeniedError);
      expect((caught as BudgetDeniedError).reason).toBe(reason);
      expect((caught as Error).message).toBe(BUDGET_REFUSAL_MESSAGE);
    }
  );

  it("FAIL-CLOSED: an RPC error (missing function/table) denies with reason 'unavailable'", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = cannedRpcClient(async () => ({
      data: null,
      error: { message: "function public.reserve_ai_budget does not exist" },
    }));
    const controller = createBudgetController(client);
    const caught = await controller
      .reserve(reserveInput())
      .catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(BudgetDeniedError);
    expect((caught as BudgetDeniedError).reason).toBe("unavailable");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("AI budget reserve failed"));
  });

  it("FAIL-CLOSED: an RPC that returns no usable row denies with 'unavailable'", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = cannedRpcClient(async () => ({
      data: [],
      error: null,
    }));
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      name: "BudgetDeniedError",
      reason: "unavailable",
    });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("AI budget reserve failed"));
  });

  it("FAIL-CLOSED: a throwing RPC client denies with 'unavailable', never an unguarded call", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = cannedRpcClient(async () => {
      throw new Error("network down");
    });
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      reason: "unavailable",
    });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("AI budget reserve failed"));
  });

  it("FAIL-CLOSED: no service-role key means every reserve is denied", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://test.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const controller = createBudgetController();
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      reason: "unavailable",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("SUPABASE_SERVICE_ROLE_KEY is not configured")
    );
    // And reconcile reports failure without throwing.
    await expect(
      controller.reconcile({
        turnId: "turn-1",
        provider: "groq",
        roundNo: 1,
        attemptNo: 1,
        actualTokens: 0,
      })
    ).resolves.toEqual({ ok: false });
  });

  it("reconcile returns { ok: true } when the RPC matches the reservation", async () => {
    const { calls, client } = cannedRpcClient(async () => ({ data: true, error: null }));
    const controller = createBudgetController(client);
    const input: BudgetReconcileInput = {
      turnId: "turn-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 1_245,
    };
    await expect(controller.reconcile(input)).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe("reconcile_ai_budget_reservation");
    expect(calls[0].params).toEqual({
      p_turn_id: "turn-1",
      p_provider: "groq",
      p_round_no: 1,
      p_attempt_no: 1,
      p_actual_tokens: 1_245,
    });
  });

  it("reconcile NEVER throws: RPC error, no match, or a throwing client all return { ok: false } and log", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const input: BudgetReconcileInput = {
      turnId: "turn-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 0,
    };
    // RPC error.
    {
      const { client } = cannedRpcClient(async () => ({
        data: null,
        error: { message: "function does not exist" },
      }));
      await expect(createBudgetController(client).reconcile(input)).resolves.toEqual({
        ok: false,
      });
    }
    // No open reservation matched (already expired).
    {
      const { client } = cannedRpcClient(async () => ({ data: false, error: null }));
      await expect(createBudgetController(client).reconcile(input)).resolves.toEqual({
        ok: false,
      });
    }
    // Throwing client.
    {
      const { client } = cannedRpcClient(async () => {
        throw new Error("network down");
      });
      await expect(createBudgetController(client).reconcile(input)).resolves.toEqual({
        ok: false,
      });
    }
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("AI budget reconcile failed")
    );
  });
});

// ------------------------------------------------- ledger fake (RPC logic)

interface LedgerUsageRow {
  userId: string;
  environment: UsageEnvironment;
  totalTokens: number | null;
  // Call identity — the same (turn_id, provider, round_no,
  // attempt_no) the real ai_provider_usage rows carry. Rows
  // WITHOUT identity (the older tests) can never match a
  // reservation, so they count toward the totals exactly as
  // before and never suppress an orphan; the real table has
  // no identity-less rows.
  turnId?: string;
  provider?: string;
  roundNo?: number;
  attemptNo?: number;
}

interface LedgerReservation {
  userId: string;
  environment: string;
  reservedTokens: number;
  turnId: string;
  provider: string;
  roundNo: number;
  attemptNo: number;
  createdAtMs: number;
  status: "reserved" | "reconciled" | "expired";
  // Set by reconcile — the actual tokens the provider returned
  // for this call (0 when it returned none). This is what the
  // migration-0011 orphan rule counts when no usage row exists.
  actualTokens?: number | null;
}

/**
 * A fake Supabase client whose `rpc` implements the reserve /
 * reconcile cap logic from migrations 0010 + 0011 (actuals +
 * open holds + orphaned reconciled actuals, TTL expiry, checks
 * in order). It models the RPC as atomic — the check-then-insert
 * runs in one synchronous block, exactly as the advisory lock
 * makes the real RPC atomic — so the concurrency test below
 * proves the controller and the cap arithmetic under concurrent
 * load, not Postgres locking itself.
 *
 * Orphan rule (migration 0011, the P0-4 gap fix): a reconciled
 * reservation whose actual tokens have NO matching usage row —
 * matched on the call identity (turnId, provider, roundNo,
 * attemptNo) — counts its actual_tokens (and one request)
 * toward the caps. When a matching usage row exists, only the
 * usage row counts. The fake's `usageRows` array is returned
 * (mutable) so a test's fake logger can record a usage row
 * exactly when the real logger would have written one.
 */
function ledgerRpcClient(options: {
  usageRows?: LedgerUsageRow[];
  nowFn?: () => number;
}): {
  client: SupabaseClient;
  reservations: LedgerReservation[];
  usageRows: LedgerUsageRow[];
} {
  const usageRows = options.usageRows ?? [];
  const reservations: LedgerReservation[] = [];
  const now = () => options.nowFn?.() ?? Date.now();
  let seq = 0;
  const client = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      if (fn === "reserve_ai_budget") {
        const ttlMs = (params.p_reservation_ttl_minutes as number) * 60_000;
        for (const r of reservations) {
          if (r.status === "reserved" && now() - r.createdAtMs > ttlMs) {
            r.status = "expired";
          }
        }
        const sumTokens = (rows: { totalTokens: number | null }[]) =>
          rows.reduce((total, row) => total + (row.totalTokens ?? 0), 0);
        const globalTokens = sumTokens(usageRows);
        const globalRequests = usageRows.length;
        const userTokens = sumTokens(
          usageRows.filter((row) => row.userId === params.p_user_id)
        );
        const previewTokens = sumTokens(
          usageRows.filter((row) => row.environment === "preview")
        );
        const open = reservations.filter((r) => r.status === "reserved");
        const openTokens = open.reduce((total, r) => total + r.reservedTokens, 0);
        const openRequests = open.length;
        const userOpenTokens = open
          .filter((r) => r.userId === params.p_user_id)
          .reduce((total, r) => total + r.reservedTokens, 0);
        const previewOpenTokens = open
          .filter((r) => r.environment === "preview")
          .reduce((total, r) => total + r.reservedTokens, 0);
        // Orphaned reconciled actuals (migration 0011): a
        // reconciled reservation with no usage row for the same
        // call identity counts its actual_tokens (and one
        // request). The match is on identity only — never on
        // user or environment, exactly like the real RPC's
        // NOT EXISTS. A usage row without identity fields can
        // never match (the real table has none of those).
        const hasUsageRow = (r: LedgerReservation) =>
          usageRows.some(
            (u) =>
              u.turnId !== undefined &&
              u.turnId === r.turnId &&
              u.provider === r.provider &&
              u.roundNo === r.roundNo &&
              u.attemptNo === r.attemptNo
          );
        const orphaned = reservations.filter(
          (r) => r.status === "reconciled" && !hasUsageRow(r)
        );
        const orphanTokens = orphaned.reduce(
          (total, r) => total + (r.actualTokens ?? 0),
          0
        );
        const orphanRequests = orphaned.length;
        const userOrphanTokens = orphaned
          .filter((r) => r.userId === params.p_user_id)
          .reduce((total, r) => total + (r.actualTokens ?? 0), 0);
        const previewOrphanTokens = orphaned
          .filter((r) => r.environment === "preview")
          .reduce((total, r) => total + (r.actualTokens ?? 0), 0);
        const estimate = params.p_reserved_tokens as number;
        const deny = (reason: string) => ({
          data: [{ allowed: false, reason, reservation_id: null }],
          error: null,
        });
        if (
          globalTokens + openTokens + orphanTokens + estimate >
          (params.p_global_token_cap as number)
        ) {
          return deny("global_tokens");
        }
        if (
          globalRequests + openRequests + orphanRequests + 1 >
          (params.p_global_request_cap as number)
        ) {
          return deny("global_requests");
        }
        if (
          userTokens + userOpenTokens + userOrphanTokens + estimate >
          (params.p_user_token_cap as number)
        ) {
          return deny("user_tokens");
        }
        if (
          params.p_environment === "preview" &&
          previewTokens + previewOpenTokens + previewOrphanTokens + estimate >
            (params.p_preview_token_cap as number)
        ) {
          return deny("preview_tokens");
        }
        if (
          reservations.some(
            (r) =>
              r.turnId === params.p_turn_id &&
              r.provider === params.p_provider &&
              r.roundNo === params.p_round_no &&
              r.attemptNo === params.p_attempt_no
          )
        ) {
          return deny("duplicate");
        }
        const id = `res-${++seq}`;
        reservations.push({
          userId: params.p_user_id as string,
          environment: params.p_environment as string,
          reservedTokens: estimate,
          turnId: params.p_turn_id as string,
          provider: params.p_provider as string,
          roundNo: params.p_round_no as number,
          attemptNo: params.p_attempt_no as number,
          createdAtMs: now(),
          status: "reserved",
        });
        return { data: [{ allowed: true, reason: null, reservation_id: id }], error: null };
      }
      if (fn === "reconcile_ai_budget_reservation") {
        const match = reservations.find(
          (r) =>
            r.status === "reserved" &&
            r.turnId === params.p_turn_id &&
            r.provider === params.p_provider &&
            r.roundNo === params.p_round_no &&
            r.attemptNo === params.p_attempt_no
        );
        if (!match) return { data: false, error: null };
        // Record the actuals on the row, like the real RPC —
        // the migration-0011 orphan rule counts them when no
        // usage row exists for this call.
        match.actualTokens = params.p_actual_tokens as number;
        match.status = "reconciled";
        return { data: true, error: null };
      }
      throw new Error(`unexpected rpc ${fn}`);
    },
  } as unknown as SupabaseClient;
  return { client, reservations, usageRows };
}

describe("budget caps — stateful ledger (actuals + open holds + orphaned actuals)", () => {
  it("denies at the global token cap", async () => {
    // 158,000 actual tokens spent globally; a 2,500 hold would
    // take the day to 160,500 > 160,000.
    const { client } = ledgerRpcClient({
      usageRows: [{ userId: "other-user", environment: "production", totalTokens: 158_000 }],
    });
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      reason: "global_tokens",
    });
  });

  it("denies at the global request cap even when tokens are fine", async () => {
    // 800 requests already logged; tokens barely used. The
    // request count is respected alongside the token count.
    const usageRows: LedgerUsageRow[] = Array.from({ length: 800 }, () => ({
      userId: "other-user",
      environment: "production",
      totalTokens: 10,
    }));
    const { client } = ledgerRpcClient({ usageRows });
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      reason: "global_requests",
    });
  });

  it("denies at the per-user cap", async () => {
    // This user already spent 4,740 actual tokens (two
    // calculator-assisted turns); 4,740 + 2,500 = 7,240 > 6,400.
    const { client } = ledgerRpcClient({
      usageRows: [{ userId: "user-1", environment: "preview", totalTokens: 4_740 }],
    });
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      reason: "user_tokens",
    });
  });

  it("denies at the Preview sub-budget while the global cap is untouched", async () => {
    // Preview already spent 15,000 tokens; 15,000 + 2,500 =
    // 17,500 > 16,000 — but the global day is nearly empty.
    const { client } = ledgerRpcClient({
      usageRows: [{ userId: "other-user", environment: "preview", totalTokens: 15_000 }],
    });
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput({ environment: "preview" }))).rejects.toMatchObject({
      reason: "preview_tokens",
    });
    // The same call in production is allowed: no Preview check.
    await expect(
      controller.reserve(reserveInput({ turnId: "turn-2", environment: "production" }))
    ).resolves.toMatchObject({ reservationId: expect.any(String) });
  });

  it("open holds count: two holds fit, the third does not; reconciling frees the hold", async () => {
    const { client } = ledgerRpcClient({});
    const controller = createBudgetController(client);
    // Hold 1: 0 + 2,500 ≤ 6,400. Hold 2: 2,500 + 2,500 ≤ 6,400.
    await expect(controller.reserve(reserveInput({ turnId: "t-1" }))).resolves.toBeDefined();
    await expect(controller.reserve(reserveInput({ turnId: "t-2" }))).resolves.toBeDefined();
    // Hold 3: 5,000 open + 2,500 = 7,500 > 6,400 — denied.
    await expect(controller.reserve(reserveInput({ turnId: "t-3" }))).rejects.toMatchObject({
      reason: "user_tokens",
    });
    // Reconcile hold 1 to its actuals (1,245): the hold leaves
    // the open total, so a new hold fits again (2,500 + 2,500).
    await expect(
      controller.reconcile({
        turnId: "t-1",
        provider: "groq",
        roundNo: 1,
        attemptNo: 1,
        actualTokens: 1_245,
      })
    ).resolves.toEqual({ ok: true });
    await expect(controller.reserve(reserveInput({ turnId: "t-3" }))).resolves.toBeDefined();
  });

  it("a duplicate reserve for the same attempt is denied, not double-held", async () => {
    const { client } = ledgerRpcClient({});
    const controller = createBudgetController(client);
    await expect(controller.reserve(reserveInput())).resolves.toBeDefined();
    await expect(controller.reserve(reserveInput())).rejects.toMatchObject({
      reason: "duplicate",
    });
  });

  it("TTL: an unreconciled hold older than 15 minutes stops counting", async () => {
    let nowMs = Date.now();
    const { client, reservations } = ledgerRpcClient({ nowFn: () => nowMs });
    const controller = createBudgetController(client);
    // Two holds fill the user's day (5,000 open); a third is denied.
    await controller.reserve(reserveInput({ turnId: "t-1" }));
    await controller.reserve(reserveInput({ turnId: "t-2" }));
    await expect(controller.reserve(reserveInput({ turnId: "t-3" }))).rejects.toMatchObject({
      reason: "user_tokens",
    });
    // 16 minutes pass with no reconciliation: the next reserve
    // expires both stale holds inside its own transaction, so the
    // third hold now fits.
    nowMs += 16 * 60_000;
    await expect(controller.reserve(reserveInput({ turnId: "t-3" }))).resolves.toBeDefined();
    expect(
      reservations.filter((r) => r.turnId === "t-1" || r.turnId === "t-2").map((r) => r.status)
    ).toEqual(["expired", "expired"]);
  });

  it("concurrency: 10 concurrent reserves admit only the fitting ones", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = ledgerRpcClient({});
    const controller = createBudgetController(client);
    // 10 concurrent holds of 2,500 against the 6,400 per-user
    // cap: only 2 fit (5,000 ≤ 6,400; a third would be 7,500).
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        controller.reserve(reserveInput({ turnId: `turn-${i}` }))
      )
    );
    const allowed = results.filter((r) => r.status === "fulfilled");
    const denied = results.filter((r) => r.status === "rejected");
    expect(allowed).toHaveLength(2);
    expect(denied).toHaveLength(8);
    for (const d of denied) {
      expect((d as PromiseRejectedResult).reason).toBeInstanceOf(BudgetDeniedError);
      expect(((d as PromiseRejectedResult).reason as BudgetDeniedError).reason).toBe(
        "user_tokens"
      );
    }
    expect(errorSpy).not.toHaveBeenCalledWith(
      expect.stringContaining("AI budget reserve failed")
    );
  });

  it("orphaned reconciled actuals count toward the per-user cap (migration 0011)", async () => {
    // No usage row for this call: the provider answered but the
    // logger failed, so the reconciled row is the only record
    // of those tokens. The orphaned 1,048 must count:
    // 1,048 + 2,500 = 3,548 > 3,000. Without the orphan rule
    // this reserve would be allowed and the tokens lost.
    const { client, reservations } = ledgerRpcClient({});
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      perUserTokenCapPerDay: 3_000,
    });
    await controller.reserve(reserveInput({ turnId: "t-1" }));
    await controller.reconcile({
      turnId: "t-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 1_048,
    });
    expect(reservations).toHaveLength(1);
    expect(reservations[0]).toMatchObject({ status: "reconciled", actualTokens: 1_048 });
    await expect(controller.reserve(reserveInput({ turnId: "t-2" }))).rejects.toMatchObject({
      reason: "user_tokens",
    });
  });

  it("a reconciled reservation WITH a matching usage row is NOT counted again", async () => {
    // The usage row exists (the logger succeeded), so the
    // reconciled row must not be counted a second time.
    const { client } = ledgerRpcClient({
      usageRows: [
        {
          userId: "user-1",
          environment: "preview",
          totalTokens: 1_048,
          turnId: "t-1",
          provider: "groq",
          roundNo: 1,
          attemptNo: 1,
        },
      ],
    });
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      perUserTokenCapPerDay: 4_000,
    });
    await controller.reserve(reserveInput({ turnId: "t-1" }));
    await controller.reconcile({
      turnId: "t-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 1_048,
    });
    // Usage row only: 1,048 + 2,500 = 3,548 ≤ 4,000 → allowed.
    // Double-counted it would be 1,048 + 1,048 + 2,500 = 4,596.
    await expect(controller.reserve(reserveInput({ turnId: "t-2" }))).resolves.toBeDefined();
  });

  it("a reconciled 0 with a NULL-total usage row counts 0 tokens and one request", async () => {
    // The provider answered with no usable usage (usage row
    // exists, total NULL) and the attempt reconciled to 0. The
    // match still excludes the reconciled row: 0 tokens, and
    // the request is counted once — via the usage row, not twice.
    const { client } = ledgerRpcClient({
      usageRows: [
        {
          userId: "user-1",
          environment: "preview",
          totalTokens: null,
          turnId: "t-1",
          provider: "groq",
          roundNo: 1,
          attemptNo: 1,
        },
      ],
    });
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      globalRequestCapPerDay: 2,
    });
    await controller.reserve(reserveInput({ turnId: "t-1" }));
    await controller.reconcile({
      turnId: "t-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 0,
    });
    // Tokens: 0 + 0 + 0 + 2,500 — fine. Requests: 1 (usage row)
    // + 0 open + 0 orphan + 1 = 2 ≤ 2 → allowed. If the
    // reconciled row were wrongly counted as a second request,
    // it would be 3 > 2 and denied.
    await expect(controller.reserve(reserveInput({ turnId: "t-2" }))).resolves.toBeDefined();
  });

  it("orphaned reconciled reservations count as requests toward the global request cap", async () => {
    const { client } = ledgerRpcClient({});
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      globalRequestCapPerDay: 1,
    });
    await controller.reserve(reserveInput({ turnId: "t-1" }));
    await controller.reconcile({
      turnId: "t-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 150,
    });
    // No usage row: the orphaned call is 1 request.
    // 0 + 0 + 1 + 1 = 2 > 1 → denied. Tokens are fine
    // (150 + 2,500).
    await expect(controller.reserve(reserveInput({ turnId: "t-2" }))).rejects.toMatchObject({
      reason: "global_requests",
    });
  });

  it("orphaned reconciled actuals count toward the Preview sub-budget", async () => {
    const { client } = ledgerRpcClient({});
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      previewTokenCapPerDay: 3_000,
    });
    await controller.reserve(reserveInput({ turnId: "t-1", environment: "preview" }));
    await controller.reconcile({
      turnId: "t-1",
      provider: "groq",
      roundNo: 1,
      attemptNo: 1,
      actualTokens: 1_048,
    });
    // 1,048 orphaned in Preview + 2,500 = 3,548 > 3,000.
    await expect(
      controller.reserve(reserveInput({ turnId: "t-2", environment: "preview" }))
    ).rejects.toMatchObject({ reason: "preview_tokens" });
  });
});

// ------------------------------------------------------- turn-loop guard

/** A budget controller that records every reserve/reconcile, and optionally denies. */
function recordingBudgetController(denyReason?: BudgetDenyReason) {
  const reserves: BudgetReserveInput[] = [];
  const reconciles: BudgetReconcileInput[] = [];
  const controller: BudgetController = {
    async reserve(input: BudgetReserveInput) {
      reserves.push(input);
      if (denyReason) throw new BudgetDeniedError(denyReason);
      return { reservationId: `res-${reserves.length}` };
    },
    async reconcile(input: BudgetReconcileInput) {
      reconciles.push(input);
      return { ok: true };
    },
  };
  return { reserves, reconciles, controller };
}

/** A session that returns scripted replies, one per complete() call (mirrors turn.test.ts). */
function scriptedSession(replies: ProviderReply[]): ProviderSession & { completeCalls: number } {
  let index = 0;
  const session = {
    provider: "groq" as const,
    model: "openai/gpt-oss-120b",
    completeCalls: 0,
    async complete(): Promise<ProviderReply> {
      session.completeCalls += 1;
      const reply = replies[Math.min(index, replies.length - 1)];
      index += 1;
      return reply;
    },
    appendToolResults(): void {},
  };
  return session;
}

function textReply(text: string, usage?: ProviderReply["usage"]): ProviderReply {
  return { text, toolCalls: [], finishReason: "stop", ...(usage ? { usage } : {}) };
}

function toolReply(
  calls: { id: string; name: string; args: unknown }[],
  usage?: ProviderReply["usage"]
): ProviderReply {
  return {
    text: "",
    toolCalls: calls.map((c) => ({ id: c.id, name: c.name, args: c.args })),
    finishReason: "tool_calls",
    ...(usage ? { usage } : {}),
  };
}

describe("runProviderTurn with a budget guard", () => {
  it("multi-round turn: 2 calls → 2 reservations, both reconciled to their measured actuals", async () => {
    const { reserves, reconciles, controller } = recordingBudgetController();
    const session = scriptedSession([
      // The measured calculator-assisted question: round 1 costs
      // 1,125 tokens, round 2 costs 1,245 (total 2,370).
      toolReply(
        [{ id: "call-1", name: "calculate", args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } } }],
        { inputTokens: 822, outputTokens: 303, totalTokens: 1_125 }
      ),
      textReply("The resistance is 4 Ω.", {
        inputTokens: 900,
        outputTokens: 345,
        totalTokens: 1_245,
      }),
    ]);
    const result = await runProviderTurn(session, {
      budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
    });
    expect(result.text).toContain("4 Ω");
    expect(session.completeCalls).toBe(2);
    expect(reserves).toHaveLength(2);
    expect(reserves[0]).toMatchObject({
      userId: "user-1",
      turnId: "turn-1",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      environment: "preview",
      roundNo: 1,
      attemptNo: 1,
    });
    expect(reserves[1]).toMatchObject({ roundNo: 2, attemptNo: 1 });
    expect(reconciles).toEqual([
      { turnId: "turn-1", provider: "groq", roundNo: 1, attemptNo: 1, actualTokens: 1_125 },
      { turnId: "turn-1", provider: "groq", roundNo: 2, attemptNo: 1, actualTokens: 1_245 },
    ]);
  });

  it("denial: the provider is NEVER called and BudgetDeniedError propagates", async () => {
    const { reserves, reconciles, controller } = recordingBudgetController("user_tokens");
    const session = scriptedSession([textReply("Hello.")]);
    await expect(
      runProviderTurn(session, {
        budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
      })
    ).rejects.toBeInstanceOf(BudgetDeniedError);
    expect(session.completeCalls).toBe(0);
    expect(reserves).toHaveLength(1);
    expect(reconciles).toEqual([]);
  });

  it("failed attempt: the reservation reconciles to 0 and the error still propagates", async () => {
    const { reserves, reconciles, controller } = recordingBudgetController();
    const session = scriptedSession([]);
    const failure = new Error("Groq request failed with HTTP 503.");
    (failure as { status?: number }).status = 503;
    session.complete = async () => {
      session.completeCalls += 1;
      throw failure;
    };
    await expect(
      runProviderTurn(session, {
        budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
      })
    ).rejects.toThrow("Groq request failed with HTTP 503.");
    expect(reserves).toHaveLength(1);
    expect(reconciles).toEqual([
      { turnId: "turn-1", provider: "groq", roundNo: 1, attemptNo: 1, actualTokens: 0 },
    ]);
  });

  it("timeout: the reservation reconciles to 0 (the TTL path covers a request that never returns)", async () => {
    const { reconciles, controller } = recordingBudgetController();
    const session = scriptedSession([]);
    session.complete = async () => {
      session.completeCalls += 1;
      throw new Error("The provider call timed out.");
    };
    await expect(
      runProviderTurn(session, {
        budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
      })
    ).rejects.toThrow("timed out");
    expect(reconciles).toEqual([
      { turnId: "turn-1", provider: "groq", roundNo: 1, attemptNo: 1, actualTokens: 0 },
    ]);
  });

  it("reconcile failure does NOT fail the user's answer (bookkeeping cannot unmake the call)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const reserves: BudgetReserveInput[] = [];
    const controller: BudgetController = {
      async reserve(input: BudgetReserveInput) {
        reserves.push(input);
        return { reservationId: "res-1" };
      },
      async reconcile() {
        // The RPC failed after the provider answered: log (via the
        // real controller's path) and report failure — the turn
        // still returns the answer, and the reservation is left to
        // expire via TTL.
        return { ok: false };
      },
    };
    const session = scriptedSession([
      textReply("Ohm's Law: V = I × R.", { inputTokens: 822, outputTokens: 185, totalTokens: 1_007 }),
    ]);
    const result = await runProviderTurn(session, {
      budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
    });
    expect(result.text).toContain("Ohm's Law");
    expect(reserves).toHaveLength(1);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("no budget option: the turn runs exactly as before (tests and non-Copilot callers)", async () => {
    const session = scriptedSession([textReply("Hello.")]);
    const result = await runProviderTurn(session);
    expect(result.text).toBe("Hello.");
    expect(session.completeCalls).toBe(1);
  });
});

// ------------------------------------------------- retry via the real Groq session

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function groqBody(options: {
  content?: string | null;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | null;
}) {
  return {
    choices: [
      {
        message: { role: "assistant", content: options.content ?? null },
        finish_reason: "stop",
      },
    ],
    ...(options.usage === undefined
      ? { usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } }
      : options.usage === null
        ? {}
        : { usage: options.usage }),
  };
}

describe("retry reserves and reconciles separately (real Groq session, mocked fetch)", () => {
  it("429 then success: attempt 1 (turn loop) and attempt 2 (session retry) each reserve and reconcile", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return jsonResponse({ error: { message: "Rate limit exceeded." } }, 429, {
          "retry-after": "0",
        });
      }
      return jsonResponse(groqBody({ content: "The resistance is 4 Ω." }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { reserves, reconciles, controller } = recordingBudgetController();
    const logged: unknown[] = [];
    const session = createGroqSession("You are Elecora.", [], "What is 12V / 3A?", {
      logger: {
        async log(entry: unknown) {
          logged.push(entry);
          return { ok: true };
        },
      },
      userId: "user-1",
      turnId: "turn-1",
      environment: "preview",
      budget: controller,
    });
    const result = await runProviderTurn(session, {
      budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
    });
    expect(result.text).toContain("4 Ω");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // One reserve per provider call: attempt 1 by the turn loop,
    // attempt 2 by the session's retry.
    expect(reserves).toEqual([
      expect.objectContaining({ roundNo: 1, attemptNo: 1 }),
      expect.objectContaining({ roundNo: 1, attemptNo: 2 }),
    ]);
    // Each reconciles to its own attempt's actuals. ORDER: the
    // session reconciles attempt 2 INSIDE complete() (before it
    // returns), and the turn loop reconciles attempt 1 in its
    // finally AFTER complete() returns — so attempt 2 lands first.
    // The turn loop reconciles attempt 1 with the reply's usage
    // (the successful attempt's 150), and the session reconciles
    // attempt 2 with its own usage (150). Both usage rows exist
    // here, so the orphan rule (migration 0011) excludes both
    // reconciled rows and the day's totals come from the usage
    // rows (0 + 150) — nothing is double-counted.
    expect(reconciles).toEqual([
      { turnId: "turn-1", provider: "groq", roundNo: 1, attemptNo: 2, actualTokens: 150 },
      { turnId: "turn-1", provider: "groq", roundNo: 1, attemptNo: 1, actualTokens: 150 },
    ]);
    expect(logged).toHaveLength(2);
  });

  it("retry reserve denied: no second fetch is made and the turn throws BudgetDeniedError", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { message: "Rate limit exceeded." } }, 429, {
        "retry-after": "0",
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    // Deny only the retry (attempt 2): the turn loop's attempt-1
    // reserve is allowed, the session's retry reserve is denied.
    const reserves: BudgetReserveInput[] = [];
    const controller: BudgetController = {
      async reserve(input: BudgetReserveInput) {
        reserves.push(input);
        if (input.attemptNo >= 2) throw new BudgetDeniedError("user_tokens");
        return { reservationId: `res-${reserves.length}` };
      },
      async reconcile() {
        return { ok: true };
      },
    };
    const session = createGroqSession("You are Elecora.", [], "What is 12V / 3A?", {
      logger: { async log() { return { ok: true }; } },
      userId: "user-1",
      turnId: "turn-1",
      environment: "preview",
      budget: controller,
    });
    await expect(
      runProviderTurn(session, {
        budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
      })
    ).rejects.toBeInstanceOf(BudgetDeniedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(reserves.map((r) => r.attemptNo)).toEqual([1, 2]);
  });
});

// ------------------------------------------- orphaned actuals end to end
// The P0-4 gap, through the real turn loop and the real Groq
// session: the provider answers, the usage logger fails
// ({ok:false}, swallowed by design), the reservation is still
// reconciled — and the NEXT reserve must count those tokens
// (migration 0011), or the call vanishes from the budget.

describe("orphaned actuals end to end (logger failure still counts)", () => {
  it("logger failure: a successful call's tokens still count — the next reserve is denied", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        groqBody({
          content: "Ohm's Law: V = I × R.",
          usage: { prompt_tokens: 822, completion_tokens: 226, total_tokens: 1_048 },
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { client, reservations, usageRows } = ledgerRpcClient({});
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      perUserTokenCapPerDay: 3_000,
    });
    const session = createGroqSession("You are Elecora.", [], "Explain Ohm's Law.", {
      // The P0-3 logger failed to write the usage row — the exact
      // gap case. The turn must still succeed (never break the
      // Copilot over bookkeeping).
      logger: {
        async log() {
          return { ok: false };
        },
      },
      userId: "user-1",
      turnId: "turn-1",
      environment: "preview",
      budget: controller,
    });
    const result = await runProviderTurn(session, {
      budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
    });
    expect(result.text).toContain("Ohm's Law");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(usageRows).toHaveLength(0);
    expect(reservations).toHaveLength(1);
    expect(reservations[0]).toMatchObject({ status: "reconciled", actualTokens: 1_048 });
    // The orphaned 1,048 must count: 1,048 + 2,500 = 3,548 > 3,000.
    await expect(controller.reserve(reserveInput({ turnId: "turn-2" }))).rejects.toMatchObject({
      reason: "user_tokens",
    });
  });

  it("logger failure: a successful call still counts as a request", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const fetchMock = vi.fn(async () =>
      jsonResponse(groqBody({ content: "Ohm's Law: V = I × R." }))
    );
    vi.stubGlobal("fetch", fetchMock);
    const { client, reservations } = ledgerRpcClient({});
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      globalRequestCapPerDay: 1,
    });
    const session = createGroqSession("You are Elecora.", [], "Explain Ohm's Law.", {
      logger: {
        async log() {
          return { ok: false };
        },
      },
      userId: "user-1",
      turnId: "turn-1",
      environment: "preview",
      budget: controller,
    });
    const result = await runProviderTurn(session, {
      budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
    });
    expect(result.text).toContain("Ohm's Law");
    expect(reservations).toHaveLength(1);
    expect(reservations[0]).toMatchObject({ status: "reconciled" });
    // Requests: 0 usage rows + 0 open + 1 orphan + 1 = 2 > 1.
    await expect(controller.reserve(reserveInput({ turnId: "turn-2" }))).rejects.toMatchObject({
      reason: "global_requests",
    });
  });

  it("logger success: the usage row counts and the reconciled row is NOT counted again", async () => {
    process.env.GROQ_API_KEY = "test-key";
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        groqBody({
          content: "Ohm's Law: V = I × R.",
          usage: { prompt_tokens: 822, completion_tokens: 226, total_tokens: 1_048 },
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { client, reservations, usageRows } = ledgerRpcClient({});
    const controller = createBudgetController(client, {
      ...DEFAULT_BUDGET_CONFIG,
      perUserTokenCapPerDay: 4_000,
    });
    const session = createGroqSession("You are Elecora.", [], "Explain Ohm's Law.", {
      // The logger succeeds: record the usage row in the ledger,
      // exactly as the real logger's insert would.
      logger: {
        async log(entry: unknown) {
          const e = entry as {
            userId: string;
            turnId: string;
            provider: string;
            environment: UsageEnvironment;
            totalTokens: number | null;
            roundNo: number;
            attemptNo: number;
          };
          usageRows.push({
            userId: e.userId,
            environment: e.environment,
            totalTokens: e.totalTokens,
            turnId: e.turnId,
            provider: e.provider,
            roundNo: e.roundNo,
            attemptNo: e.attemptNo,
          });
          return { ok: true };
        },
      },
      userId: "user-1",
      turnId: "turn-1",
      environment: "preview",
      budget: controller,
    });
    const result = await runProviderTurn(session, {
      budget: { controller, userId: "user-1", turnId: "turn-1", environment: "preview" },
    });
    expect(result.text).toContain("Ohm's Law");
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]).toMatchObject({ totalTokens: 1_048 });
    expect(reservations).toHaveLength(1);
    expect(reservations[0]).toMatchObject({ status: "reconciled", actualTokens: 1_048 });
    // Usage row only: 1,048 + 2,500 = 3,548 ≤ 4,000 → allowed.
    // Double-counted it would be 1,048 + 1,048 + 2,500 = 4,596.
    await expect(controller.reserve(reserveInput({ turnId: "turn-2" }))).resolves.toBeDefined();
  });
});

// ------------------------------------------------------- route wiring

describe("Copilot route wiring (budget guard)", () => {
  it("builds the budget controller with no argument, threads it into the turn and the session, and maps denial to 429 budget_exceeded", () => {
    const routeSource = readFileSync(
      join(process.cwd(), "src/app/api/copilot/route.ts"),
      "utf8"
    );
    // No argument: production construction uses the service-role
    // client — never the request-scoped user-JWT client.
    expect(routeSource).toContain("createBudgetController()");
    expect(routeSource).not.toContain("createBudgetController(supabase)");
    // The controller reaches both the turn-loop guard and the
    // session's logging context (for Groq retry reserves).
    expect(routeSource).toContain("budget: budgetController");
    expect(routeSource).toContain("budget: { controller: budgetController, userId, turnId, environment }");
    // Denial is caught BEFORE generic provider-error mapping and
    // returned as 429 budget_exceeded with the honest refusal.
    expect(routeSource).toContain("error instanceof BudgetDeniedError");
    expect(routeSource).toContain('"budget_exceeded"');
    expect(routeSource).toContain("BUDGET_REFUSAL_MESSAGE");
    expect(routeSource).toContain("status: 429");
  });
});

// ------------------------------------------------------- migration 0010

describe("migration 0010_ai_budget_control (server-only access)", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/0010_ai_budget_control.sql"),
    "utf8"
  );

  it("states it is NOT applied by the build", () => {
    expect(sql).toContain("NOT APPLIED BY THE BUILD");
  });

  it("creates ai_budget_reservations with the specified columns and checks", () => {
    expect(sql).toContain("create table public.ai_budget_reservations (");
    for (const column of [
      "user_id uuid not null references auth.users(id) on delete cascade",
      "turn_id uuid not null",
      "provider text not null check (provider in ('groq', 'gemini'))",
      "model text not null",
      "environment text not null check (environment in ('production', 'preview', 'development'))",
      "round_no integer not null default 1 check (round_no >= 1)",
      "attempt_no integer not null default 1 check (attempt_no >= 1)",
      "reserved_tokens integer not null check (reserved_tokens > 0)",
      "actual_tokens integer check (actual_tokens is null or actual_tokens >= 0)",
      "status text not null default 'reserved'",
      "check (status in ('reserved', 'reconciled', 'expired', 'failed'))",
      "reconciled_at timestamptz",
    ]) {
      expect(sql, `missing column/constraint: ${column}`).toContain(column);
    }
    expect(sql).toContain("ai_budget_reservations_call_uniq");
    expect(sql).toMatch(
      /unique\s*\(\s*turn_id,\s*provider,\s*round_no,\s*attempt_no\s*\)/i
    );
  });

  it("defines the atomic reserve RPC and the reconcile RPC as plain functions (never SECURITY DEFINER)", () => {
    expect(sql).toContain("create or replace function public.reserve_ai_budget(");
    expect(sql).toContain("create or replace function public.reconcile_ai_budget_reservation(");
    // The header comments say "NOT SECURITY DEFINER" on purpose,
    // so scope the check to the function definitions themselves:
    // a SECURITY DEFINER clause would sit in the header, before
    // the first semicolon of the statement.
    expect(sql).not.toMatch(/create or replace function[^;]*security\s+definer/i);
  });

  it("serialises concurrent reserves with a transaction-scoped advisory lock", () => {
    expect(sql).toContain("pg_advisory_xact_lock(20261201)");
  });

  it("self-cleans stale reservations inside the reserve transaction (TTL expiry)", () => {
    expect(sql).toMatch(/set\s+status\s*=\s*'expired'/i);
    expect(sql).toContain("p_reservation_ttl_minutes");
    expect(sql).toContain("make_interval(mins => p_reservation_ttl_minutes)");
  });

  it("computes daily totals from ai_provider_usage actuals plus open reservations, on the UTC day", () => {
    expect(sql).toContain("from public.ai_provider_usage");
    expect(sql).toContain("date_trunc('day', now() at time zone 'UTC')");
    expect(sql).toContain("where status = 'reserved'");
    for (const reason of ["'global_tokens'", "'global_requests'", "'user_tokens'", "'preview_tokens'"]) {
      expect(sql).toContain(reason);
    }
  });

  it("enables RLS with NO policy for authenticated or anon", () => {
    expect(sql).toMatch(
      /alter table public\.ai_budget_reservations enable row level security;/i
    );
    expect(sql).not.toMatch(/^\s*create\s+policy/im);
  });

  it("grants SELECT/INSERT/UPDATE only to service_role and revokes everything from anon/authenticated", () => {
    expect(sql).toMatch(
      /grant\s+select,\s*insert,\s*update\s+on\s+public\.ai_budget_reservations\s+to\s+service_role/i
    );
    expect(sql).toMatch(
      /revoke\s+all\s+on\s+public\.ai_budget_reservations\s+from\s+anon,\s*authenticated/i
    );
    expect(sql).toMatch(
      /revoke\s+truncate,\s*references,\s*trigger\s+on\s+public\.ai_budget_reservations\s+from\s+anon,\s*authenticated,\s*service_role/i
    );
    expect(sql).not.toMatch(
      /^\s*grant\s+[^;]*on\s+public\.ai_budget_reservations\s+to\s+(authenticated|anon)/im
    );
  });

  it("grants EXECUTE on both RPCs only to service_role", () => {
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.reserve_ai_budget\(/i
    );
    expect(sql).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.reconcile_ai_budget_reservation\(/i
    );
    expect(sql).toMatch(
      /revoke\s+execute\s+on\s+function\s+public\.reserve_ai_budget\([\s\S]*\)\s*from\s+public,\s*anon,\s*authenticated/i
    );
    expect(sql).toMatch(
      /revoke\s+execute\s+on\s+function\s+public\.reconcile_ai_budget_reservation\([\s\S]*\)\s*from\s+public,\s*anon,\s*authenticated/i
    );
  });

  it("grants SELECT on ai_provider_usage to service_role so the reserve RPC can read actuals", () => {
    expect(sql).toMatch(
      /grant\s+select\s+on\s+public\.ai_provider_usage\s+to\s+service_role/i
    );
  });

  it("documents the grant-verification query in its header", () => {
    expect(sql).toContain("information_schema.role_table_grants");
    expect(sql).toContain("information_schema.routine_privileges");
  });
});

// ------------------------------------------------------- migration 0011

describe("migration 0011_ai_budget_orphan_actuals (orphan rule, reserve RPC only)", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase/migrations/0011_ai_budget_orphan_actuals.sql"),
    "utf8"
  );

  it("states it is NOT applied by the build", () => {
    expect(sql).toContain("NOT APPLIED BY THE BUILD");
  });

  it("replaces ONLY the reserve RPC — no table, no reconcile function, no grants or revokes", () => {
    expect(sql).toContain("create or replace function public.reserve_ai_budget(");
    expect(sql).not.toContain(
      "create or replace function public.reconcile_ai_budget_reservation("
    );
    expect(sql).not.toMatch(/^\s*create\s+table/im);
    expect(sql).not.toMatch(/^\s*(grant|revoke)\s/im);
  });

  it("keeps the same signature, advisory lock and TTL self-clean as migration 0010", () => {
    expect(sql).toContain("p_user_id uuid,");
    expect(sql).toContain("p_reservation_ttl_minutes integer");
    expect(sql).toContain("returns table (allowed boolean, reason text, reservation_id uuid)");
    expect(sql).toContain("pg_advisory_xact_lock(20261201)");
    expect(sql).toContain("make_interval(mins => p_reservation_ttl_minutes)");
  });

  it("counts orphaned reconciled actuals: reconciled rows with NO matching usage row", () => {
    expect(sql).toContain("r.status = 'reconciled'");
    expect(sql).toContain("not exists (");
    expect(sql).toContain("from public.ai_provider_usage u");
    for (const clause of [
      "u.turn_id = r.turn_id",
      "u.provider = r.provider",
      "u.round_no = r.round_no",
      "u.attempt_no = r.attempt_no",
    ]) {
      expect(sql, `missing match clause: ${clause}`).toContain(clause);
    }
    for (const name of [
      "v_orphan_tokens",
      "v_orphan_requests",
      "v_user_orphan_tokens",
      "v_preview_orphan_tokens",
    ]) {
      expect(sql, `missing orphan total: ${name}`).toContain(name);
    }
  });

  it("adds the orphan terms to all four cap checks", () => {
    expect(sql).toContain("v_orphan_tokens + p_reserved_tokens");
    expect(sql).toContain("v_orphan_requests + 1");
    expect(sql).toContain("v_user_orphan_tokens + p_reserved_tokens");
    expect(sql).toContain("v_preview_orphan_tokens + p_reserved_tokens");
  });

  it("documents the gap and the orphan rule in its header", () => {
    expect(sql).toContain("THE GAP");
    expect(sql).toContain("THE FIX");
    expect(sql).toContain("orphan");
  });
});
