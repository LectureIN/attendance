-- Lets the app hide a class or a student without losing any data.
-- Run AFTER supabase-saved-flag.sql, and BEFORE using the version of the app
-- that has "Add class" and "Edit".
-- Run in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
--
-- It adds a removed yes/no to each class and each student. Everything that
-- exists now starts as "no", so nothing changes on screen. Attendance is untouched.

begin;

alter table public.classes
  add column if not exists removed boolean not null default false;

alter table public.students
  add column if not exists removed boolean not null default false;

commit;

-- The existing locks still apply: teachers read, add and change only their own
-- classes and students, so the new columns need no new rule.
--
-- To bring a class back later: in Table Editor > classes, find its row (the name
-- ends in "(removed ...)"), set removed to false and put the old name back.
