-- Stage 2: Personal Workspace, Student Hub, AI Copilot.
--
-- New tables, all owned per-user (auth.uid() = user_id on every row)
-- with Row-Level Security AND explicit GRANTs to the `authenticated`
-- role. The grants are not optional: migrations 0001/0002 created
-- tables + policies but no grants, and Supabase then returned 403
-- (Postgres 42501) on every authenticated write until the grants
-- were added in 0003. Every table created here ships its grant in
-- this same file — see ~/workspace/custom-skills/supabase_rls_grants.
--
-- This file is NOT applied by the build. Apply it in the Supabase
-- SQL Editor, then verify the grants with:
--   select grantee, privilege_type from information_schema.role_table_grants
--   where table_name in ('collections','notes','courses', ...);
-- and test a real authenticated save through the app.
--
-- Ownership notes:
-- - collection_items and ai_messages have no user_id of their own;
--   their policies check ownership through the parent row
--   (collections / ai_conversations).
-- - notes.course_id and the course_id columns elsewhere are nullable
--   and use ON DELETE SET NULL, so deleting a course never deletes
--   the user's notes, tasks, or cards with it.
-- - ai_messages.tool_calls stores the server-side tool calls the
--   Copilot made (calculator slug + frozen result) so an answer can
--   always be traced back to a verified calculation.

-- ---------------------------------------------------------------- collections
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create index collections_user_id_created_at_idx
  on public.collections (user_id, created_at desc);

alter table public.collections enable row level security;

create policy "Users can view their own collections"
  on public.collections for select using (auth.uid() = user_id);
create policy "Users can insert their own collections"
  on public.collections for insert with check (auth.uid() = user_id);
create policy "Users can update their own collections"
  on public.collections for update using (auth.uid() = user_id);
create policy "Users can delete their own collections"
  on public.collections for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.collections to authenticated;

-- ------------------------------------------------------------ collection_items
create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections(id) on delete cascade,
  item_type text not null check (item_type in ('saved_calculation', 'verified_block', 'lesson', 'note')),
  item_id text not null,
  created_at timestamptz not null default now(),
  unique (collection_id, item_type, item_id)
);

create index collection_items_collection_id_idx
  on public.collection_items (collection_id, created_at desc);

alter table public.collection_items enable row level security;

-- Ownership is through the parent collection: only the collection's
-- owner can see or change its items.
create policy "Users can view items of their own collections"
  on public.collection_items for select using (
    exists (select 1 from public.collections c
            where c.id = collection_items.collection_id and c.user_id = auth.uid())
  );
create policy "Users can insert items into their own collections"
  on public.collection_items for insert with check (
    exists (select 1 from public.collections c
            where c.id = collection_items.collection_id and c.user_id = auth.uid())
  );
create policy "Users can delete items from their own collections"
  on public.collection_items for delete using (
    exists (select 1 from public.collections c
            where c.id = collection_items.collection_id and c.user_id = auth.uid())
  );

grant select, insert, delete on public.collection_items to authenticated;

-- ------------------------------------------------------------------ favorites
create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('saved_calculation', 'verified_block', 'lesson', 'calculator')),
  item_id text not null,
  created_at timestamptz not null default now(),
  unique (user_id, item_type, item_id)
);

create index favorites_user_id_created_at_idx
  on public.favorites (user_id, created_at desc);

alter table public.favorites enable row level security;

create policy "Users can view their own favorites"
  on public.favorites for select using (auth.uid() = user_id);
create policy "Users can insert their own favorites"
  on public.favorites for insert with check (auth.uid() = user_id);
create policy "Users can delete their own favorites"
  on public.favorites for delete using (auth.uid() = user_id);

grant select, insert, delete on public.favorites to authenticated;

-- -------------------------------------------------------------------- courses
create table public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  code text,
  semester text not null,
  academic_year text not null,
  created_at timestamptz not null default now()
);

create index courses_user_id_created_at_idx
  on public.courses (user_id, created_at desc);

alter table public.courses enable row level security;

create policy "Users can view their own courses"
  on public.courses for select using (auth.uid() = user_id);
create policy "Users can insert their own courses"
  on public.courses for insert with check (auth.uid() = user_id);
create policy "Users can update their own courses"
  on public.courses for update using (auth.uid() = user_id);
create policy "Users can delete their own courses"
  on public.courses for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.courses to authenticated;

-- ---------------------------------------------------------------------- notes
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  lesson_slug text,
  course_id uuid references public.courses(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index notes_user_id_updated_at_idx
  on public.notes (user_id, updated_at desc);

alter table public.notes enable row level security;

create policy "Users can view their own notes"
  on public.notes for select using (auth.uid() = user_id);
create policy "Users can insert their own notes"
  on public.notes for insert with check (auth.uid() = user_id);
create policy "Users can update their own notes"
  on public.notes for update using (auth.uid() = user_id);
create policy "Users can delete their own notes"
  on public.notes for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.notes to authenticated;

-- ------------------------------------------- saved_calculation_courses
-- Links a saved calculation to a course (Workflow 1: calculation to
-- workspace). A calculation can be linked to many courses; deleting
-- the calculation or the course removes the link, never the other row.
create table public.saved_calculation_courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  saved_calculation_id uuid not null references public.saved_calculations(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (saved_calculation_id, course_id)
);

create index saved_calculation_courses_user_id_idx
  on public.saved_calculation_courses (user_id, saved_calculation_id);

alter table public.saved_calculation_courses enable row level security;

create policy "Users can view their own calculation-course links"
  on public.saved_calculation_courses for select using (auth.uid() = user_id);
create policy "Users can insert their own calculation-course links"
  on public.saved_calculation_courses for insert with check (auth.uid() = user_id);
create policy "Users can delete their own calculation-course links"
  on public.saved_calculation_courses for delete using (auth.uid() = user_id);

grant select, insert, delete on public.saved_calculation_courses to authenticated;

-- ----------------------------------------------------------------- assignments
create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  title text not null,
  due_date date,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create index assignments_user_id_due_date_idx
  on public.assignments (user_id, due_date asc);

alter table public.assignments enable row level security;

create policy "Users can view their own assignments"
  on public.assignments for select using (auth.uid() = user_id);
create policy "Users can insert their own assignments"
  on public.assignments for insert with check (auth.uid() = user_id);
create policy "Users can update their own assignments"
  on public.assignments for update using (auth.uid() = user_id);
create policy "Users can delete their own assignments"
  on public.assignments for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.assignments to authenticated;

-- ----------------------------------------------------------------- study_tasks
create table public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  title text not null,
  done boolean not null default false,
  due_date date,
  created_at timestamptz not null default now()
);

create index study_tasks_user_id_created_at_idx
  on public.study_tasks (user_id, created_at desc);

alter table public.study_tasks enable row level security;

create policy "Users can view their own study tasks"
  on public.study_tasks for select using (auth.uid() = user_id);
create policy "Users can insert their own study tasks"
  on public.study_tasks for insert with check (auth.uid() = user_id);
create policy "Users can update their own study tasks"
  on public.study_tasks for update using (auth.uid() = user_id);
create policy "Users can delete their own study tasks"
  on public.study_tasks for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.study_tasks to authenticated;

-- ------------------------------------------------------------------ flashcards
create table public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  lesson_slug text,
  front text not null,
  back text not null,
  created_at timestamptz not null default now()
);

create index flashcards_user_id_created_at_idx
  on public.flashcards (user_id, created_at desc);

alter table public.flashcards enable row level security;

create policy "Users can view their own flashcards"
  on public.flashcards for select using (auth.uid() = user_id);
create policy "Users can insert their own flashcards"
  on public.flashcards for insert with check (auth.uid() = user_id);
create policy "Users can update their own flashcards"
  on public.flashcards for update using (auth.uid() = user_id);
create policy "Users can delete their own flashcards"
  on public.flashcards for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.flashcards to authenticated;

-- -------------------------------------------------------------- lesson_progress
create table public.lesson_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_slug text not null,
  completed_at timestamptz not null default now(),
  unique (user_id, lesson_slug)
);

create index lesson_progress_user_id_idx
  on public.lesson_progress (user_id, lesson_slug);

alter table public.lesson_progress enable row level security;

create policy "Users can view their own lesson progress"
  on public.lesson_progress for select using (auth.uid() = user_id);
create policy "Users can insert their own lesson progress"
  on public.lesson_progress for insert with check (auth.uid() = user_id);
create policy "Users can delete their own lesson progress"
  on public.lesson_progress for delete using (auth.uid() = user_id);

grant select, insert, delete on public.lesson_progress to authenticated;

-- ------------------------------------------------------------- practice_attempts
create table public.practice_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_slug text not null,
  question_id text not null,
  correct boolean not null,
  created_at timestamptz not null default now()
);

create index practice_attempts_user_id_created_at_idx
  on public.practice_attempts (user_id, created_at desc);

alter table public.practice_attempts enable row level security;

create policy "Users can view their own practice attempts"
  on public.practice_attempts for select using (auth.uid() = user_id);
create policy "Users can insert their own practice attempts"
  on public.practice_attempts for insert with check (auth.uid() = user_id);

grant select, insert on public.practice_attempts to authenticated;

-- -------------------------------------------------------------- ai_conversations
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  mode text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ai_conversations_user_id_updated_at_idx
  on public.ai_conversations (user_id, updated_at desc);

alter table public.ai_conversations enable row level security;

create policy "Users can view their own AI conversations"
  on public.ai_conversations for select using (auth.uid() = user_id);
create policy "Users can insert their own AI conversations"
  on public.ai_conversations for insert with check (auth.uid() = user_id);
create policy "Users can update their own AI conversations"
  on public.ai_conversations for update using (auth.uid() = user_id);
create policy "Users can delete their own AI conversations"
  on public.ai_conversations for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.ai_conversations to authenticated;

-- ------------------------------------------------------------------- ai_messages
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  tool_calls jsonb,
  created_at timestamptz not null default now()
);

create index ai_messages_conversation_id_created_at_idx
  on public.ai_messages (conversation_id, created_at asc);

alter table public.ai_messages enable row level security;

-- Ownership is through the parent conversation: only its owner can
-- see or add messages.
create policy "Users can view messages of their own conversations"
  on public.ai_messages for select using (
    exists (select 1 from public.ai_conversations c
            where c.id = ai_messages.conversation_id and c.user_id = auth.uid())
  );
create policy "Users can insert messages into their own conversations"
  on public.ai_messages for insert with check (
    exists (select 1 from public.ai_conversations c
            where c.id = ai_messages.conversation_id and c.user_id = auth.uid())
  );

grant select, insert on public.ai_messages to authenticated;
