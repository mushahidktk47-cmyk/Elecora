-- P0-4: AI budget protection for the Copilot.
--
-- THIS FILE IS NOT APPLIED BY THE BUILD. Apply it in the Supabase
-- SQL Editor (the shared project — Preview and Production share
-- the database, and the `environment` column keeps Preview on its
-- own sub-budget), then verify with the query at the bottom of
-- this file. Until it is applied, the Copilot REFUSES every
-- request with 429 `budget_exceeded`: the reserve RPC is missing,
-- so the budget controller fails CLOSED. That is the guarantee
-- working, not a bug — the existing usage-accounting Preview
-- deployment (P0-3 only) is unaffected.
--
-- DESIGN (see src/lib/ai/budget.ts for the app side):
-- * One row per provider call in `ai_budget_reservations`, keyed
--   by the same (turn_id, provider, round_no, attempt_no) identity
--   as the P0-3 `ai_provider_usage` rows, so a reservation and its
--   usage row always refer to the same call. A reservation holds
--   an estimated 2,500 tokens BEFORE the provider is called; after
--   the call it is reconciled to the actual tokens returned (0
--   when the provider returned none). Reconciled rows are audit
--   data only — daily totals are computed from ai_provider_usage
--   ACTUALS (source of truth) PLUS open ('reserved') reservations,
--   so a reconciled row is never double-counted.
-- * `reserve_ai_budget` is ONE atomic transaction: it takes a
--   transaction-scoped advisory lock FIRST (see below), expires
--   stale reservations, computes today's UTC totals, checks the
--   global token cap, the global request cap, the per-user token
--   cap, and (for Preview) the Preview sub-budget, and only then
--   inserts the reservation. Caps are passed in as arguments so
--   the app's env-var config stays the single source of truth.
-- * ADVISORY LOCK: `pg_advisory_xact_lock(20261201)` at the start
--   of the reserve function serialises concurrent reserves, so
--   the check-then-insert cannot race: two requests arriving at
--   the same instant are ordered, and the second sees the first's
--   reservation in its totals. The key 20261201 is fixed and
--   unique to this function (the P0-4 build date, 1 Dec 2026 —
--   any fixed key works as long as no other function uses it).
--   The lock is transaction-scoped (xact): it is released
--   automatically at commit/rollback, so it can never get stuck.
-- * TTL: a reservation that is never reconciled (request dies
--   mid-flight, timeout, crash) is marked `expired` by the
--   reserve RPC itself once it is older than the TTL (15 minutes
--   by default, passed in as an argument), so a dead request
--   cannot hold budget forever. Expired rows are excluded from
--   the totals.
-- * FAIL-CLOSED: the app rejects the AI request (429
--   `budget_exceeded`, no provider call) when the reserve RPC
--   errors, the tables/function are missing, or the reserve is
--   denied. The ONLY deliberate exception is a failed RECONCILE
--   after the provider already answered: the answer is not failed
--   over bookkeeping, the failure is logged server-side, and the
--   reservation is left to expire via TTL.
-- * MEASURED FIGURES (1 Dec 2026, Groq openai/gpt-oss-120b):
--   plain question 1,007 tokens (1 call); calculator-assisted
--   question 2,370 tokens across 2 calls (round 1: 1,125; round 2:
--   1,245); largest single call 1,245. The 2,500-token estimate
--   covers that largest call with ~2x headroom. The per-user cap
--   of 6,400 tokens is ≈2.7 calculator-assisted questions
--   (2 × 2,370 = 4,740, leaving 1,660) and ≈6 plain questions
--   (6 × 1,007 = 6,042) — NOT "3 questions". And the honest
--   consequence of the 2,500 hold: a user who has spent 4,740
--   actual tokens on two calculator-assisted turns is denied a
--   third turn's first call, because 4,740 + 2,500 = 7,240 >
--   6,400. The effective limit is tighter than the actuals-based
--   ≈2.7 turns.
-- * PUBLISHED vs VERIFIED: the global soft caps (160,000
--   tokens/day, 800 requests/day) are 80% of Groq's PUBLISHED
--   free-tier limits (200,000/day, 1,000/day), which are NOT
--   verified for this account (P0-15 still open). The 80%
--   headroom is the safety margin for that uncertainty.
--
-- SECURITY (server-side only — the 0008/0009 pattern exactly):
-- * RLS is enabled, and there is deliberately NO policy for
--   `authenticated` or `anon` — no SELECT, INSERT, UPDATE or
--   DELETE policy for either role.
-- * `service_role` BYPASSES RLS in Supabase, so access is
--   governed by the GRANTs below, not by a policy: only the
--   server-side budget controller (SUPABASE_SERVICE_ROLE_KEY)
--   can call the RPCs, and the RPCs (plain functions, NOT
--   SECURITY DEFINER) run with the caller's service-role
--   privileges. EXECUTE on both functions is revoked from
--   PUBLIC/anon/authenticated and granted only to service_role,
--   so the functions cannot be called through the PostgREST RPC
--   endpoint with a user JWT.
-- * The reserve RPC reads `ai_provider_usage` actuals, so this
--   file grants SELECT on that table to service_role. That does
--   NOT change the P0-3 logger: it still inserts only, and
--   anon/authenticated still hold nothing on that table.
-- * Rows are readable only by the project owner via the Supabase
--   dashboard / service role. The app never reads this table.
--
-- STATUSES: 'reserved' (open hold — counts toward the totals),
-- 'reconciled' (provider call finished, actual_tokens recorded —
-- audit only), 'expired' (TTL cleanup — never counted), 'failed'
-- (reserved for operational use: an operator may mark a
-- reservation that must never count, e.g. a disputed double
-- charge, without deleting audit data; the app never writes it).
--
-- UNIQUENESS: `ai_budget_reservations_call_uniq` on
-- (turn_id, provider, round_no, attempt_no) — the same attempt
-- cannot reserve twice. A second reserve for the same attempt
-- returns allowed=false with reason 'duplicate' (fail-closed).
--
-- VERIFY AFTER APPLYING (Supabase SQL Editor, as the owner):
--   select grantee, privilege_type
--     from information_schema.role_table_grants
--     where table_name = 'ai_budget_reservations';
--   -- expect SELECT, INSERT, UPDATE for service_role only.
--   select routine_name, grantee, privilege_type
--     from information_schema.routine_privileges
--     where routine_name in ('reserve_ai_budget',
--                            'reconcile_ai_budget_reservation');
--   -- expect EXECUTE for service_role only.
--   -- Then confirm a direct PostgREST RPC call as an ordinary
--   -- authenticated user is denied, and a real Copilot message
--   -- creates one reservation per provider call, reconciled to
--   -- the actual token counts.

-- ------------------------------------------- ai_budget_reservations
create table public.ai_budget_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  turn_id uuid not null,
  provider text not null check (provider in ('groq', 'gemini')),
  model text not null,
  environment text not null check (environment in ('production', 'preview', 'development')),
  round_no integer not null default 1 check (round_no >= 1),
  attempt_no integer not null default 1 check (attempt_no >= 1),
  reserved_tokens integer not null check (reserved_tokens > 0),
  actual_tokens integer check (actual_tokens is null or actual_tokens >= 0),
  status text not null default 'reserved'
    check (status in ('reserved', 'reconciled', 'expired', 'failed')),
  created_at timestamptz not null default now(),
  reconciled_at timestamptz,
  constraint ai_budget_reservations_call_uniq unique (turn_id, provider, round_no, attempt_no)
);

alter table public.ai_budget_reservations enable row level security;

-- Deliberately NO policy for `authenticated` or `anon` on this
-- table: reservations are accounting data written only by the
-- server-side budget controller with the service-role key (which
-- bypasses RLS), and readable only by the project owner
-- (dashboard / service role).

create index ai_budget_reservations_user_created_idx
  on public.ai_budget_reservations (user_id, created_at desc);
create index ai_budget_reservations_turn_idx
  on public.ai_budget_reservations (turn_id);
-- The open-hold scan (TTL expiry + daily totals) only ever reads
-- 'reserved' rows, so a partial index keeps it small.
create index ai_budget_reservations_open_idx
  on public.ai_budget_reservations (created_at)
  where status = 'reserved';

-- Defensive revoke: no direct client access, ever.
revoke all on public.ai_budget_reservations from anon, authenticated;

-- The RPCs below run as the caller (service_role) and need these
-- to read totals, insert holds, and reconcile/expire them.
grant select, insert, update on public.ai_budget_reservations to service_role;

-- Same tidy-up as migration 0009: TRUNCATE / REFERENCES / TRIGGER
-- are not reachable through the API, but they are not needed.
revoke truncate, references, trigger on public.ai_budget_reservations from anon, authenticated, service_role;

-- The reserve RPC reads P0-3 actuals to compute daily totals.
-- SELECT only, service_role only: the usage logger's behaviour is
-- unchanged (it still inserts only), and anon/authenticated still
-- hold nothing on ai_provider_usage.
grant select on public.ai_provider_usage to service_role;

-- ------------------------------------------------- reserve_ai_budget
-- Atomically reserve an estimated token hold for ONE provider
-- call, or deny it. Returns one row: allowed, a deny reason
-- (null when allowed), and the reservation id (null when denied).
-- Deny reasons: 'global_tokens', 'global_requests',
-- 'user_tokens', 'preview_tokens', 'duplicate'.
create or replace function public.reserve_ai_budget(
  p_user_id uuid,
  p_turn_id uuid,
  p_provider text,
  p_model text,
  p_environment text,
  p_round_no integer,
  p_attempt_no integer,
  p_reserved_tokens integer,
  p_global_token_cap integer,
  p_global_request_cap integer,
  p_user_token_cap integer,
  p_preview_token_cap integer,
  p_reservation_ttl_minutes integer
)
returns table (allowed boolean, reason text, reservation_id uuid)
language plpgsql
as $$
declare
  -- UTC calendar day: now() at UTC, truncated to midnight, back
  -- to timestamptz — explicit, never the server's local timezone.
  v_day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_global_tokens integer;
  v_global_requests integer;
  v_user_tokens integer;
  v_preview_tokens integer;
  v_open_tokens integer;
  v_open_requests integer;
  v_user_open_tokens integer;
  v_preview_open_tokens integer;
  v_reservation_id uuid;
begin
  -- SERIALISE concurrent reserves. Transaction-scoped: released
  -- automatically at commit/rollback, so it can never get stuck.
  -- Without this, two requests arriving together could both pass
  -- the checks against the same totals and both insert, blowing
  -- past a cap. Key 20261201 is fixed and unique to this function
  -- (P0-4 build date, 1 Dec 2026).
  perform pg_advisory_xact_lock(20261201);

  -- TTL SELF-CLEAN: unreconciled reservations older than the TTL
  -- are dead requests (died mid-flight, timeout, crash). Mark
  -- them expired inside this same transaction, so they stop
  -- counting toward the totals and can never hold budget forever.
  update public.ai_budget_reservations
     set status = 'expired'
   where status = 'reserved'
     and created_at < now() - make_interval(mins => p_reservation_ttl_minutes);

  -- ACTUALS (source of truth): one ai_provider_usage row per real
  -- provider call, written by the P0-3 logger. Failed calls carry
  -- NULL total_tokens and add nothing; the request count counts
  -- every logged call, success or failure.
  select coalesce(sum(total_tokens), 0), count(*)
    into v_global_tokens, v_global_requests
    from public.ai_provider_usage
   where created_at >= v_day_start;

  select coalesce(sum(total_tokens), 0)
    into v_user_tokens
    from public.ai_provider_usage
   where created_at >= v_day_start
     and user_id = p_user_id;

  select coalesce(sum(total_tokens), 0)
    into v_preview_tokens
    from public.ai_provider_usage
   where created_at >= v_day_start
     and environment = 'preview';

  -- OPEN HOLDS: fresh, unreconciled reservations still count —
  -- they are calls in flight (or dead ones the TTL has not
  -- cleaned yet). Reconciled/expired/failed rows are audit data
  -- and are never counted again.
  select coalesce(sum(reserved_tokens), 0), count(*)
    into v_open_tokens, v_open_requests
    from public.ai_budget_reservations
   where status = 'reserved'
     and created_at >= v_day_start;

  select coalesce(sum(reserved_tokens), 0)
    into v_user_open_tokens
    from public.ai_budget_reservations
   where status = 'reserved'
     and created_at >= v_day_start
     and user_id = p_user_id;

  select coalesce(sum(reserved_tokens), 0)
    into v_preview_open_tokens
    from public.ai_budget_reservations
   where status = 'reserved'
     and created_at >= v_day_start
     and environment = 'preview';

  -- CHECKS, in order. Each adds this call's hold to the day's
  -- actuals plus the open holds, and denies when the cap would
  -- be exceeded. The request cap counts calls, not tokens: one
  -- open reservation is one call in flight.
  if v_global_tokens + v_open_tokens + p_reserved_tokens > p_global_token_cap then
    return query select false, 'global_tokens'::text, null::uuid;
    return;
  end if;

  if v_global_requests + v_open_requests + 1 > p_global_request_cap then
    return query select false, 'global_requests'::text, null::uuid;
    return;
  end if;

  if v_user_tokens + v_user_open_tokens + p_reserved_tokens > p_user_token_cap then
    return query select false, 'user_tokens'::text, null::uuid;
    return;
  end if;

  -- Preview and Production share the Groq allowance and the
  -- database, so Preview gets its own smaller sub-budget: test
  -- traffic can never eat Production's allowance.
  if p_environment = 'preview'
     and v_preview_tokens + v_preview_open_tokens + p_reserved_tokens > p_preview_token_cap then
    return query select false, 'preview_tokens'::text, null::uuid;
    return;
  end if;

  -- ALLOWED: insert the hold. A second reserve for the same
  -- attempt (same turn/provider/round/attempt) is a duplicate —
  -- deny it fail-closed instead of double-holding budget.
  insert into public.ai_budget_reservations
    (user_id, turn_id, provider, model, environment, round_no, attempt_no, reserved_tokens)
  values
    (p_user_id, p_turn_id, p_provider, p_model, p_environment, p_round_no, p_attempt_no, p_reserved_tokens)
  on conflict (turn_id, provider, round_no, attempt_no) do nothing
  returning id into v_reservation_id;

  if v_reservation_id is null then
    return query select false, 'duplicate'::text, null::uuid;
    return;
  end if;

  return query select true, null::text, v_reservation_id;
end;
$$;

-- --------------------------------- reconcile_ai_budget_reservation
-- Reconcile one reservation to the actual tokens the provider
-- returned (0 when it returned none). Returns true when an open
-- reservation matched and was reconciled, false when none did
-- (already reconciled, already expired, or never reserved — the
-- app logs that and does NOT fail the user's answer over it).
create or replace function public.reconcile_ai_budget_reservation(
  p_turn_id uuid,
  p_provider text,
  p_round_no integer,
  p_attempt_no integer,
  p_actual_tokens integer
)
returns boolean
language plpgsql
as $$
begin
  update public.ai_budget_reservations
     set status = 'reconciled',
         actual_tokens = p_actual_tokens,
         reconciled_at = now()
   where turn_id = p_turn_id
     and provider = p_provider
     and round_no = p_round_no
     and attempt_no = p_attempt_no
     and status = 'reserved';
  return found;
end;
$$;

-- RPC access is service-role only. Plain functions (NOT SECURITY
-- DEFINER) run with the caller's privileges, so the EXECUTE grant
-- — not a policy — is what authorises the server-side controller,
-- and a user JWT cannot call these through PostgREST at all.
revoke execute on function public.reserve_ai_budget(uuid, uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.reserve_ai_budget(uuid, uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer)
  to service_role;

revoke execute on function public.reconcile_ai_budget_reservation(uuid, text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.reconcile_ai_budget_reservation(uuid, text, integer, integer, integer)
  to service_role;
