-- Undoes supabase-student-ids.sql: puts the students and attendance tables back
-- exactly as they were just before it ran.
-- Run in Supabase: SQL Editor > New query > paste the WHOLE file > Run.
--
-- READ THIS FIRST
--  * Marks, students and edits made AFTER the change are not in the restored
--    tables. They aren't lost: this file first copies them to the private
--    backup (attendance_backup), in tables whose names start with "at_undo".
--  * The app must go back to its old version at the same time (?v=5 or earlier).
--    The new version can't use the old tables.
--  * Classes aren't touched. A class made after the change stays, but empty.
--
-- It either finishes completely or changes nothing.

begin;

lock table public.classes, public.students, public.attendance_days in access exclusive mode;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'students' and column_name = 'id'
  ) or to_regclass('attendance_backup.students_before_ids') is null
    or to_regclass('attendance_backup.attendance_days_before_ids') is null
  then
    raise exception 'Nothing was changed. There is no change to undo, or its backup is missing.';
  end if;
end $$;

-- ---------- Keep a private copy of how things are now ----------

create table attendance_backup.at_undo_students as select * from public.students;
create table attendance_backup.at_undo_attendance_days as select * from public.attendance_days;

alter table attendance_backup.at_undo_students enable row level security;
alter table attendance_backup.at_undo_attendance_days enable row level security;
revoke all on attendance_backup.at_undo_students, attendance_backup.at_undo_attendance_days
  from public, anon, authenticated;

-- ---------- Take out what the change added ----------

drop trigger check_attendance_ids on public.attendance_days;
drop function public.check_attendance_ids();
drop function public.add_student(uuid, text);
drop function public.edit_student(uuid, text, integer);
drop function public.remove_student(uuid);
drop function public.restore_student(uuid);

delete from public.attendance_days;
delete from public.students;

alter table public.students drop constraint students_roll_unless_removed;
alter table public.students drop constraint students_class_roll_key;
alter table public.students drop constraint students_pkey;
alter table public.students drop column id;
alter table public.students alter column roll set not null;
alter table public.students add constraint students_pkey primary key (class_id, roll);
grant insert, update on public.students to authenticated;

-- ---------- Put the rows back, then compare them with the backup ----------

insert into public.students select * from attendance_backup.students_before_ids;
insert into public.attendance_days select * from attendance_backup.attendance_days_before_ids;

do $$
begin
  if exists (
    (select * from public.students except all select * from attendance_backup.students_before_ids)
    union all
    (select * from attendance_backup.students_before_ids except all select * from public.students)
  ) or exists (
    (select * from public.attendance_days except all select * from attendance_backup.attendance_days_before_ids)
    union all
    (select * from attendance_backup.attendance_days_before_ids except all select * from public.attendance_days)
  ) then
    raise exception 'Nothing was changed. The restored tables did not match the backup.';
  end if;
end $$;

-- Add the date and time to the backups' names, so the change can be run again
-- later without touching these copies.
do $$
declare
  stamp text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS_MS');
  one text;
begin
  foreach one in array array['students_before_ids', 'attendance_days_before_ids', 'at_undo_students', 'at_undo_attendance_days'] loop
    execute format('alter table attendance_backup.%I rename to %I', one, one || '_' || stamp);
  end loop;
end $$;

notify pgrst, 'reload schema';

commit;
