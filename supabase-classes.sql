-- Adds classes. Each teacher has her own classes, and each class has its own
-- students and its own attendance. Run this AFTER supabase-setup.sql.
-- Run in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
--
-- It also:
--  * gives every teacher account that has no classes yet two example classes,
--    Economics 3rd Sem and Economics 4th Sem, each with 50 made-up students;
--  * moves attendance saved before classes existed into Economics 3rd Sem.
-- If anything goes wrong, nothing at all is changed.

begin;

-- ---------- Tables ----------

-- One row per class. sort_order is the order on the home page.
create table if not exists public.classes (
  id         uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references auth.users (id),
  name       text not null check (length(trim(name)) between 1 and 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (teacher_id, name),
  unique (id, teacher_id) -- lets the tables below check a class belongs to the same teacher
);

-- One row per student per class. A student row can only point at the
-- teacher's own class: the database checks class and teacher together.
create table if not exists public.students (
  class_id   uuid not null,
  teacher_id uuid not null default auth.uid(),
  roll       integer not null check (roll > 0),
  name       text not null check (length(trim(name)) between 1 and 100),
  primary key (class_id, roll),
  foreign key (class_id, teacher_id) references public.classes (id, teacher_id)
);

-- Each saved day now belongs to a class.
alter table public.attendance_days add column if not exists class_id uuid;

-- ---------- Example classes and students ----------

insert into public.classes (teacher_id, name, sort_order)
select u.id, c.name, c.sort_order
from auth.users u
cross join (values ('Economics 3rd Sem', 1), ('Economics 4th Sem', 2)) as c (name, sort_order)
where not exists (select 1 from public.classes x where x.teacher_id = u.id);

insert into public.students (class_id, teacher_id, roll, name)
select c.id, c.teacher_id, s.roll, s.name
from public.classes c
join (values
    ('Economics 3rd Sem', 1, 'Aarav Sharma'),
    ('Economics 3rd Sem', 2, 'Aditi Nair'),
    ('Economics 3rd Sem', 3, 'Aditya Verma'),
    ('Economics 3rd Sem', 4, 'Akash Pillai'),
    ('Economics 3rd Sem', 5, 'Ananya Iyer'),
    ('Economics 3rd Sem', 6, 'Anjali Menon'),
    ('Economics 3rd Sem', 7, 'Arjun Reddy'),
    ('Economics 3rd Sem', 8, 'Aryan Gupta'),
    ('Economics 3rd Sem', 9, 'Bhavya Shetty'),
    ('Economics 3rd Sem', 10, 'Chetan Kulkarni'),
    ('Economics 3rd Sem', 11, 'Deepa Krishnan'),
    ('Economics 3rd Sem', 12, 'Dev Patel'),
    ('Economics 3rd Sem', 13, 'Dhruv Joshi'),
    ('Economics 3rd Sem', 14, 'Diya Thomas'),
    ('Economics 3rd Sem', 15, 'Esha Banerjee'),
    ('Economics 3rd Sem', 16, 'Farhan Ali'),
    ('Economics 3rd Sem', 17, 'Gauri Deshmukh'),
    ('Economics 3rd Sem', 18, 'Harini Subramanian'),
    ('Economics 3rd Sem', 19, 'Harsh Agarwal'),
    ('Economics 3rd Sem', 20, 'Ishaan Malhotra'),
    ('Economics 3rd Sem', 21, 'Ishita Ghosh'),
    ('Economics 3rd Sem', 22, 'Jatin Chauhan'),
    ('Economics 3rd Sem', 23, 'Kabir Singh'),
    ('Economics 3rd Sem', 24, 'Karthik Rajan'),
    ('Economics 3rd Sem', 25, 'Kavya Hegde'),
    ('Economics 3rd Sem', 26, 'Krishna Murthy'),
    ('Economics 3rd Sem', 27, 'Lakshmi Narayan'),
    ('Economics 3rd Sem', 28, 'Manav Saxena'),
    ('Economics 3rd Sem', 29, 'Meera Pillai'),
    ('Economics 3rd Sem', 30, 'Mohammed Irfan'),
    ('Economics 3rd Sem', 31, 'Nandini Rao'),
    ('Economics 3rd Sem', 32, 'Neha Kapoor'),
    ('Economics 3rd Sem', 33, 'Nikita Jain'),
    ('Economics 3rd Sem', 34, 'Omkar Patil'),
    ('Economics 3rd Sem', 35, 'Pooja Bhat'),
    ('Economics 3rd Sem', 36, 'Pranav Desai'),
    ('Economics 3rd Sem', 37, 'Priya Mathew'),
    ('Economics 3rd Sem', 38, 'Rahul Yadav'),
    ('Economics 3rd Sem', 39, 'Riya Sen'),
    ('Economics 3rd Sem', 40, 'Rohan Mehta'),
    ('Economics 3rd Sem', 41, 'Sahana Gowda'),
    ('Economics 3rd Sem', 42, 'Sameer Khan'),
    ('Economics 3rd Sem', 43, 'Sanjana Das'),
    ('Economics 3rd Sem', 44, 'Shreya Mishra'),
    ('Economics 3rd Sem', 45, 'Siddharth Bose'),
    ('Economics 3rd Sem', 46, 'Sneha George'),
    ('Economics 3rd Sem', 47, 'Tanvi Kamath'),
    ('Economics 3rd Sem', 48, 'Varun Choudhary'),
    ('Economics 3rd Sem', 49, 'Vidya Ramesh'),
    ('Economics 3rd Sem', 50, 'Yash Thakur'),
    ('Economics 4th Sem', 1, 'Abhinav Rao'),
    ('Economics 4th Sem', 2, 'Akshara Menon'),
    ('Economics 4th Sem', 3, 'Alok Tiwari'),
    ('Economics 4th Sem', 4, 'Amrita Sengupta'),
    ('Economics 4th Sem', 5, 'Ankit Sinha'),
    ('Economics 4th Sem', 6, 'Aparna Varma'),
    ('Economics 4th Sem', 7, 'Ashwin Kumar'),
    ('Economics 4th Sem', 8, 'Ayesha Siddiqui'),
    ('Economics 4th Sem', 9, 'Bharat Naidu'),
    ('Economics 4th Sem', 10, 'Chaitra Bhandari'),
    ('Economics 4th Sem', 11, 'Darshan Shah'),
    ('Economics 4th Sem', 12, 'Divya Prakash'),
    ('Economics 4th Sem', 13, 'Gaurav Pandey'),
    ('Economics 4th Sem', 14, 'Geetha Raman'),
    ('Economics 4th Sem', 15, 'Hrithik Arora'),
    ('Economics 4th Sem', 16, 'Indu Varghese'),
    ('Economics 4th Sem', 17, 'Jayant Kulkarni'),
    ('Economics 4th Sem', 18, 'Juhi Bansal'),
    ('Economics 4th Sem', 19, 'Kiran Shenoy'),
    ('Economics 4th Sem', 20, 'Kunal Bhatt'),
    ('Economics 4th Sem', 21, 'Lavanya Sundaram'),
    ('Economics 4th Sem', 22, 'Madhav Joshi'),
    ('Economics 4th Sem', 23, 'Mansi Trivedi'),
    ('Economics 4th Sem', 24, 'Naveen Chandra'),
    ('Economics 4th Sem', 25, 'Nisha Fernandes'),
    ('Economics 4th Sem', 26, 'Pallavi Kaur'),
    ('Economics 4th Sem', 27, 'Paras Goyal'),
    ('Economics 4th Sem', 28, 'Prakash Iyengar'),
    ('Economics 4th Sem', 29, 'Preeti Dubey'),
    ('Economics 4th Sem', 30, 'Rachana Hebbar'),
    ('Economics 4th Sem', 31, 'Rajat Bhalla'),
    ('Economics 4th Sem', 32, 'Ritika Basu'),
    ('Economics 4th Sem', 33, 'Rohit Nambiar'),
    ('Economics 4th Sem', 34, 'Ruchi Agnihotri'),
    ('Economics 4th Sem', 35, 'Sachin Mohan'),
    ('Economics 4th Sem', 36, 'Saloni Dutta'),
    ('Economics 4th Sem', 37, 'Shaurya Rathore'),
    ('Economics 4th Sem', 38, 'Shruti Pai'),
    ('Economics 4th Sem', 39, 'Soham Kale'),
    ('Economics 4th Sem', 40, 'Sonal Mehra'),
    ('Economics 4th Sem', 41, 'Suresh Babu'),
    ('Economics 4th Sem', 42, 'Swati Chopra'),
    ('Economics 4th Sem', 43, 'Tarun Vohra'),
    ('Economics 4th Sem', 44, 'Trisha Lobo'),
    ('Economics 4th Sem', 45, 'Uday Bhatia'),
    ('Economics 4th Sem', 46, 'Vaishnavi Reddy'),
    ('Economics 4th Sem', 47, 'Vikram Rathi'),
    ('Economics 4th Sem', 48, 'Vinita Sharma'),
    ('Economics 4th Sem', 49, 'Yamini Krishnan'),
    ('Economics 4th Sem', 50, 'Zoya Mirza')
) as s (class_name, roll, name) on s.class_name = c.name
where not exists (select 1 from public.students x where x.class_id = c.id);

-- ---------- Move old attendance into Economics 3rd Sem ----------

update public.attendance_days a
set class_id = c.id
from public.classes c
where a.class_id is null and c.teacher_id = a.teacher_id and c.name = 'Economics 3rd Sem';

do $$
begin
  if exists (select 1 from public.attendance_days where class_id is null) then
    raise exception 'Nothing was changed. Some saved attendance has no Economics 3rd Sem class to move into.';
  end if;
end $$;

alter table public.attendance_days alter column class_id set not null;

-- A saved day can only point at the teacher's own class.
alter table public.attendance_days drop constraint if exists attendance_days_class_fkey;
alter table public.attendance_days add constraint attendance_days_class_fkey
  foreign key (class_id, teacher_id) references public.classes (id, teacher_id);

-- One saved row per class per day (was: per teacher per day).
alter table public.attendance_days drop constraint if exists attendance_days_pkey;
alter table public.attendance_days add primary key (class_id, day);

-- ---------- Locks: the same rules as attendance_days ----------
-- No access without a login. Logged-in teachers can read, add and change
-- only their own rows. Nobody can delete.

alter table public.classes enable row level security;
alter table public.students enable row level security;

revoke all on public.classes, public.students from anon, authenticated;
grant select, insert, update on public.classes, public.students to authenticated;

drop policy if exists "teachers read their own" on public.classes;
create policy "teachers read their own" on public.classes
  for select to authenticated using ((select auth.uid()) = teacher_id);

drop policy if exists "teachers add their own" on public.classes;
create policy "teachers add their own" on public.classes
  for insert to authenticated with check ((select auth.uid()) = teacher_id);

drop policy if exists "teachers change their own" on public.classes;
create policy "teachers change their own" on public.classes
  for update to authenticated
  using ((select auth.uid()) = teacher_id)
  with check ((select auth.uid()) = teacher_id);

drop policy if exists "teachers read their own" on public.students;
create policy "teachers read their own" on public.students
  for select to authenticated using ((select auth.uid()) = teacher_id);

drop policy if exists "teachers add their own" on public.students;
create policy "teachers add their own" on public.students
  for insert to authenticated with check ((select auth.uid()) = teacher_id);

drop policy if exists "teachers change their own" on public.students;
create policy "teachers change their own" on public.students
  for update to authenticated
  using ((select auth.uid()) = teacher_id)
  with check ((select auth.uid()) = teacher_id);

commit;
