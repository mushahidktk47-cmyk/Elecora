-- Down script for migration 0012 (P1 cross-user FK + grants)
-- Prepared 30 Dec 2026. Restores FK definitions captured verbatim from
-- the live catalog 30 Dec 2026 and re-grants the leftover privileges.
-- WARNING: re-granting TRUNCATE/REFERENCES/TRIGGER restores the exact
-- pre-0012 state, including the weakness. Only run as rollback.
-- Grants snapshot still to capture before applying 0012 (parent browser):
--   select c.relname, c.relacl from pg_class c
--     where c.relnamespace='public'::regnamespace and c.relkind='r'
--     order by c.relname;
--   select defaclrole::regrole, defaclnamespace::regnamespace,
--          defaclobjtype, defaclacl from pg_default_acl;
-- If the snapshot shows any table where anon/authenticated did NOT hold
-- all three privileges, adjust the blanket grant below per-table.
-- No commit statement in this file; run in one transaction.

alter table public.verified_blocks
  drop constraint verified_blocks_saved_calculation_id_fkey,
  add constraint verified_blocks_saved_calculation_id_fkey
    foreign key (saved_calculation_id)
    references public.saved_calculations(id) on delete cascade;

alter table public.verified_blocks
  drop constraint verified_blocks_parent_block_id_fkey,
  add constraint verified_blocks_parent_block_id_fkey
    foreign key (parent_block_id)
    references public.verified_blocks(id) on delete restrict;

alter table public.saved_calculation_courses
  drop constraint saved_calculation_courses_saved_calculation_id_fkey,
  add constraint saved_calculation_courses_saved_calculation_id_fkey
    foreign key (saved_calculation_id)
    references public.saved_calculations(id) on delete cascade;

alter table public.saved_calculation_courses
  drop constraint saved_calculation_courses_course_id_fkey,
  add constraint saved_calculation_courses_course_id_fkey
    foreign key (course_id)
    references public.courses(id) on delete cascade;

alter table public.notes
  drop constraint notes_course_id_fkey,
  add constraint notes_course_id_fkey
    foreign key (course_id)
    references public.courses(id) on delete set null;

alter table public.assignments
  drop constraint assignments_course_id_fkey,
  add constraint assignments_course_id_fkey
    foreign key (course_id)
    references public.courses(id) on delete set null;

alter table public.study_tasks
  drop constraint study_tasks_course_id_fkey,
  add constraint study_tasks_course_id_fkey
    foreign key (course_id)
    references public.courses(id) on delete set null;

alter table public.flashcards
  drop constraint flashcards_course_id_fkey,
  add constraint flashcards_course_id_fkey
    foreign key (course_id)
    references public.courses(id) on delete set null;

alter table public.saved_calculations
  drop constraint saved_calculations_id_user_id_key;
alter table public.verified_blocks
  drop constraint verified_blocks_id_user_id_key;
alter table public.courses
  drop constraint courses_id_user_id_key;

grant truncate, references, trigger
  on all tables in schema public to anon, authenticated;

alter default privileges for role postgres in schema public
  grant truncate, references, trigger
  on tables to anon, authenticated;
-- MAINTAIN was revoked (PG 17.12 confirmed), so restore it too:
grant maintain on all tables in schema public to anon, authenticated;
alter default privileges for role postgres in schema public
  grant maintain on tables to anon, authenticated;
