-- =============================================================================
-- KomaNavi Phase 4 Migration:
--   1) Moderation workflow columns on content_takedown_reports
--   2) Automated university cancel/makeup notices table
--   3) Optional pg_cron schedule for annual April reverification
-- =============================================================================

create table if not exists public.content_takedown_reports (
  id uuid primary key default gen_random_uuid(),
  user_id text,
  university_id text,
  category text not null,
  target text not null,
  detail text not null,
  contact_email text,
  status text not null default 'pending' check (status in ('pending', 'resolved', 'rejected')),
  admin_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.content_takedown_reports add column if not exists status text not null default 'pending';
alter table public.content_takedown_reports add column if not exists admin_note text;
alter table public.content_takedown_reports add column if not exists resolved_at timestamptz;

create table if not exists public.university_cancel_notices (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  course_title text not null,
  notice_type text not null default 'cancelled' check (notice_type in ('cancelled', 'makeup', 'room_change')),
  target_date date not null default (timezone('Asia/Tokyo', now()))::date,
  period smallint,
  room text,
  detail text,
  source_url text,
  created_at timestamptz not null default now(),
  unique (university_id, course_title, target_date, period)
);

create index if not exists idx_cancel_notices_uni_date
  on public.university_cancel_notices (university_id, target_date desc);

alter table public.university_cancel_notices enable row level security;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'komanavi_annual_april_reverify',
      '0 0 1 4 *',
      'select public.run_annual_april_reverification();'
    );
  end if;
exception when others then
  null;
end $$;
