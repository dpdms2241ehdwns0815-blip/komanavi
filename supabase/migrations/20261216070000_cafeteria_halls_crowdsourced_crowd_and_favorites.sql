-- =============================================================================
-- KomaNavi 2026-12-16: Cafeteria Multi-Hall Metadata, Crowdsourced Congestion,
--   and Personal Dining Hall / Favorite Menu Notification Preferences
-- =============================================================================

begin;

alter table if exists public.university_notices
  add column if not exists metadata jsonb;

alter table if exists public.push_tokens
  add column if not exists cafeteria_prefs jsonb not null
    default '{"hallIds":[],"favoriteKeywords":[]}'::jsonb;

create table if not exists public.cafeteria_crowd_reports (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  hall_id text not null,
  hall_name text not null,
  level text not null check (level in ('quiet', 'moderate', 'crowded')),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_cafeteria_crowd_uni_hall_created
  on public.cafeteria_crowd_reports (university_id, hall_id, created_at desc);

create index if not exists idx_cafeteria_crowd_reporter_hall_created
  on public.cafeteria_crowd_reports (reporter_id, university_id, hall_id, created_at desc);

alter table public.cafeteria_crowd_reports enable row level security;

drop policy if exists cafeteria_crowd_select_own on public.cafeteria_crowd_reports;
create policy cafeteria_crowd_select_own
  on public.cafeteria_crowd_reports
  for select
  to authenticated
  using (auth.uid() = reporter_id);

drop policy if exists cafeteria_crowd_insert_self on public.cafeteria_crowd_reports;
create policy cafeteria_crowd_insert_self
  on public.cafeteria_crowd_reports
  for insert
  to authenticated
  with check (auth.uid() = reporter_id);

create or replace function public.get_cafeteria_crowd_summary(
  p_university_id text,
  p_window_minutes int default 45
)
returns table (
  hall_id text,
  hall_name text,
  quiet_count int,
  moderate_count int,
  crowded_count int,
  total_count int,
  latest_level text,
  latest_reported_at timestamptz
)
language sql
security definer
set search_path = public, pg_temp
as $$
  with bounded as (
    select
      r.hall_id,
      r.hall_name,
      r.level,
      r.created_at,
      row_number() over (partition by r.hall_id order by r.created_at desc) as rn
    from public.cafeteria_crowd_reports r
    where r.university_id = btrim(coalesce(p_university_id, ''))
      and r.created_at >= now() - make_interval(mins => greatest(10, least(coalesce(p_window_minutes, 45), 120)))
  )
  select
    b.hall_id,
    max(case when b.rn = 1 then b.hall_name end) as hall_name,
    count(*) filter (where b.level = 'quiet')::int as quiet_count,
    count(*) filter (where b.level = 'moderate')::int as moderate_count,
    count(*) filter (where b.level = 'crowded')::int as crowded_count,
    count(*)::int as total_count,
    max(case when b.rn = 1 then b.level end) as latest_level,
    max(b.created_at) as latest_reported_at
  from bounded b
  group by b.hall_id
  order by max(b.created_at) desc;
$$;

revoke all on function public.get_cafeteria_crowd_summary(text, int) from public;
grant execute on function public.get_cafeteria_crowd_summary(text, int) to anon, authenticated;

create or replace function public.submit_cafeteria_crowd_report(
  p_university_id text,
  p_hall_id text,
  p_hall_name text,
  p_level text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_uni text := btrim(coalesce(p_university_id, ''));
  v_hall_id text := left(btrim(coalesce(p_hall_id, '')), 64);
  v_hall_name text := left(btrim(coalesce(p_hall_name, '')), 80);
  v_level text := lower(btrim(coalesce(p_level, '')));
  v_last_at timestamptz;
  v_remaining_min int;
  v_new_id uuid;
  v_created_at timestamptz;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED', 'error', '在学生認証が必要です');
  end if;

  if v_uni = '' or v_hall_id = '' or v_hall_name = '' or v_level not in ('quiet', 'moderate', 'crowded') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'error', '食堂・混雑状況の入力が正しくありません');
  end if;

  select r.created_at
    into v_last_at
  from public.cafeteria_crowd_reports r
  where r.reporter_id = v_uid
    and r.university_id = v_uni
    and r.hall_id = v_hall_id
    and r.created_at >= now() - interval '10 minutes'
  order by r.created_at desc
  limit 1;

  if v_last_at is not null then
    v_remaining_min := greatest(1, ceil(extract(epoch from ((v_last_at + interval '10 minutes') - now())) / 60.0)::int);
    return jsonb_build_object(
      'ok', false,
      'code', 'COOLDOWN',
      'remainingMinutes', v_remaining_min,
      'error', format('同じ食堂への報告はあと%s分後にできます', v_remaining_min)
    );
  end if;

  insert into public.cafeteria_crowd_reports (university_id, hall_id, hall_name, level, reporter_id)
  values (v_uni, v_hall_id, v_hall_name, v_level, v_uid)
  returning id, created_at into v_new_id, v_created_at;

  return jsonb_build_object(
    'ok', true,
    'id', v_new_id,
    'createdAt', v_created_at
  );
end;
$$;

revoke all on function public.submit_cafeteria_crowd_report(text, text, text, text) from public;
grant execute on function public.submit_cafeteria_crowd_report(text, text, text, text) to authenticated;

commit;
