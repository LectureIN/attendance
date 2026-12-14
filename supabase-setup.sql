-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Running it again is safe and does not delete attendance.

-- One row per day. "students" holds the whole list for that day:
-- [{ "roll": 1, "name": "...", "status": "present" | "absent" | null }, ...]
create table if not exists public.attendance_days (
  day      date primary key,
  saved_at timestamptz not null default now(),
  students jsonb not null
    check (jsonb_typeof(students) = 'array' and octet_length(students::text) < 50000)
);

-- With row level security on, nothing is allowed unless a policy below allows it.
alter table public.attendance_days enable row level security;

-- TESTING ONLY: there is no login yet, so anyone who has the app's link or key
-- can read, add and change attendance. Nobody can delete it through the app's key.
-- Use fake names only until these three policies are replaced.
revoke all on public.attendance_days from anon, authenticated;
grant select, insert, update on public.attendance_days to anon;

drop policy if exists "testing: anyone can read" on public.attendance_days;
create policy "testing: anyone can read" on public.attendance_days
  for select to anon using (true);

drop policy if exists "testing: anyone can add" on public.attendance_days;
create policy "testing: anyone can add" on public.attendance_days
  for insert to anon with check (true);

drop policy if exists "testing: anyone can change" on public.attendance_days;
create policy "testing: anyone can change" on public.attendance_days
  for update to anon using (true) with check (true);
