-- QA fix (30 Nov 2026): lesson_progress needs UPDATE.
--
-- "Mark as complete" failed on every click — even the first one —
-- with "Could not mark the lesson complete." The action upserts
-- (insert ... on conflict (user_id, lesson_slug) do update), and
-- Postgres executes that statement as an UPDATE whenever the row
-- already exists — but migration 0004 granted lesson_progress only
-- select, insert, delete, with no UPDATE policy at all. The upsert
-- therefore failed with 42501 (insufficient_privilege) on every
-- attempt, including the first mark of a fresh lesson.
--
-- This file adds the missing UPDATE grant and policy, in the same
-- style as migration 0004. Apply it in the Supabase SQL Editor.
-- No other table needs a change: lesson_progress is the only table
-- the app upserts (grep "\.upsert(" over src/ to confirm), and
-- every other table the app updates already has its UPDATE grant
-- and policy in 0004.

create policy "Users can update their own lesson progress"
  on public.lesson_progress for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant update on public.lesson_progress to authenticated;
