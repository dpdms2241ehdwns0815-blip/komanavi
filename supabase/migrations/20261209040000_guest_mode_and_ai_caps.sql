-- =============================================================================
-- KomaNavi 2026-12-09: Guest Mode (Strict Minimal Read + 4-Post Metering)
--                      & Unified Atomic AI Quota Reservation System
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Shared Helper: Public Board Eligibility for Unauthenticated Guests
--    Excludes sensitive boards (flea market contacts, private past exams, minor boards).
-- -----------------------------------------------------------------------------
create or replace function public.is_guest_public_board(
  p_board_name text,
  p_is_minor boolean default false
)
returns boolean
language sql
immutable
as $$
  select
    not coalesce(p_is_minor, false)
    and coalesce(btrim(p_board_name), '') <> ''
    and btrim(p_board_name) !~ '(フリマ|譲ります|譲渡|過去問|取引|連絡)';
$$;

revoke all on function public.is_guest_public_board(text, boolean) from public;
grant execute on function public.is_guest_public_board(text, boolean) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. Guest Board List RPC (`public.get_guest_board_list`)
--    Returns ONLY public-board metadata + max-60-char excerpt.
--    Never exposes author_id, author_nickname, email, or full post body.
-- -----------------------------------------------------------------------------
create or replace function public.get_guest_board_list(
  p_university_id text,
  p_category text default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  id uuid,
  board_id uuid,
  category text,
  title text,
  excerpt text,
  likes_count integer,
  comments_count integer,
  has_image boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uni text := nullif(btrim(coalesce(p_university_id, '')), '');
  v_category text := nullif(btrim(coalesce(p_category, '')), '');
  v_safe_limit integer := greatest(1, least(50, coalesce(p_limit, 30)));
  v_safe_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if v_uni is null then
    return;
  end if;

  return query
  select
    p.id,
    p.board_id,
    b.name as category,
    p.title,
    left(regexp_replace(coalesce(p.body, ''), E'[\\r\\n\\s]+', ' ', 'g'), 60) as excerpt,
    coalesce(p.like_count, 0) as likes_count,
    coalesce(p.comment_count, 0) as comments_count,
    (
      jsonb_typeof(coalesce(p.images, '[]'::jsonb)) = 'array'
      and jsonb_array_length(coalesce(p.images, '[]'::jsonb)) > 0
    ) as has_image,
    p.created_at
  from public.posts p
  join public.boards b on b.id = p.board_id
  where p.university_id = v_uni
    and p.is_blinded = false
    and public.is_guest_public_board(b.name, b.is_minor)
    and (v_category is null or b.name = v_category)
  order by p.created_at desc
  limit v_safe_limit
  offset v_safe_offset;
end;
$$;

revoke all on function public.get_guest_board_list(text, text, integer, integer) from public;
grant execute on function public.get_guest_board_list(text, text, integer, integer) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Guest 4-Unique-Post Read Metering Table + Detail RPC
-- -----------------------------------------------------------------------------
create table if not exists public.guest_post_reads (
  device_hash text not null,
  post_id uuid not null,
  first_read_at timestamptz not null default now(),
  primary key (device_hash, post_id)
);

create index if not exists idx_guest_post_reads_first_read_at
  on public.guest_post_reads (first_read_at);

alter table public.guest_post_reads enable row level security;

drop policy if exists "guest_post_reads_deny_all" on public.guest_post_reads;
create policy "guest_post_reads_deny_all" on public.guest_post_reads
  for all
  to anon, authenticated
  using (false)
  with check (false);

revoke all on table public.guest_post_reads from public, anon, authenticated;
grant all on table public.guest_post_reads to service_role;

create or replace function public.purge_expired_guest_post_reads(
  p_retention_days integer default 30
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer := greatest(1, least(365, coalesce(p_retention_days, 30)));
  v_deleted integer := 0;
begin
  delete from public.guest_post_reads
  where first_read_at < now() - make_interval(days => v_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_expired_guest_post_reads(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_guest_post_reads(integer) to service_role;

create or replace function public.get_guest_post_detail(
  p_post_id uuid,
  p_university_id text,
  p_device_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uni text := nullif(btrim(coalesce(p_university_id, '')), '');
  v_hash text := lower(btrim(coalesce(p_device_hash, '')));
  v_read_limit constant integer := 4;
  v_already_read boolean := false;
  v_used integer := 0;
  v_post record;
  v_comments jsonb := '[]'::jsonb;
begin
  if v_uni is null or p_post_id is null or length(v_hash) < 16 or length(v_hash) > 128 then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_GUEST_REQUEST'
    );
  end if;

  -- Occasional lightweight cleanup of stale guest read records (> 30 days)
  if random() < 0.01 then
    delete from public.guest_post_reads
    where first_read_at < now() - interval '30 days';
  end if;

  select
    p.id,
    p.university_id,
    p.board_id,
    b.name as category,
    p.author_id as raw_author_id,
    p.title,
    p.body,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
    coalesce(p.hashtags, '{}'::text[]) as hashtags,
    coalesce(p.like_count, 0) as likes_count,
    coalesce(p.comment_count, 0) as comments_count,
    p.created_at
  into v_post
  from public.posts p
  join public.boards b on b.id = p.board_id
  where p.id = p_post_id
    and p.university_id = v_uni
    and p.is_blinded = false
    and public.is_guest_public_board(b.name, b.is_minor);

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'POST_NOT_FOUND'
    );
  end if;

  -- Transaction lock per device_hash prevents concurrent 5th-post bypass races
  perform pg_advisory_xact_lock(hashtext('guest_read:' || v_hash));

  select count(*)::integer
  into v_used
  from public.guest_post_reads
  where device_hash = v_hash;

  select exists (
    select 1
    from public.guest_post_reads
    where device_hash = v_hash
      and post_id = p_post_id
  ) into v_already_read;

  if not v_already_read and v_used >= v_read_limit then
    return jsonb_build_object(
      'ok', false,
      'code', 'GUEST_READ_LIMIT_REACHED',
      'limit', v_read_limit,
      'used', v_used,
      'remaining', 0
    );
  end if;

  if not v_already_read then
    insert into public.guest_post_reads (device_hash, post_id, first_read_at)
    values (v_hash, p_post_id, now())
    on conflict (device_hash, post_id) do nothing;

    select count(*)::integer
    into v_used
    from public.guest_post_reads
    where device_hash = v_hash;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'post_id', c.post_id,
        'author_id', null,
        'author_nickname', null,
        'is_anonymous', true,
        'is_op', (c.author_id = v_post.raw_author_id),
        'anon_label', c.anon_label,
        'body', c.body,
        'upvotes', coalesce(c.upvotes, 0),
        'downvotes', coalesce(c.downvotes, 0),
        'created_at', c.created_at
      )
      order by c.created_at asc
    ),
    '[]'::jsonb
  )
  into v_comments
  from public.post_comments c
  where c.post_id = v_post.id;

  return jsonb_build_object(
    'ok', true,
    'already_read', v_already_read,
    'limit', v_read_limit,
    'used', v_used,
    'remaining', greatest(0, v_read_limit - v_used),
    'post', jsonb_build_object(
      'id', v_post.id,
      'university_id', v_post.university_id,
      'board_id', v_post.board_id,
      'category', v_post.category,
      'author_id', null,
      'author_nickname', null,
      'is_anonymous', true,
      'title', v_post.title,
      'content', v_post.body,
      'body', v_post.body,
      'images', v_post.images,
      'embed_url', v_post.embed_url,
      'hashtags', v_post.hashtags,
      'likes_count', v_post.likes_count,
      'comments_count', v_post.comments_count,
      'created_at', v_post.created_at
    ),
    'comments', v_comments
  );
end;
$$;

revoke all on function public.get_guest_post_detail(uuid, text, text) from public;
grant execute on function public.get_guest_post_detail(uuid, text, text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Unified Atomic AI Quota Tables & RPC (`public.reserve_ai_quota`)
--    Shared by course-ai-tips, parse-timetable, and timetable-ocr-import.
--    All tables are RLS-locked to service_role ONLY.
-- -----------------------------------------------------------------------------
create table if not exists public.ai_global_monthly_usage (
  usage_month text primary key,
  call_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_global_daily_usage (
  usage_date date primary key,
  call_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_actor_daily_usage (
  actor_key text not null,
  usage_date date not null,
  call_count integer not null default 0,
  last_feature text,
  updated_at timestamptz not null default now(),
  primary key (actor_key, usage_date)
);

create index if not exists idx_ai_actor_daily_usage_date
  on public.ai_actor_daily_usage (usage_date);

alter table public.ai_global_monthly_usage enable row level security;
alter table public.ai_global_daily_usage enable row level security;
alter table public.ai_actor_daily_usage enable row level security;

drop policy if exists "ai_global_monthly_deny_all" on public.ai_global_monthly_usage;
create policy "ai_global_monthly_deny_all" on public.ai_global_monthly_usage
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "ai_global_daily_deny_all" on public.ai_global_daily_usage;
create policy "ai_global_daily_deny_all" on public.ai_global_daily_usage
  for all to anon, authenticated using (false) with check (false);

drop policy if exists "ai_actor_daily_deny_all" on public.ai_actor_daily_usage;
create policy "ai_actor_daily_deny_all" on public.ai_actor_daily_usage
  for all to anon, authenticated using (false) with check (false);

revoke all on table public.ai_global_monthly_usage from public, anon, authenticated;
revoke all on table public.ai_global_daily_usage from public, anon, authenticated;
revoke all on table public.ai_actor_daily_usage from public, anon, authenticated;

grant all on table public.ai_global_monthly_usage to service_role;
grant all on table public.ai_global_daily_usage to service_role;
grant all on table public.ai_actor_daily_usage to service_role;

create or replace function public.reserve_ai_quota(
  p_actor_type text,
  p_actor_key text,
  p_ip_hash text default null,
  p_feature text default 'general',
  p_monthly_max integer default 10000,
  p_daily_burst_max integer default 1200,
  p_actor_daily_limit integer default null,
  p_guest_ip_daily_limit integer default 100,
  p_bypass_personal boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now_jst timestamp := timezone('Asia/Tokyo', now());
  v_today date := v_now_jst::date;
  v_month text := to_char(v_now_jst, 'YYYY-MM');
  v_actor_type text := case when lower(coalesce(p_actor_type, '')) = 'member' then 'member' else 'guest' end;
  v_actor_key text := nullif(btrim(coalesce(p_actor_key, '')), '');
  v_ip_hash text := nullif(btrim(coalesce(p_ip_hash, '')), '');
  v_ip_key text := case when v_actor_type = 'guest' and v_ip_hash is not null then 'ip:' || v_ip_hash else null end;
  v_feature text := coalesce(nullif(btrim(p_feature), ''), 'general');
  v_monthly_max integer := greatest(1, coalesce(p_monthly_max, 10000));
  v_daily_burst_max integer := greatest(1, coalesce(p_daily_burst_max, 1200));
  v_actor_limit integer := greatest(
    1,
    coalesce(p_actor_daily_limit, case when v_actor_type = 'member' then 10 else 5 end)
  );
  v_ip_limit integer := greatest(1, coalesce(p_guest_ip_daily_limit, 100));
  v_monthly_used integer := 0;
  v_daily_used integer := 0;
  v_actor_used integer := 0;
  v_ip_used integer := 0;
begin
  if v_actor_key is null then
    return jsonb_build_object(
      'allowed', false,
      'code', 'INVALID_ACTOR_KEY'
    );
  end if;

  insert into public.ai_global_monthly_usage (usage_month, call_count, updated_at)
  values (v_month, 0, now())
  on conflict (usage_month) do nothing;

  insert into public.ai_global_daily_usage (usage_date, call_count, updated_at)
  values (v_today, 0, now())
  on conflict (usage_date) do nothing;

  insert into public.ai_actor_daily_usage (actor_key, usage_date, call_count, last_feature, updated_at)
  values (v_actor_key, v_today, 0, v_feature, now())
  on conflict (actor_key, usage_date) do nothing;

  if v_ip_key is not null then
    insert into public.ai_actor_daily_usage (actor_key, usage_date, call_count, last_feature, updated_at)
    values (v_ip_key, v_today, 0, v_feature, now())
    on conflict (actor_key, usage_date) do nothing;
  end if;

  select call_count into v_monthly_used
  from public.ai_global_monthly_usage
  where usage_month = v_month
  for update;

  select call_count into v_daily_used
  from public.ai_global_daily_usage
  where usage_date = v_today
  for update;

  select call_count into v_actor_used
  from public.ai_actor_daily_usage
  where actor_key = v_actor_key and usage_date = v_today
  for update;

  if v_ip_key is not null then
    select call_count into v_ip_used
    from public.ai_actor_daily_usage
    where actor_key = v_ip_key and usage_date = v_today
    for update;
  end if;

  -- Check service global monthly & daily caps first
  if v_monthly_used >= v_monthly_max then
    return jsonb_build_object(
      'allowed', false,
      'code', 'MONTHLY_CAP_REACHED',
      'actor_type', v_actor_type,
      'monthly_used', v_monthly_used,
      'monthly_limit', v_monthly_max,
      'daily_used', v_daily_used,
      'daily_limit', v_daily_burst_max,
      'used', v_actor_used,
      'limit', v_actor_limit,
      'remaining', greatest(0, v_actor_limit - v_actor_used)
    );
  end if;

  if v_daily_used >= v_daily_burst_max then
    return jsonb_build_object(
      'allowed', false,
      'code', 'DAILY_BURST_CAP_REACHED',
      'actor_type', v_actor_type,
      'monthly_used', v_monthly_used,
      'monthly_limit', v_monthly_max,
      'daily_used', v_daily_used,
      'daily_limit', v_daily_burst_max,
      'used', v_actor_used,
      'limit', v_actor_limit,
      'remaining', greatest(0, v_actor_limit - v_actor_used)
    );
  end if;

  -- Shared campus Wi-Fi / eduroam IP burst limit (default 100/day, never blocks at 5/IP)
  if v_ip_key is not null and v_ip_used >= v_ip_limit then
    return jsonb_build_object(
      'allowed', false,
      'code', 'IP_RATE_LIMIT_REACHED',
      'actor_type', v_actor_type,
      'ip_used', v_ip_used,
      'ip_limit', v_ip_limit,
      'used', v_actor_used,
      'limit', v_actor_limit,
      'remaining', greatest(0, v_actor_limit - v_actor_used)
    );
  end if;

  -- Per-actor daily limit (member: 10, guest: 5)
  if not coalesce(p_bypass_personal, false) and v_actor_used >= v_actor_limit then
    return jsonb_build_object(
      'allowed', false,
      'code', case when v_actor_type = 'guest' then 'GUEST_DAILY_LIMIT_REACHED' else 'MEMBER_DAILY_LIMIT_REACHED' end,
      'actor_type', v_actor_type,
      'used', v_actor_used,
      'limit', v_actor_limit,
      'remaining', 0
    );
  end if;

  -- Atomic increment across all counters
  update public.ai_global_monthly_usage
  set call_count = call_count + 1, updated_at = now()
  where usage_month = v_month;

  update public.ai_global_daily_usage
  set call_count = call_count + 1, updated_at = now()
  where usage_date = v_today;

  update public.ai_actor_daily_usage
  set call_count = call_count + 1, last_feature = v_feature, updated_at = now()
  where actor_key = v_actor_key and usage_date = v_today;

  if v_ip_key is not null then
    update public.ai_actor_daily_usage
    set call_count = call_count + 1, last_feature = v_feature, updated_at = now()
    where actor_key = v_ip_key and usage_date = v_today;
  end if;

  return jsonb_build_object(
    'allowed', true,
    'code', 'OK',
    'actor_type', v_actor_type,
    'feature', v_feature,
    'used', v_actor_used + 1,
    'limit', v_actor_limit,
    'remaining', case when coalesce(p_bypass_personal, false) then v_actor_limit else greatest(0, v_actor_limit - (v_actor_used + 1)) end,
    'daily_used', v_daily_used + 1,
    'daily_limit', v_daily_burst_max,
    'monthly_used', v_monthly_used + 1,
    'monthly_limit', v_monthly_max,
    'ip_used', case when v_ip_key is not null then v_ip_used + 1 else null end,
    'ip_limit', case when v_ip_key is not null then v_ip_limit else null end
  );
end;
$$;

revoke all on function public.reserve_ai_quota(text, text, text, text, integer, integer, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.reserve_ai_quota(text, text, text, text, integer, integer, integer, integer, boolean) to service_role;

commit;
