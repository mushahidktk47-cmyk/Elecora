-- P0-3: AI usage accounting for the Copilot.
-- CORRECTED 1 Dec 2026 (before first application — this file was
-- never applied): the original version granted INSERT to
-- `authenticated` with an RLS policy `auth.uid() = user_id`, which
-- would have let ANY signed-in user insert fabricated usage rows
-- directly through the Supabase API with their own JWT. That is
-- fixed here: writes are server-side ONLY, through the service-role
-- key, and no ordinary user has any access to this table at all.
--
-- One row per ACTUAL provider API call (Groq or Gemini), including
-- retries — normal assistant calls, tool-call rounds, final
-- responses, and retried attempts each get their own row. Each row
-- stores the token counts the provider actually returned
-- (Groq `usage.prompt_tokens` / `usage.completion_tokens` /
-- `usage.total_tokens`; Gemini `usageMetadata.promptTokenCount` /
-- `candidatesTokenCount` / `totalTokenCount`), the model, the
-- provider, the deployment environment, the request duration, and
-- the status — plus which turn (`turn_id`), round (`round_no`)
-- and attempt (`attempt_no`) the call belongs to.
--
-- What is NOT stored: no prompt text, no response text, no
-- request/response bodies. Only counts and metadata. A call whose
-- provider response carried no usable usage object is still
-- recorded, with NULL token counts and `usage_missing = true`.
--
-- SECURITY (server-side writes only):
-- * RLS is enabled, and there is deliberately NO policy for
--   `authenticated` or `anon` — no SELECT, INSERT, UPDATE or
--   DELETE policy for either role. A direct PostgREST insert
--   attempt with a user JWT is denied.
-- * `service_role` BYPASSES RLS in Supabase, so access is
--   governed by the GRANT below, not by a policy: only the
--   server-side usage logger (which builds its client with
--   SUPABASE_SERVICE_ROLE_KEY) can insert rows.
-- * INSERT is explicitly revoked from `anon` and `authenticated`
--   (defensive — a new table has no grants by default, but the
--   revoke documents the intent).
-- * Rows are readable only by the project owner via the Supabase
--   dashboard / service role. The app never reads this table.
--
-- UNIQUENESS: `ai_provider_usage_call_uniq` on
-- (turn_id, provider, round_no, attempt_no) — one of those tuples
-- is exactly one HTTP call (a retried attempt has a different
-- attempt_no, a different round has a different round_no), so the
-- same call can never be recorded twice. The logger treats a
-- unique-violation insert as a handled failure, never a retry.
--
-- This file is NOT applied by the build. Apply it in the Supabase
-- SQL Editor (Production project AND the staging project once it
-- exists), then verify with:
--   select grantee, privilege_type from information_schema.role_table_grants
--   where table_name = 'ai_provider_usage';
-- (expect INSERT for service_role only) and confirm a direct
-- PostgREST insert as an ordinary authenticated user is denied,
-- then test a real authenticated copilot message through the app,
-- confirming one row per provider call appears in the table.

-- ---------------------------------------------------------- ai_provider_usage
create table public.ai_provider_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  turn_id uuid not null,
  provider text not null check (provider in ('groq', 'gemini')),
  model text not null,
  environment text not null check (environment in ('production', 'preview', 'development')),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  total_tokens integer check (total_tokens is null or total_tokens >= 0),
  duration_ms integer not null check (duration_ms >= 0),
  status text not null check (status in ('success', 'error', 'timeout', 'rate_limited')),
  http_status integer,
  round_no integer not null default 1 check (round_no >= 1),
  attempt_no integer not null default 1 check (attempt_no >= 1),
  usage_missing boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  constraint ai_provider_usage_call_uniq unique (turn_id, provider, round_no, attempt_no)
);

alter table public.ai_provider_usage enable row level security;

-- Deliberately NO policy for `authenticated` or `anon` on this
-- table: usage rows are accounting data written only by the
-- server-side logger with the service-role key (which bypasses
-- RLS), and readable only by the project owner (dashboard /
-- service role).

create index ai_provider_usage_user_created_idx
  on public.ai_provider_usage (user_id, created_at desc);
create index ai_provider_usage_turn_idx
  on public.ai_provider_usage (turn_id);

-- Defensive revoke: no direct client access, ever.
revoke insert on public.ai_provider_usage from anon, authenticated;

-- The ONLY insert grant: the server-side logger's service-role client.
grant insert on public.ai_provider_usage to service_role;
