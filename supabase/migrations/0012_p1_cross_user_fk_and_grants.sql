-- Migration 0012: P1 cross-user FK references + leftover grants
-- Prepared 30 Dec 2026. NOT APPLIED. Mushahid approves final SQL first.
-- Design reviewed with Claude 30 Dec 2026 (consultation 3).
--
-- Proven holes (isolation matrix 206/206, 30 Dec 2026): a signed-in
-- user could insert/update rows referencing ANOTHER user's rows because
-- INSERT/UPDATE policies check only the caller's own user_id:
--   verified_blocks.saved_calculation_id  (slot occupation, X1/X1U)
--   verified_blocks.parent_block_id       (RESTRICT deletion DoS, X6)
--   saved_calculation_courses.saved_calculation_id / .course_id (X2)
--   notes/assignments/study_tasks/flashcards.course_id (X3/X3U/X5)
-- Fix: composite foreign keys (ref_id, user_id) -> parent (id, user_id),
-- keeping the OLD constraint names and exact ON DELETE clauses captured
-- from the live catalog 30 Dec 2026. Composite FKs also bind service-role
-- writes. user_id is NOT NULL on every child table below (verified in
-- migrations 0001/0002/0004), so the FK is never skipped for a null owner;
-- optional course_id/parent_block_id nulls still skip correctly.
--
-- NOT changed here:
-- - verified_blocks UPDATE grant: app code updates title/note
--   (src/lib/workspace/blocks.ts updateVerifiedBlock), so UPDATE stays.
--   Cross-user repointing is blocked by the composite FKs instead.
-- - ai_messages / collection_items: no user_id column; EXISTS policies
--   guard insert, and there is no UPDATE policy/grant (matrix W1: 403
--   42501). No composite FK possible or needed.
-- - service_role grants: left alone (Claude condition).
-- - Direct INSERT on verified_blocks with fabricated numbers: known
--   issue, documented; fix before any sharing feature.
--
-- Apply guidance: run inside ONE transaction (Supabase SQL editor wraps
-- a multi-statement run in a transaction only if sent as one batch --
-- verify; otherwise wrap manually). NO commit statement in this file.
-- Dry-run first: begin; <this file> <down file> rollback;
-- Pre-checks before applying (parent browser):
--   select version();                       -- need PG15+ for
--                                           -- ON DELETE SET NULL (course_id)
--   cross-attached rows must be zero for every link below, e.g.
--   select count(*) from verified_blocks c
--     join saved_calculations p on p.id = c.saved_calculation_id
--     where c.user_id <> p.user_id;         -- repeat per link; all zero
-- If any cross-attached row exists, this migration will FAIL on FK
-- validation (23503) and roll back -- clean those rows first.

-- 1. Unique (id, user_id) on referenced tables -------------------------
alter table public.saved_calculations
  add constraint saved_calculations_id_user_id_key unique (id, user_id);
alter table public.verified_blocks
  add constraint verified_blocks_id_user_id_key unique (id, user_id);
alter table public.courses
  add constraint courses_id_user_id_key unique (id, user_id);
-- ai_conversations / collections: NOT needed (EXISTS-policy guarded,
-- no user_id on child; see header).

-- 2. Composite FKs, old names, exact ON DELETE clauses -----------------
-- verified_blocks -> saved_calculations (was ON DELETE CASCADE)
alter table public.verified_blocks
  drop constraint verified_blocks_saved_calculation_id_fkey,
  add constraint verified_blocks_saved_calculation_id_fkey
    foreign key (saved_calculation_id, user_id)
    references public.saved_calculations (id, user_id)
    on delete cascade;

-- verified_blocks -> verified_blocks parent (was ON DELETE RESTRICT)
alter table public.verified_blocks
  drop constraint verified_blocks_parent_block_id_fkey,
  add constraint verified_blocks_parent_block_id_fkey
    foreign key (parent_block_id, user_id)
    references public.verified_blocks (id, user_id)
    on delete restrict;

-- saved_calculation_courses -> saved_calculations (was CASCADE)
alter table public.saved_calculation_courses
  drop constraint saved_calculation_courses_saved_calculation_id_fkey,
  add constraint saved_calculation_courses_saved_calculation_id_fkey
    foreign key (saved_calculation_id, user_id)
    references public.saved_calculations (id, user_id)
    on delete cascade;

-- saved_calculation_courses -> courses (was CASCADE)
alter table public.saved_calculation_courses
  drop constraint saved_calculation_courses_course_id_fkey,
  add constraint saved_calculation_courses_course_id_fkey
    foreign key (course_id, user_id)
    references public.courses (id, user_id)
    on delete cascade;

-- notes / assignments / study_tasks / flashcards -> courses
-- (was ON DELETE SET NULL; column form so user_id is never nulled.
--  Requires PostgreSQL 15+ -- confirm select version() first.)
alter table public.notes
  drop constraint notes_course_id_fkey,
  add constraint notes_course_id_fkey
    foreign key (course_id, user_id)
    references public.courses (id, user_id)
    on delete set null (course_id);

alter table public.assignments
  drop constraint assignments_course_id_fkey,
  add constraint assignments_course_id_fkey
    foreign key (course_id, user_id)
    references public.courses (id, user_id)
    on delete set null (course_id);

alter table public.study_tasks
  drop constraint study_tasks_course_id_fkey,
  add constraint study_tasks_course_id_fkey
    foreign key (course_id, user_id)
    references public.courses (id, user_id)
    on delete set null (course_id);

alter table public.flashcards
  drop constraint flashcards_course_id_fkey,
  add constraint flashcards_course_id_fkey
    foreign key (course_id, user_id)
    references public.courses (id, user_id)
    on delete set null (course_id);

-- 3. Leftover grants ----------------------------------------------------
-- Supabase default privileges left TRUNCATE/REFERENCES/TRIGGER for
-- anon/authenticated (and service_role) on user tables (catalog check
-- 30 Dec 2026). TRUNCATE ignores RLS. Revoke from anon + authenticated
-- only; service_role left alone per Claude condition.
revoke truncate, references, trigger
  on all tables in schema public from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke truncate, references, trigger
  on tables from anon, authenticated;

-- PostgreSQL 17.12 confirmed live 30 Dec 2026, so MAINTAIN applies.
revoke maintain on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke maintain on tables from anon, authenticated;
