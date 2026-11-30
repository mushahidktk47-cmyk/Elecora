-- QA fix (1 Dec 2026): practice_attempts needs DELETE.
--
-- "Clear practice history" failed on every click with
-- "Could not clear your practice history." Migration 0004 gave
-- practice_attempts only select/insert policies and grants — no
-- DELETE policy and no DELETE grant for `authenticated` — so the
-- server action's delete was blocked at both layers. Collections,
-- notes and courses all have all four commands (verified live in
-- the SQL Editor, 1 Dec 2026), which is why their deletes work.
-- The app never updates practice_attempts rows, so only DELETE
-- is added here.
--
-- Apply it in the Supabase SQL Editor, then verify with:
--   select policyname, cmd from pg_policies where tablename = 'practice_attempts';
--   select grantee, privilege_type from information_schema.role_table_grants
--   where table_name = 'practice_attempts';

create policy "Users can delete their own practice attempts"
  on public.practice_attempts for delete using (auth.uid() = user_id);

grant delete on public.practice_attempts to authenticated;
