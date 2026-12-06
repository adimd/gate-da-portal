-- GATE DA portal: database schema for Supabase.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste all -> Run.
-- Safe to re-run: it only creates what is missing and replaces the policies.

-- 1. People --------------------------------------------------------------
create table if not exists public.profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  display_name text not null,
  role         text not null default 'student' check (role in ('student', 'teacher'))
);

create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and role = 'teacher');
$$;

-- 2. Tests and answers -----------------------------------------------------
create table if not exists public.attempts (
  id               uuid primary key,
  user_id          uuid not null default auth.uid() references auth.users on delete cascade,
  mode             text not null,              -- topic | mock | practice | mistakes | assigned
  title            text,
  config           jsonb,
  question_ids     text[],
  assigned_test_id uuid,
  started_at       timestamptz,
  finished_at      timestamptz default now(),
  duration_sec     int,
  score            numeric,
  max_score        numeric,
  summary          jsonb
);
create index if not exists attempts_user_idx on public.attempts (user_id, finished_at);

create table if not exists public.responses (
  id            bigint generated always as identity primary key,
  attempt_id    uuid not null references public.attempts on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  question_id   text not null,
  section       text,
  subtopic_code text,
  concept       text,
  qtype         text,
  marks         int,
  response      text,
  attempted     boolean,
  is_correct    boolean,
  marks_awarded numeric,
  time_sec      int,
  answered_at   timestamptz default now(),
  unique (attempt_id, question_id)
);
create index if not exists responses_user_idx on public.responses (user_id, answered_at);
-- behaviour metrics (added later; safe to re-run)
alter table public.responses add column if not exists visits int;          -- times the question was opened
alter table public.responses add column if not exists changes int;         -- times a saved answer was replaced
alter table public.responses add column if not exists first_response text; -- first saved answer
alter table public.responses add column if not exists marked boolean;      -- left marked for review at submit

-- 3. Question bank additions made from the portal ------------------------------
create table if not exists public.custom_questions (
  id            text primary key,
  section       text not null,
  subtopic_code text not null,
  subtopic      text not null,
  concept       text,
  type          text not null check (type in ('MCQ', 'MSQ', 'NAT')),
  marks         int not null check (marks in (1, 2)),
  difficulty    text,
  question      text not null,
  options       text[],
  answer        text not null,
  solution      text,
  active        boolean not null default true,
  created_by    uuid default auth.uid(),
  created_at    timestamptz default now()
);

-- Turn bank questions off (e.g. a wrong key) without editing the JSON file.
create table if not exists public.question_status (
  question_id text primary key,
  disabled    boolean not null default true,
  note        text,
  updated_at  timestamptz default now()
);

-- Students report a doubtful question; the teacher resolves it.
create table if not exists public.flags (
  id          bigint generated always as identity primary key,
  question_id text not null,
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  note        text,
  resolved    boolean not null default false,
  created_at  timestamptz default now()
);

-- Tests the teacher sets for both students (same questions for a fair comparison).
create table if not exists public.assigned_tests (
  id           uuid primary key,
  title        text not null,
  mode         text not null,
  config       jsonb,
  question_ids text[] not null,
  duration_min int not null,
  active       boolean not null default true,
  created_at   timestamptz default now()
);

-- 4. Row-level security: students see only their own work, the teacher sees all.
alter table public.profiles         enable row level security;
alter table public.attempts         enable row level security;
alter table public.responses        enable row level security;
alter table public.custom_questions enable row level security;
alter table public.question_status  enable row level security;
alter table public.flags            enable row level security;
alter table public.assigned_tests   enable row level security;

drop policy if exists p_profiles_read on public.profiles;
create policy p_profiles_read on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.is_teacher());

drop policy if exists p_attempts_read on public.attempts;
create policy p_attempts_read on public.attempts for select to authenticated
  using (user_id = auth.uid() or public.is_teacher());
drop policy if exists p_attempts_write on public.attempts;
create policy p_attempts_write on public.attempts for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists p_attempts_update on public.attempts;
create policy p_attempts_update on public.attempts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists p_attempts_delete on public.attempts;
create policy p_attempts_delete on public.attempts for delete to authenticated
  using (public.is_teacher());

drop policy if exists p_responses_read on public.responses;
create policy p_responses_read on public.responses for select to authenticated
  using (user_id = auth.uid() or public.is_teacher());
drop policy if exists p_responses_write on public.responses;
create policy p_responses_write on public.responses for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists p_responses_update on public.responses;
create policy p_responses_update on public.responses for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists p_custom_read on public.custom_questions;
create policy p_custom_read on public.custom_questions for select to authenticated using (true);
drop policy if exists p_custom_write on public.custom_questions;
create policy p_custom_write on public.custom_questions for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists p_status_read on public.question_status;
create policy p_status_read on public.question_status for select to authenticated using (true);
drop policy if exists p_status_write on public.question_status;
create policy p_status_write on public.question_status for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists p_flags_read on public.flags;
create policy p_flags_read on public.flags for select to authenticated
  using (user_id = auth.uid() or public.is_teacher());
drop policy if exists p_flags_write on public.flags;
create policy p_flags_write on public.flags for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists p_flags_update on public.flags;
create policy p_flags_update on public.flags for update to authenticated
  using (public.is_teacher());

drop policy if exists p_assigned_read on public.assigned_tests;
create policy p_assigned_read on public.assigned_tests for select to authenticated using (true);
drop policy if exists p_assigned_write on public.assigned_tests;
create policy p_assigned_write on public.assigned_tests for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- 5. After creating the three users (Authentication -> Users -> Add user, with
--    "Auto Confirm User" ticked), link them to names and roles:
--
-- insert into public.profiles (user_id, display_name, role)
-- select id, 'Amudhan', 'student' from auth.users where email = 'amudhan@gate-da.portal'
-- union all
-- select id, 'Niranjan', 'student' from auth.users where email = 'niranjan@gate-da.portal'
-- union all
-- select id, 'Teacher', 'teacher' from auth.users where email = 'teacher@gate-da.portal'
-- on conflict (user_id) do update set display_name = excluded.display_name, role = excluded.role;
