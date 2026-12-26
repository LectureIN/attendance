-- A tiny table for the keep-awake job to read, so Supabase doesn't pause the project
-- during college vacations. It holds one row and nothing personal.
-- It doesn't touch classes, students or attendance_days.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

begin;

create table public.keep_awake (
  id integer primary key check (id = 1)
);

insert into public.keep_awake (id) values (1);

alter table public.keep_awake enable row level security;

revoke all on public.keep_awake from public, anon, authenticated;

grant select on public.keep_awake to anon;

create policy "anyone can read the keep-awake row" on public.keep_awake
  for select to anon using (true);

commit;

-- Check: this should list exactly one line: anon, SELECT.
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'keep_awake'
  and grantee in ('PUBLIC', 'anon', 'authenticated');
