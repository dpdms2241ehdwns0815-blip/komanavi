-- =============================================================================
-- KomaNavi: KomaTomo Campus Permanent Unlock (50 Verified Students + Hub Open)
--   1. Adds unlock threshold/timestamp/force-open columns to `public.universities`.
--   2. Permanently opens hub university 立命館大学 ('ritsumei' / 'ritsumeikan')
--      at 0 members via `komatomo_force_open = TRUE`.
--   3. Adds alias normalization helpers (`ritsumei` <-> `ritsumeikan`, etc.) and
--      trigger-driven permanent unlock (`komatomo_unlocked_at` never resets).
--   4. Exposes PII-free aggregation-only SECURITY DEFINER RPC
--      `get_university_komatomo_unlock_status(p_university_id TEXT)` while keeping
--      `public.users` direct REST SELECT locked down.
-- =============================================================================

begin;

-- 1. Idempotent schema additions on `public.universities`
alter table if exists public.universities
  add column if not exists komatomo_unlock_threshold integer not null default 50,
  add column if not exists komatomo_unlocked_at timestamptz null,
  add column if not exists komatomo_force_open boolean not null default false;

do $$
begin
  alter table public.universities
    add constraint chk_universities_komatomo_unlock_threshold
    check (komatomo_unlock_threshold >= 1);
exception
  when duplicate_object then null;
end
$$;

-- Hub university (立命館大学) 0-member permanent exception open
update public.universities
set komatomo_force_open = true
where id in ('ritsumei', 'ritsumeikan')
  and komatomo_force_open is distinct from true;

-- 2. Alias normalization helpers (keeps `ritsumei` <-> `ritsumeikan` aligned)
create or replace function public.canonical_komatomo_university_id(p_university_id text)
returns text
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_university_id, '')))
    when 'ritsumeikan' then 'ritsumei'
    when 'ritsumei' then 'ritsumei'
    when 'aoyama' then 'aogaku'
    when 'aogaku' then 'aogaku'
    when 'kwansei' then 'kwangaku'
    when 'kwangaku' then 'kwangaku'
    else lower(btrim(coalesce(p_university_id, '')))
  end;
$$;

create or replace function public.komatomo_university_id_aliases(p_university_id text)
returns text[]
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_university_id, '')))
    when 'ritsumeikan' then array['ritsumei', 'ritsumeikan']
    when 'ritsumei' then array['ritsumei', 'ritsumeikan']
    when 'aoyama' then array['aogaku', 'aoyama']
    when 'aogaku' then array['aogaku', 'aoyama']
    when 'kwansei' then array['kwangaku', 'kwansei']
    when 'kwangaku' then array['kwangaku', 'kwansei']
    else array[lower(btrim(coalesce(p_university_id, '')))]
  end;
$$;

-- 3. Permanent unlock sync helper & trigger on `public.users`
-- Counts verified, active, non-anonymous (non-guest) university accounts only.
-- Once `komatomo_unlocked_at` is recorded, it is NEVER cleared even if members leave.
create or replace function public.sync_university_komatomo_unlock(p_university_id text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_aliases text[];
  v_threshold integer;
  v_unlocked_at timestamptz;
  v_verified_count integer := 0;
begin
  if nullif(btrim(coalesce(p_university_id, '')), '') is null then
    return;
  end if;

  v_aliases := public.komatomo_university_id_aliases(p_university_id);

  select
    coalesce(min(u_row.komatomo_unlock_threshold), 50),
    max(u_row.komatomo_unlocked_at)
  into v_threshold, v_unlocked_at
  from public.universities u_row
  where u_row.id = any(v_aliases);

  if not found or v_unlocked_at is not null then
    return;
  end if;

  select count(distinct u.id)::integer
  into v_verified_count
  from public.users u
  join auth.users au on au.id = u.id
  where u.university_id = any(v_aliases)
    and au.email_confirmed_at is not null
    and coalesce(au.is_anonymous, false) = false
    and au.deleted_at is null
    and (au.banned_until is null or au.banned_until <= now());

  if v_verified_count >= greatest(1, v_threshold) then
    update public.universities
    set komatomo_unlocked_at = now()
    where id = any(v_aliases)
      and komatomo_unlocked_at is null;
  end if;
end;
$$;

revoke all on function public.sync_university_komatomo_unlock(text) from public, anon, authenticated;
grant execute on function public.sync_university_komatomo_unlock(text) to service_role;

create or replace function public.trg_sync_university_komatomo_unlock()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if new.university_id is not null then
    perform public.sync_university_komatomo_unlock(new.university_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_users_komatomo_unlock_sync on public.users;
create trigger trg_users_komatomo_unlock_sync
  after insert or update of university_id on public.users
  for each row
  execute function public.trg_sync_university_komatomo_unlock();

-- Backfill any university that already satisfies the verified threshold
do $$
declare
  v_uni record;
begin
  for v_uni in
    select distinct id
    from public.universities
    where komatomo_unlocked_at is null
  loop
    perform public.sync_university_komatomo_unlock(v_uni.id);
  end loop;
end
$$;

-- 4. Aggregation-only SECURITY DEFINER RPC (zero PII exposed; `public.users` stays locked down)
create or replace function public.get_university_komatomo_unlock_status(p_university_id text)
returns table (
  university_id text,
  verified_count integer,
  threshold integer,
  is_unlocked boolean,
  is_force_open boolean,
  unlocked_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_canonical text := public.canonical_komatomo_university_id(p_university_id);
  v_aliases text[] := public.komatomo_university_id_aliases(p_university_id);
  v_row_id text;
  v_threshold integer := 50;
  v_unlocked_at timestamptz := null;
  v_force_open boolean := false;
  v_verified_count integer := 0;
  v_is_unlocked boolean := false;
begin
  if nullif(v_canonical, '') is null then
    return;
  end if;

  select
    u_row.id,
    greatest(1, coalesce(u_row.komatomo_unlock_threshold, 50)),
    u_row.komatomo_unlocked_at,
    coalesce(u_row.komatomo_force_open, false)
  into v_row_id, v_threshold, v_unlocked_at, v_force_open
  from public.universities u_row
  where u_row.id = any(v_aliases)
  order by (u_row.id = v_canonical) desc, coalesce(u_row.is_active, false) desc
  limit 1;

  select count(distinct u.id)::integer
  into v_verified_count
  from public.users u
  join auth.users au on au.id = u.id
  where u.university_id = any(v_aliases)
    and au.email_confirmed_at is not null
    and coalesce(au.is_anonymous, false) = false
    and au.deleted_at is null
    and (au.banned_until is null or au.banned_until <= now());

  -- Permanently record unlock timestamp if threshold reached and not yet recorded
  if v_row_id is not null and v_unlocked_at is null and v_verified_count >= v_threshold then
    update public.universities
    set komatomo_unlocked_at = now()
    where id = any(v_aliases)
      and komatomo_unlocked_at is null;

    select max(komatomo_unlocked_at)
    into v_unlocked_at
    from public.universities
    where id = any(v_aliases);
  end if;

  v_is_unlocked := v_force_open or (v_unlocked_at is not null) or (v_verified_count >= v_threshold);

  return query
  select
    coalesce(v_row_id, v_canonical),
    v_verified_count,
    v_threshold,
    v_is_unlocked,
    v_force_open,
    v_unlocked_at;
end;
$$;

revoke all on function public.get_university_komatomo_unlock_status(text) from public;
grant execute on function public.get_university_komatomo_unlock_status(text) to anon, authenticated, service_role;

commit;
