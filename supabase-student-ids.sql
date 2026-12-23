-- Gives every student a hidden ID, and moves all attendance from roll numbers to IDs.
-- Run AFTER supabase-removed-flag.sql.
-- Run in Supabase: SQL Editor > New query > paste the WHOLE file > Run.
--
-- What it does, in this order:
--   1. Copies the students and attendance tables to a private backup.
--   2. Gives each student an ID made by the database.
--   3. Changes every mark from { roll, name, status } to { id, status }.
--   4. Compares every mark with the backup.
--   5. Renumbers the students in each class 1, 2, 3 with no gaps. Removed
--      students no longer have a roll number, but keep their marks.
--   6. Adds the only ways the app can now change a class list: add, edit,
--      remove and bring back. Each keeps the numbers free of gaps.
--
-- It either finishes completely or changes nothing. If it was already run, it
-- stops with a message and changes nothing.
-- To put both tables back, run supabase-student-ids-undo.sql.

begin;

-- Nobody can save halfway through.
lock table public.classes, public.students, public.attendance_days in access exclusive mode;

-- ---------- Checks first ----------

do $$
declare
  problem text;
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'students' and column_name = 'id'
  ) then
    raise exception 'Nothing was changed. Students already have IDs, so this file has been run before.';
  end if;

  -- Every mark must belong to exactly one student.
  select format('class %s, day %s, roll number %s', a.class_id, a.day, coalesce(e.mark ->> 'roll', 'missing'))
  into problem
  from public.attendance_days a
  cross join lateral jsonb_array_elements(a.students) as e(mark)
  where not exists (
    select 1 from public.students s
    where s.class_id = a.class_id and s.roll::text = e.mark ->> 'roll'
  )
  limit 1;
  if problem is not null then
    raise exception 'Nothing was changed. This mark has no matching student: %', problem;
  end if;

  select format('class %s, day %s, roll number %s', a.class_id, a.day, e.mark ->> 'roll')
  into problem
  from public.attendance_days a
  cross join lateral jsonb_array_elements(a.students) as e(mark)
  group by a.class_id, a.day, e.mark ->> 'roll'
  having count(*) > 1
  limit 1;
  if problem is not null then
    raise exception 'Nothing was changed. This student is on the same day twice: %', problem;
  end if;
end $$;

-- ---------- 1. Private backup ----------
-- In a schema of its own, which the app and its logins have no way into.

create schema if not exists attendance_backup;
revoke all on schema attendance_backup from public, anon, authenticated;

create table attendance_backup.students_before_ids as select * from public.students;
create table attendance_backup.attendance_days_before_ids as select * from public.attendance_days;

alter table attendance_backup.students_before_ids enable row level security;
alter table attendance_backup.attendance_days_before_ids enable row level security;
revoke all on attendance_backup.students_before_ids, attendance_backup.attendance_days_before_ids
  from public, anon, authenticated;

-- ---------- 2. An ID for every student ----------

alter table public.students add column id uuid not null default gen_random_uuid();

-- ---------- 3. Marks point at IDs ----------
-- The order of the marks, and marks still empty, stay as they were.

update public.attendance_days a
set students = coalesce((
  select jsonb_agg(jsonb_build_object('id', s.id, 'status', e.mark -> 'status') order by e.place)
  from jsonb_array_elements(a.students) with ordinality as e(mark, place)
  join public.students s on s.class_id = a.class_id and s.roll::text = e.mark ->> 'roll'
), '[]'::jsonb);

-- ---------- 4. Compare every mark with the backup ----------

do $$
begin
  if exists (
    with before_change as (
      select b.class_id, b.day, e.place, e.mark ->> 'roll' as roll, e.mark ->> 'status' as status
      from attendance_backup.attendance_days_before_ids b
      cross join lateral jsonb_array_elements(b.students) with ordinality as e(mark, place)
    ), after_change as (
      select a.class_id, a.day, e.place, s.roll::text as roll, e.mark ->> 'status' as status
      from public.attendance_days a
      cross join lateral jsonb_array_elements(a.students) with ordinality as e(mark, place)
      join public.students s on s.class_id = a.class_id and s.id::text = e.mark ->> 'id'
    )
    (table before_change except all table after_change)
    union all
    (table after_change except all table before_change)
  ) then
    raise exception 'Nothing was changed. The moved marks did not match the backup.';
  end if;
end $$;

-- ---------- 5. Roll numbers become labels: 1, 2, 3 with no gaps ----------

alter table public.students drop constraint students_pkey;
alter table public.students add constraint students_pkey primary key (id);
alter table public.students alter column roll drop not null;

update public.students set roll = null where removed;

update public.students s
set roll = numbered.place
from (
  select id, row_number() over (partition by class_id order by roll) as place
  from public.students
  where not removed
) as numbered
where s.id = numbered.id;

-- Checked at the end of each change, so several students can move at once.
alter table public.students
  add constraint students_class_roll_key unique (class_id, roll) deferrable initially immediate;
alter table public.students
  add constraint students_roll_unless_removed check (removed = (roll is null));

-- ---------- 6. Changing a class list ----------
-- The app can no longer write to the students table directly. It uses these
-- instead. Each first checks that the class belongs to the logged-in teacher,
-- makes any other change to that class wait its turn, and returns the class's
-- whole list, removed students included.

revoke insert, update on public.students from authenticated;

create function public.add_student(in_class uuid, in_name text)
returns setof public.students
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.classes c
  where c.id = in_class and c.teacher_id = (select auth.uid()) for update;
  if not found then raise exception 'No such class'; end if;

  insert into public.students (class_id, teacher_id, name, roll)
  select in_class, (select auth.uid()), in_name, coalesce(max(s.roll), 0) + 1
  from public.students s where s.class_id = in_class;

  return query select * from public.students s where s.class_id = in_class;
end $$;

-- Changes the name, the roll number or both. Students between the old number
-- and the new one move by one to make room.
create function public.edit_student(in_student uuid, in_name text, in_roll integer)
returns setof public.students
language plpgsql security definer set search_path = ''
as $$
declare
  the_class uuid;
  old_roll integer;
  last_roll integer;
begin
  select c.id into the_class
  from public.classes c join public.students s on s.class_id = c.id
  where s.id = in_student and c.teacher_id = (select auth.uid()) for update of c;
  if not found then raise exception 'No such student'; end if;

  select s.roll into old_roll from public.students s where s.id = in_student;
  select max(s.roll) into last_roll from public.students s where s.class_id = the_class;
  if old_roll is null then raise exception 'This student was removed'; end if;
  if in_roll is null or in_roll < 1 or in_roll > last_roll then
    raise exception 'The roll number must be from 1 to %', last_roll;
  end if;

  update public.students s
  set name = case when s.id = in_student then in_name else s.name end,
      roll = case
        when s.id = in_student then in_roll
        when in_roll < old_roll then s.roll + 1
        else s.roll - 1
      end
  where s.class_id = the_class
    and (s.id = in_student
      or s.roll between least(in_roll, old_roll) and greatest(in_roll, old_roll));

  return query select * from public.students s where s.class_id = the_class;
end $$;

-- Hides a student and moves everyone below up one. The marks aren't touched.
create function public.remove_student(in_student uuid)
returns setof public.students
language plpgsql security definer set search_path = ''
as $$
declare
  the_class uuid;
  old_roll integer;
begin
  select c.id into the_class
  from public.classes c join public.students s on s.class_id = c.id
  where s.id = in_student and c.teacher_id = (select auth.uid()) for update of c;
  if not found then raise exception 'No such student'; end if;

  select s.roll into old_roll from public.students s where s.id = in_student;

  -- Already removed: old_roll is empty, so nothing matches and nothing changes.
  update public.students s
  set removed = (s.id = in_student),
      roll = case when s.id = in_student then null else s.roll - 1 end
  where s.class_id = the_class and s.roll >= old_roll;

  return query select * from public.students s where s.class_id = the_class;
end $$;

-- Brings a removed student back at the end of the list, with the old marks.
create function public.restore_student(in_student uuid)
returns setof public.students
language plpgsql security definer set search_path = ''
as $$
declare
  the_class uuid;
begin
  select c.id into the_class
  from public.classes c join public.students s on s.class_id = c.id
  where s.id = in_student and c.teacher_id = (select auth.uid()) for update of c;
  if not found then raise exception 'No such student'; end if;

  update public.students s
  set removed = false,
      roll = (select coalesce(max(o.roll), 0) + 1 from public.students o where o.class_id = the_class)
  where s.id = in_student and s.removed;

  return query select * from public.students s where s.class_id = the_class;
end $$;

revoke all on function
  public.add_student(uuid, text), public.edit_student(uuid, text, integer),
  public.remove_student(uuid), public.restore_student(uuid)
  from public, anon;
grant execute on function
  public.add_student(uuid, text), public.edit_student(uuid, text, integer),
  public.remove_student(uuid), public.restore_student(uuid)
  to authenticated;

-- Refuses any attendance that isn't saved by ID. This also stops a phone still
-- running the old version of the app from saving marks by roll number.
create function public.check_attendance_ids()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (
    select 1 from jsonb_array_elements(new.students) as e(mark)
    where not exists (
      select 1 from public.students s
      where s.class_id = new.class_id and s.id::text = e.mark ->> 'id'
    )
  ) then
    raise exception 'Attendance must be saved by student ID. Reload the app to get the new version.';
  end if;
  if (select count(*) <> count(distinct e.mark ->> 'id') from jsonb_array_elements(new.students) as e(mark)) then
    raise exception 'A student is on this day twice';
  end if;
  return new;
end $$;

revoke all on function public.check_attendance_ids() from public, anon, authenticated;

create trigger check_attendance_ids
  before insert or update on public.attendance_days
  for each row execute function public.check_attendance_ids();

-- Tells Supabase about the new column and functions straight away.
notify pgrst, 'reload schema';

commit;
