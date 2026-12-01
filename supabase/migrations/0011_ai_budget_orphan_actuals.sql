-- P0-4 follow-up: count orphaned reconciled actuals in the budget totals.
--
-- THIS FILE IS NOT APPLIED BY THE BUILD. Apply it in the Supabase
-- SQL Editor (the shared project — Preview and Production share
-- the database), then verify with the queries in its header. Until
-- it is applied, the reserve RPC is still the migration-0010
-- version, and the gap below remains open on any deployment
-- running the P0-4 code.
--
-- THE GAP (found 2 Dec 2026, pre-merge check): the migration-0010
-- reserve RPC computes daily totals from ai_provider_usage
-- ACTUALS plus open ('reserved') reservations only. Reconciled
-- reservations' actual_tokens were never summed — they were
-- documented as "audit data only". But the turn loop reconciles
-- unconditionally from the reply's in-memory token count, and the
-- P0-3 usage logger swallows insert failures by design
-- ({ok:false}, never throws). So when a provider call succeeds
-- but its usage row is never written, the reservation is still
-- reconciled — and that call's tokens AND that request vanish
-- from the daily totals. Repeated logging failures would let
-- usage pass the caps invisibly.
--
-- THE FIX (Option A — orphaned actuals, this file): the reserve
-- RPC ALSO counts reconciled reservations whose actual tokens
-- have NO matching ai_provider_usage row, matched on the call
-- identity (turn_id, provider, round_no, attempt_no):
-- * TOKENS: sum(actual_tokens) over those orphaned reconciled
--   reservations, added to the global, per-user and Preview
--   token totals.
-- * REQUESTS: the count of those orphaned reconciled
--   reservations, added to the global request total.
-- When a matching usage row EXISTS, the usage row is the source
-- of truth and the reconciled row is NOT counted again — no
-- double-counting. A reconciled row with actual 0 (failed call,
-- or provider returned no usage) contributes 0 tokens; it still
-- counts as one request when orphaned, because it was a real
-- provider call. A usage row that exists with NULL total_tokens
-- contributes 0 from the usage side (sum ignores NULLs) and its
-- reconciled row is excluded by the match — also 0.
-- The usage-side match is deliberately NOT day-scoped: a usage
-- row for that call identity anywhere means "logged". The
-- reconciled set itself is day-scoped by the reservation's
-- created_at, like every other total in the function.
-- Why here and not in the app: the RPC is the single place
-- totals are computed, so the fix covers every path (turn-loop
-- attempt 1 and session retries) with no app-behaviour change,
-- whatever the reason the usage row is missing. Gating
-- reconcile on logger success was rejected: the hold would
-- expire after the TTL and the tokens would still vanish.
-- Failing the user's answer over a logging failure was rejected
-- (P0-3's never-break-the-Copilot rule).
--
-- WHAT THIS FILE DOES: exactly one thing — it replaces the
-- reserve_ai_budget function (CREATE OR REPLACE, same signature,
-- same caps arguments, same advisory lock, same TTL self-clean,
-- same check order). It does NOT touch the table, the reconcile
-- function, any grant, revoke, policy, or index: the function
-- keeps the EXECUTE grant it already has (service_role only).
--
-- VERIFY AFTER APPLYING (Supabase SQL Editor, as the owner):
--   select proname, pg_get_function_identity_arguments(oid)
--     from pg_proc where proname = 'reserve_ai_budget';
--   -- expect the same 13-argument signature as migration 0010.
--   -- Then run the live orphan proof (see the P0-4 gap-fix
--   -- report): create an orphaned reconciled reservation and
--   -- confirm the next reserve for the same user counts it.

-- ------------------------------------------------- reserve_ai_budget
-- Atomically reserve an estimated token hold for ONE provider
-- call, or deny it. Returns one row: allowed, a deny reason
-- (null when allowed), and the reservation id (null when denied).
-- Deny reasons: 'global_tokens', 'global_requests',
-- 'user_tokens', 'preview_tokens', 'duplicate'.
-- Orphaned actuals (migration 0011): reconciled reservations
-- with NO matching ai_provider_usage row count their
-- actual_tokens (and one request) toward the totals; when a
-- matching usage row exists, only the usage row counts.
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
  v_orphan_tokens integer;
  v_orphan_requests integer;
  v_user_orphan_tokens integer;
  v_preview_orphan_tokens integer;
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

  -- ORPHANED ACTUALS (P0-4 gap fix, migration 0011): a reconciled
  -- reservation whose actual tokens have NO matching
  -- ai_provider_usage row — the provider call succeeded but its
  -- usage row was never written (the P0-3 logger failed and was
  -- swallowed by design). The reconciled row's actual_tokens is
  -- the only surviving record of that call, so it must count
  -- toward the caps. The match is on the call identity
  -- (turn_id, provider, round_no, attempt_no); the usage-side
  -- match is deliberately NOT day-scoped (a usage row for that
  -- call identity anywhere means "logged"). When a matching usage
  -- row EXISTS, the usage row is the source of truth and the
  -- reconciled row is NOT counted again. A reconciled row with
  -- actual 0 contributes 0 tokens; it still counts as one request
  -- when orphaned, because it was a real provider call.
  select coalesce(sum(actual_tokens), 0), count(*)
    into v_orphan_tokens, v_orphan_requests
    from public.ai_budget_reservations r
   where r.status = 'reconciled'
     and r.created_at >= v_day_start
     and not exists (
       select 1 from public.ai_provider_usage u
        where u.turn_id = r.turn_id
          and u.provider = r.provider
          and u.round_no = r.round_no
          and u.attempt_no = r.attempt_no
     );

  select coalesce(sum(actual_tokens), 0)
    into v_user_orphan_tokens
    from public.ai_budget_reservations r
   where r.status = 'reconciled'
     and r.created_at >= v_day_start
     and r.user_id = p_user_id
     and not exists (
       select 1 from public.ai_provider_usage u
        where u.turn_id = r.turn_id
          and u.provider = r.provider
          and u.round_no = r.round_no
          and u.attempt_no = r.attempt_no
     );

  select coalesce(sum(actual_tokens), 0)
    into v_preview_orphan_tokens
    from public.ai_budget_reservations r
   where r.status = 'reconciled'
     and r.created_at >= v_day_start
     and r.environment = 'preview'
     and not exists (
       select 1 from public.ai_provider_usage u
        where u.turn_id = r.turn_id
          and u.provider = r.provider
          and u.round_no = r.round_no
          and u.attempt_no = r.attempt_no
     );

  -- CHECKS, in order. Each adds this call's hold to the day's
  -- actuals plus the open holds plus the orphaned reconciled
  -- actuals, and denies when the cap would be exceeded. The
  -- request cap counts calls, not tokens: one open reservation
  -- is one call in flight, and one orphaned reconciled
  -- reservation is one call whose usage row never arrived.
  if v_global_tokens + v_open_tokens + v_orphan_tokens + p_reserved_tokens > p_global_token_cap then
    return query select false, 'global_tokens'::text, null::uuid;
    return;
  end if;

  if v_global_requests + v_open_requests + v_orphan_requests + 1 > p_global_request_cap then
    return query select false, 'global_requests'::text, null::uuid;
    return;
  end if;

  if v_user_tokens + v_user_open_tokens + v_user_orphan_tokens + p_reserved_tokens > p_user_token_cap then
    return query select false, 'user_tokens'::text, null::uuid;
    return;
  end if;

  -- Preview and Production share the Groq allowance and the
  -- database, so Preview gets its own smaller sub-budget: test
  -- traffic can never eat Production's allowance.
  if p_environment = 'preview'
     and v_preview_tokens + v_preview_open_tokens + v_preview_orphan_tokens + p_reserved_tokens > p_preview_token_cap then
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
