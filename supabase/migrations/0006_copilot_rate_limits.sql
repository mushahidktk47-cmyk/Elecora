-- P2: shared (Supabase-backed) rate limiting for the AI Copilot.
--
-- The limiter in src/lib/ai/rate-limit.ts was per-instance in-memory
-- (20 messages/hour per user), which is unenforceable on Vercel
-- serverless: every function instance keeps its own counter, so a
-- user spread across instances could send far more than 20
-- messages/hour. The app now keeps one row per user here, so the
-- count is shared across instances.
--
-- Window semantics: a FIXED hourly window anchored at the UTC hour
-- boundary. window_start is the start of the current window and
-- count is how many copilot messages the user has sent in it. The
-- app reads the row, then inserts it (first message) or updates it;
-- when the hour rolls over it resets the row to the new window with
-- count 1. The app never deletes rows, so there is no delete policy
-- or grant. One row per user (primary key on user_id), so the count
-- is per-user only — there is no global cap.
--
-- Like migration 0004, this table ships RLS AND explicit GRANTs to
-- the `authenticated` role in this same file — the grants are not
-- optional: without them Supabase returns 403 (Postgres 42501) on
-- every authenticated write. Until this migration is applied, the
-- route fails open (the shared check returns null and the request
-- is allowed through the in-memory fallback), so the Copilot keeps
-- working but the limit is not enforced across instances.
--
-- This file is NOT applied by the build. Apply it in the Supabase
-- SQL Editor, then verify the grants with:
--   select grantee, privilege_type from information_schema.role_table_grants
--   where table_name = 'copilot_rate_limits';
-- and test a real authenticated copilot message through the app.

-- ---------------------------------------------------------- copilot_rate_limits
create table public.copilot_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0)
);

alter table public.copilot_rate_limits enable row level security;

create policy "Users can view their own copilot rate limit"
  on public.copilot_rate_limits for select using (auth.uid() = user_id);
create policy "Users can insert their own copilot rate limit"
  on public.copilot_rate_limits for insert with check (auth.uid() = user_id);
create policy "Users can update their own copilot rate limit"
  on public.copilot_rate_limits for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.copilot_rate_limits to authenticated;
