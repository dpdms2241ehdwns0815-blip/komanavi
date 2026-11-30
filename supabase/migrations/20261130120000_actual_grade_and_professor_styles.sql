-- Add finalized actual_grade column on timetable_items and objective professor style tags table
alter table if exists public.timetable_items
  add column if not exists actual_grade text;

create table if not exists public.professor_style_votes (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  professor_name text not null,
  style_tag text not null,
  voter_user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (university_id, professor_name, style_tag, voter_user_id)
);

create index if not exists idx_prof_style_votes_lookup
  on public.professor_style_votes(university_id, professor_name);
