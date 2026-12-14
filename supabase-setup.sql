-- Sets up the attendance table so each row belongs to the teacher who saved it.
-- Run in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
--
-- If the table still holds test rows from before there was a login, this stops
-- and changes nothing, because those rows have no teacher. Delete them first.

begin;

-- One row per teacher per day. "students" holds the whole list for that day:
-- [{ "roll": 1, "name": "...", "status": "present" | "absent" | null }, ...]
create table if not exists public.attendance_days (
  day      date not null,
  saved_at timestamptz not null default now(),
  students jsonb not null
    check (jsonb_typeof(students) = 'array' and octet_length(students::text) < 50000)
);

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_days' and column_name = 'teacher_id'
  ) and exists (select 1 from public.attendance_days) then
    raise exception 'Nothing was changed. Delete the old test rows first, then run this again.';
  end if;
end $$;

-- Each row records its teacher, filled in by the database from the login.
alter table public.attendance_days
  add column if not exists teacher_id uuid not null default auth.uid() references auth.users (id);

-- Two teachers can now both have attendance for the same day.
alter table public.attendance_days drop constraint if exists attendance_days_pkey;
alter table public.attendance_days add primary key (teacher_id, day);

-- With row level security on, nothing is allowed unless a policy below allows it.
alter table public.attendance_days enable row level security;

-- Remove the open testing rules.
drop policy if exists "testing: anyone can read" on public.attendance_days;
drop policy if exists "testing: anyone can add" on public.attendance_days;
drop policy if exists "testing: anyone can change" on public.attendance_days;

-- No access without a login. Logged-in users can read, add and change, not delete.
revoke all on public.attendance_days from anon, authenticated;
grant select, insert, update on public.attendance_days to authenticated;

-- And only their own rows.
drop policy if exists "teachers read their own" on public.attendance_days;
create policy "teachers read their own" on public.attendance_days
  for select to authenticated using ((select auth.uid()) = teacher_id);

drop policy if exists "teachers add their own" on public.attendance_days;
create policy "teachers add their own" on public.attendance_days
  for insert to authenticated with check ((select auth.uid()) = teacher_id);

drop policy if exists "teachers change their own" on public.attendance_days;
create policy "teachers change their own" on public.attendance_days
  for update to authenticated
  using ((select auth.uid()) = teacher_id)
  with check ((select auth.uid()) = teacher_id);

commit;
