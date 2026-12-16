-- =============================================================================
-- KomaNavi 2026-12-16: Peer-Crowdsourced Course Cancel / Room Change Reports
-- =============================================================================

begin;

create table if not exists public.course_cancel_reports (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  course_title text not null,
  day_of_week smallint not null check (day_of_week between 0 and 5),
  period smallint not null check (period between 1 and 14),
  report_type text not null check (report_type in ('cancelled', 'makeup', 'room_change')),
  detail text not null default '',
  target_date date not null default (timezone('Asia/Tokyo', now()))::date,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_course_cancel_reports_uni_date
  on public.course_cancel_reports (university_id, target_date desc, created_at desc);

create index if not exists idx_course_cancel_reports_cooldown
  on public.course_cancel_reports (reporter_id, university_id, day_of_week, period, target_date, created_at desc);

alter table public.course_cancel_reports enable row level security;

drop policy if exists course_cancel_reports_select_own on public.course_cancel_reports;
create policy course_cancel_reports_select_own
  on public.course_cancel_reports
  for select
  to authenticated
  using (auth.uid() = reporter_id);

drop policy if exists course_cancel_reports_insert_self on public.course_cancel_reports;
create policy course_cancel_reports_insert_self
  on public.course_cancel_reports
  for insert
  to authenticated
  with check (auth.uid() = reporter_id);

create or replace function public.get_course_cancel_crowd_summary(
  p_university_id text,
  p_target_date date default (timezone('Asia/Tokyo', now()))::date
)
returns table (
  course_title text,
  day_of_week smallint,
  period smallint,
  report_type text,
  latest_detail text,
  report_count int,
  latest_reported_at timestamptz
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with bounded as (
    select
      r.course_title,
      r.day_of_week,
      r.period,
      r.report_type,
      r.detail,
      r.created_at,
      r.reporter_id,
      row_number() over (
        partition by r.day_of_week, r.period, lower(btrim(r.course_title)), r.report_type
        order by r.created_at desc
      ) as rn
    from public.course_cancel_reports r
    where r.university_id = btrim(coalesce(p_university_id, ''))
      and r.target_date = coalesce(p_target_date, (timezone('Asia/Tokyo', now()))::date)
  )
  select
    max(case when b.rn = 1 then b.course_title end) as course_title,
    b.day_of_week,
    b.period,
    b.report_type,
    coalesce(max(case when b.rn = 1 and b.detail <> '' then b.detail end), '') as latest_detail,
    count(distinct b.reporter_id)::int as report_count,
    max(b.created_at) as latest_reported_at
  from bounded b
  group by b.day_of_week, b.period, lower(btrim(b.course_title)), b.report_type
  order by count(distinct b.reporter_id) desc, max(b.created_at) desc;
$$;

revoke all on function public.get_course_cancel_crowd_summary(text, date) from public;
grant execute on function public.get_course_cancel_crowd_summary(text, date) to authenticated;

create or replace function public.submit_course_cancel_report(
  p_university_id text,
  p_course_title text,
  p_day_of_week smallint,
  p_period smallint,
  p_report_type text,
  p_detail text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_uni text := btrim(coalesce(p_university_id, ''));
  v_title text := left(btrim(coalesce(p_course_title, '')), 120);
  v_type text := lower(btrim(coalesce(p_report_type, '')));
  v_detail text := left(btrim(coalesce(p_detail, '')), 140);
  v_today date := (timezone('Asia/Tokyo', now()))::date;
  v_last_at timestamptz;
  v_remaining_min int;
  v_new_id uuid;
  v_created_at timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED', 'error', '在学生認証が必要です');
  end if;

  if v_uni = '' or v_title = ''
     or p_day_of_week is null or p_day_of_week not between 0 and 5
     or p_period is null or p_period not between 1 and 14
     or v_type not in ('cancelled', 'makeup', 'room_change') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'error', '講義情報の入力が正しくありません');
  end if;

  select r.created_at
    into v_last_at
  from public.course_cancel_reports r
  where r.reporter_id = v_uid
    and r.university_id = v_uni
    and r.day_of_week = p_day_of_week
    and r.period = p_period
    and r.target_date = v_today
    and r.created_at >= now() - interval '30 minutes'
  order by r.created_at desc
  limit 1;

  if v_last_at is not null then
    v_remaining_min := greatest(1, ceil(extract(epoch from ((v_last_at + interval '30 minutes') - now())) / 60.0)::int);
    return jsonb_build_object(
      'ok', false,
      'code', 'COOLDOWN',
      'remainingMinutes', v_remaining_min,
      'error', format('この講義の共有報告はあと%s分後に再送信できます', v_remaining_min)
    );
  end if;

  insert into public.course_cancel_reports (
    university_id, course_title, day_of_week, period, report_type, detail, target_date, reporter_id
  )
  values (v_uni, v_title, p_day_of_week, p_period, v_type, v_detail, v_today, v_uid)
  returning id, created_at into v_new_id, v_created_at;

  return jsonb_build_object(
    'ok', true,
    'id', v_new_id,
    'targetDate', v_today,
    'createdAt', v_created_at
  );
end;
$$;

revoke all on function public.submit_course_cancel_report(text, text, smallint, smallint, text, text) from public;
grant execute on function public.submit_course_cancel_report(text, text, smallint, smallint, text, text) to authenticated;

commit;
