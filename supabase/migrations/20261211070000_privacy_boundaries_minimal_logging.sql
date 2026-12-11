begin;

-- Location rows keep exact coordinates only for the owner's self-managed ping.
-- Peers receive snapped coordinates from a SECURITY DEFINER function.
alter table public.location_pings enable row level security;
drop policy if exists "location_pings_auth_read" on public.location_pings;
drop policy if exists "location_pings_self_write" on public.location_pings;
drop policy if exists "location_pings_self_select" on public.location_pings;
drop policy if exists "location_pings_self_insert" on public.location_pings;
drop policy if exists "location_pings_self_update" on public.location_pings;
create policy "location_pings_self_select" on public.location_pings
  for select to authenticated using (user_id = (select auth.uid())::text);
create policy "location_pings_self_insert" on public.location_pings
  for insert to authenticated with check (user_id = (select auth.uid())::text);
create policy "location_pings_self_update" on public.location_pings
  for update to authenticated using (user_id = (select auth.uid())::text)
  with check (user_id = (select auth.uid())::text);
revoke all on public.location_pings from public, anon, authenticated;
grant select, insert, update on public.location_pings to authenticated;
grant all on public.location_pings to service_role;

create or replace function public.enforce_location_ping_retention()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.lat is null or new.lat not between -90 and 90 or new.lng is null or new.lng not between -180 and 180 then
    raise exception 'INVALID_LOCATION_COORDINATES';
  end if;
  if auth.uid() is not null and new.university_id is distinct from (select public.current_user_university()) then
    raise exception 'LOCATION_UNIVERSITY_MISMATCH';
  end if;
  new.radius_meters := case
    when coalesce(new.radius_meters, 500) < 750 then 500
    when coalesce(new.radius_meters, 500) < 1250 then 1000
    else 1500
  end;
  new.updated_at := now();
  new.expires_at := now() + interval '30 minutes';
  return new;
end;
$$;
revoke all on function public.enforce_location_ping_retention() from public, anon, authenticated;
drop trigger if exists location_pings_enforce_retention on public.location_pings;
create trigger location_pings_enforce_retention
  before insert or update on public.location_pings
  for each row execute function public.enforce_location_ping_retention();

create table if not exists public.location_ping_events (
  university_id text not null,
  campus_name text not null,
  updated_at timestamptz not null default now(),
  primary key (university_id, campus_name)
);
create index if not exists idx_location_ping_events_updated_at
  on public.location_ping_events (updated_at);
alter table public.location_ping_events enable row level security;
revoke all on public.location_ping_events from public, anon, authenticated;
grant select on public.location_ping_events to authenticated;
grant all on public.location_ping_events to service_role;
drop policy if exists location_ping_events_same_university_read on public.location_ping_events;
create policy location_ping_events_same_university_read on public.location_ping_events
  for select to authenticated
  using (university_id = (select public.current_user_university()));

create or replace function public.touch_location_ping_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    insert into public.location_ping_events (university_id, campus_name, updated_at)
    values (old.university_id, old.campus_name, now())
    on conflict (university_id, campus_name) do update set updated_at = excluded.updated_at;
    return old;
  end if;

  insert into public.location_ping_events (university_id, campus_name, updated_at)
  values (new.university_id, new.campus_name, now())
  on conflict (university_id, campus_name) do update set updated_at = excluded.updated_at;

  if tg_op = 'UPDATE' and (old.university_id, old.campus_name) is distinct from (new.university_id, new.campus_name) then
    insert into public.location_ping_events (university_id, campus_name, updated_at)
    values (old.university_id, old.campus_name, now())
    on conflict (university_id, campus_name) do update set updated_at = excluded.updated_at;
  end if;

  delete from public.location_ping_events where updated_at < now() - interval '24 hours';
  return new;
end;
$$;
revoke all on function public.touch_location_ping_event() from public, anon, authenticated;
drop trigger if exists location_pings_touch_event on public.location_pings;
create trigger location_pings_touch_event
  after insert or update or delete on public.location_pings
  for each row execute function public.touch_location_ping_event();

create or replace function public.get_coarsened_live_campus_pings(
  p_campus_name text,
  p_limit integer default 50
)
returns table (
  user_id text,
  university_id text,
  campus_name text,
  nickname text,
  avatar_url text,
  doodle_idx integer,
  lat double precision,
  lng double precision,
  radius_meters integer,
  status_text text,
  is_sharing boolean,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_university_id text := (select public.current_user_university());
  v_limit integer := greatest(1, least(50, coalesce(p_limit, 50)));
begin
  if v_uid is null or v_university_id is null or nullif(trim(p_campus_name), '') is null then
    return;
  end if;

  return query
  select
    p.user_id,
    p.university_id,
    p.campus_name,
    coalesce(nullif(u.nickname, ''), p.nickname),
    u.custom_photo_key,
    case when u.doodle_no is not null then greatest(0, u.doodle_no - 1) else p.doodle_idx end,
    round(p.lat / cell.lat_step) * cell.lat_step,
    round(p.lng / cell.lng_step) * cell.lng_step,
    cell.cell_m::integer,
    p.status_text,
    true,
    p.updated_at
  from public.location_pings p
  left join public.users u on u.id::text = p.user_id
  cross join lateral (
    select greatest(500, least(1500, coalesce(p.radius_meters, 500)))::double precision as cell_m
  ) resolution
  cross join lateral (
    select
      resolution.cell_m / 111320.0 as lat_step,
      resolution.cell_m / (111320.0 * greatest(abs(cos(radians(p.lat))), 0.2)) as lng_step,
      resolution.cell_m
  ) cell
  where p.university_id = v_university_id
    and p.campus_name = trim(p_campus_name)
    and p.is_sharing = true
    and p.expires_at > now()
    and p.updated_at > now() - interval '24 hours'
    and p.lat between -90 and 90
    and p.lng between -180 and 180
  order by p.expires_at desc
  limit v_limit;
end;
$$;
revoke all on function public.get_coarsened_live_campus_pings(text, integer) from public, anon;
grant execute on function public.get_coarsened_live_campus_pings(text, integer) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'location_pings'
    ) then
      execute 'alter publication supabase_realtime drop table public.location_pings';
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'location_ping_events'
    ) then
      execute 'alter publication supabase_realtime add table public.location_ping_events';
    end if;
  end if;
end;
$$;

-- Anonymous identities retain only the per-request relationship flags.
drop function if exists public.get_masked_board_posts(text, uuid, timestamptz, integer);
create or replace function public.get_masked_board_posts(
  p_university_id text,
  p_board_id uuid default null,
  p_before_created_at timestamptz default null,
  p_limit integer default 30
)
returns table (
  id uuid,
  university_id text,
  board_id uuid,
  author_id uuid,
  is_mine boolean,
  is_anonymous boolean,
  author_nickname text,
  author_exp_points integer,
  title text,
  body text,
  hashtags text[],
  circle_badge text,
  event_schedule jsonb,
  like_count integer,
  comment_count integer,
  report_count integer,
  is_blinded boolean,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
  v_safe_limit integer := greatest(1, least(50, coalesce(p_limit, 30)));
begin
  if v_uid is null or p_university_id is null then return; end if;
  if not v_is_admin and (v_user_uni is null or p_university_id <> v_user_uni) then return; end if;

  return query
  select p.id, p.university_id, p.board_id,
    case when p.is_anonymous then null else p.author_id end,
    (p.author_id = v_uid), p.is_anonymous,
    case when p.is_anonymous then null else u.nickname end,
    case when p.is_anonymous then null else coalesce(u.exp_points, 0) end,
    p.title, p.body, p.hashtags, p.circle_badge, p.event_schedule,
    p.like_count, p.comment_count, p.report_count, p.is_blinded, p.created_at
  from public.posts p
  left join public.users u on u.id = p.author_id
  where p.university_id = p_university_id
    and p.is_blinded = false
    and (p_board_id is null or p.board_id = p_board_id)
    and (p_before_created_at is null or p.created_at < p_before_created_at)
  order by p.created_at desc
  limit v_safe_limit;
end;
$$;

create or replace function public.get_masked_post_comments(p_post_ids uuid[])
returns table (
  id uuid,
  post_id uuid,
  author_id uuid,
  is_mine boolean,
  is_op boolean,
  is_anonymous boolean,
  anon_label text,
  author_nickname text,
  author_exp_points integer,
  body text,
  upvotes integer,
  downvotes integer,
  created_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
begin
  if v_uid is null or p_post_ids is null or cardinality(p_post_ids) = 0 or cardinality(p_post_ids) > 100 then return; end if;
  return query
  select c.id, c.post_id,
    case when c.is_anonymous then null else c.author_id end,
    (c.author_id = v_uid), (c.author_id = p.author_id), c.is_anonymous, c.anon_label,
    case when c.is_anonymous then null else u.nickname end,
    case when c.is_anonymous then null else coalesce(u.exp_points, 0) end,
    c.body, coalesce(c.upvotes, 0), coalesce(c.downvotes, 0), c.created_at
  from public.post_comments c
  join public.posts p on p.id = c.post_id
  left join public.users u on u.id = c.author_id
  where c.post_id = any(p_post_ids)
    and p.is_blinded = false
    and (v_is_admin or (v_user_uni is not null and p.university_id = v_user_uni))
  order by c.created_at asc;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;
revoke all on function public.get_masked_post_comments(uuid[]) from public, anon;
grant execute on function public.get_masked_post_comments(uuid[]) to authenticated, service_role;

commit;
