-- Adds a saved yes/no to each class's day, so a day is either a draft
-- (marks kept as the teacher taps) or saved (she tapped Save).
-- Run AFTER supabase-classes.sql.
-- Run in Supabase: SQL Editor > New query > paste > Run.
--
-- The first run adds the column and marks as saved every existing day on which
-- every student in that class already has a Present or Absent mark. Every other
-- existing day becomes a draft. Running it again changes nothing.
-- It only adds a column and fills it in; nothing is removed. If anything goes wrong, nothing is changed.

begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'attendance_days' and column_name = 'saved'
  ) then
    -- New days start as drafts.
    alter table public.attendance_days
      add column saved boolean not null default false;

    -- Existing days where everyone is marked count as saved.
    update public.attendance_days a
    set saved = true
    where exists (select 1 from public.students s where s.class_id = a.class_id)
      and not exists (
        select 1
        from public.students s
        where s.class_id = a.class_id
          and not exists (
            select 1
            from jsonb_array_elements(a.students) as mark
            where (mark ->> 'roll')::int = s.roll
              and mark ->> 'status' in ('present', 'absent')
          )
      );
  end if;
end $$;

commit;

-- The existing locks still apply: teachers read and change only their own rows,
-- and the new column needs no new rule.
