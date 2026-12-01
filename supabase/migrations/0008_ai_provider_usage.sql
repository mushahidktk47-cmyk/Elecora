-- P0-3: AI usage accounting for the Copilot.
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
-- Security: server-side writes ONLY, from the Copilot API route
-- (the route's request-scoped Supabase client, the signed-in
-- user's own JWT). RLS allows INSERT for `authenticated` with the
-- check `auth.uid() = user_id` — and NOTHING else: there is no
-- SELECT / UPDATE / DELETE policy for `authenticated`, so usage
-- rows are readable only by the project owner via the Supabase
-- dashboard / service role. The app never reads this table. Grant
-- is INSERT only, in this same file — the grants are not optional:
-- without them Supabase returns 403 (Postgres 42501) on every
-- authenticated write. Until this migration is applied, the
-- usage logger's inserts fail and the logger swallows the failure,
-- so the Copilot keeps working unlogged.
--
-- This file is NOT applied by the build. Apply it in the Supabase
-- SQL Editor (Production project AND the staging project once it
-- exists), then verify the grants with:
--   select grantee, privilege_type from information_schema.role_table_grants
--   where table_name = 'ai_provider_usage';
-- and test a real authenticated copilot message through the app,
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
  created_at timestamptz not null default now()
);

alter table public.ai_provider_usage enable row level security;

create policy "Users can insert their own AI provider usage"
  on public.ai_provider_usage for insert with check (auth.uid() = user_id);

-- Deliberately no SELECT / UPDATE / DELETE policy for
-- `authenticated`: usage rows are accounting data, readable only
-- by the project owner (dashboard / service role).

create index ai_provider_usage_user_created_idx
  on public.ai_provider_usage (user_id, created_at desc);
create index ai_provider_usage_turn_idx
  on public.ai_provider_usage (turn_id);

grant insert on public.ai_provider_usage to authenticated;
