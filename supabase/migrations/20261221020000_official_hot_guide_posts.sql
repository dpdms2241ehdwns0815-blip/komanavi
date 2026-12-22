-- =============================================================================
-- KomaNavi 2026-12-21: Official School Intro / Guide Posts & HOT Pinning (Method 2)
--   1. Adds `is_official`, `official_badge`, `hot_pinned`, and `hot_pin_until`
--      to `public.posts` with strict non-admin insert/update guards.
--   2. Protects official posts from community reports and author blocks at the
--      RPC layer (`report_board_post_with_strike_v10`, `block_post_author`).
--   3. Exposes official/HOT-pin metadata in `get_masked_board_posts`,
--      `get_guest_board_list`, and `get_guest_post_detail`.
--   4. Adds admin-only RPCs `admin_create_official_post` and
--      `admin_update_post_official_pin` for managing pinned guides per university.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Schema columns & index on public.posts
-- -----------------------------------------------------------------------------
alter table public.posts
  add column if not exists is_official boolean not null default false,
  add column if not exists official_badge text null,
  add column if not exists hot_pinned boolean not null default false,
  add column if not exists hot_pin_until timestamptz null;

alter table public.posts
  drop constraint if exists posts_official_badge_check;
alter table public.posts
  add constraint posts_official_badge_check
  check (
    official_badge is null
    or official_badge in ('公式ガイド', '学校紹介', '運営お知らせ')
  );

create index if not exists idx_posts_university_hot_pinned
  on public.posts (university_id, hot_pinned, created_at desc)
  where hot_pinned = true and is_blinded = false;

-- -----------------------------------------------------------------------------
-- 2. Strict non-admin guards on INSERT & UPDATE of official/pin columns
-- -----------------------------------------------------------------------------
create or replace function public.trg_guard_posts_author_insert_fn()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
begin
  if current_user in ('authenticated', 'anon') and not v_is_admin then
    new.is_official := false;
    new.official_badge := null;
    new.hot_pinned := false;
    new.hot_pin_until := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_posts_author_insert on public.posts;
create trigger trg_guard_posts_author_insert
  before insert on public.posts
  for each row execute function public.trg_guard_posts_author_insert_fn();

create or replace function public.trg_guard_posts_author_update_fn()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
begin
  if current_user in ('authenticated', 'anon') and not v_is_admin then
    if new.id is distinct from old.id
      or new.university_id is distinct from old.university_id
      or new.board_id is distinct from old.board_id
      or new.author_id is distinct from old.author_id
      or new.like_count is distinct from old.like_count
      or new.comment_count is distinct from old.comment_count
      or new.report_count is distinct from old.report_count
      or new.is_blinded is distinct from old.is_blinded
      or new.blinded_at is distinct from old.blinded_at
      or new.appeal_status is distinct from old.appeal_status
      or new.created_at is distinct from old.created_at
      or new.is_official is distinct from old.is_official
      or new.official_badge is distinct from old.official_badge
      or new.hot_pinned is distinct from old.hot_pinned
      or new.hot_pin_until is distinct from old.hot_pin_until
    then
      raise exception 'POST_IMMUTABLE_COLUMN_UPDATE' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_posts_author_update on public.posts;
create trigger trg_guard_posts_author_update
  before update on public.posts
  for each row execute function public.trg_guard_posts_author_update_fn();

-- -----------------------------------------------------------------------------
-- 3. Protect official posts from report & author-block RPCs
-- -----------------------------------------------------------------------------
create or replace function public.report_board_post_with_strike_v10(
  p_post_id uuid,
  p_reporter_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reports integer := 0;
  v_blinded boolean := false;
  v_was_blinded boolean := false;
  v_now_blinded boolean := false;
  v_is_official boolean := false;
  v_author_id uuid;
  v_strikes integer := 0;
  v_ip_hash text;
begin
  if v_uid is null or p_reporter_id is distinct from v_uid then
    raise exception 'REPORTER_MISMATCH';
  end if;

  select coalesce(p.is_blinded, false), coalesce(p.is_official, false), p.author_id
    into v_was_blinded, v_is_official, v_author_id
    from public.posts p
   where p.id = p_post_id
     for update;
  if not found then
    raise exception 'POST_NOT_FOUND';
  end if;
  if v_is_official then
    raise exception 'CANNOT_REPORT_OFFICIAL_POST' using errcode = '42501';
  end if;

  v_ip_hash := encode(extensions.digest(p_reporter_id::text || ':' || p_post_id::text, 'sha256'), 'hex');

  insert into public.post_reports (post_id, reporter_id, ip_hash, reason, reason_category)
  values (p_post_id, p_reporter_id, v_ip_hash, 'community_report', 'other')
  on conflict (post_id, reporter_id) do nothing;

  select count(*)::integer into v_reports
    from public.post_reports
   where post_id = p_post_id;

  v_blinded := v_reports >= 3;

  update public.posts
     set report_count = v_reports,
         is_blinded = (is_blinded or v_blinded),
         blinded_at = case
           when (is_blinded or v_blinded) and blinded_at is null then now()
           else blinded_at
         end
   where id = p_post_id
   returning author_id, is_blinded into v_author_id, v_now_blinded;

  if v_now_blinded and not v_was_blinded and v_author_id is not null then
    update public.student_profiles
       set strike_count = coalesce(strike_count, 0) + 1,
           posting_restricted_until = case
             when coalesce(strike_count, 0) + 1 >= 3 then now() + interval '7 days'
             else posting_restricted_until
           end
     where user_id = v_author_id
     returning strike_count into v_strikes;
  elsif v_author_id is not null then
    select coalesce(strike_count, 0) into v_strikes
      from public.student_profiles
     where user_id = v_author_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'report_count', v_reports,
    'is_blinded', v_now_blinded,
    'author_strikes', coalesce(v_strikes, 0)
  );
end;
$$;

revoke all on function public.report_board_post_with_strike_v10(uuid, uuid) from public, anon;
grant execute on function public.report_board_post_with_strike_v10(uuid, uuid) to authenticated, service_role;

create or replace function public.block_post_author(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
  v_author_id uuid;
  v_post_uni text;
  v_is_anon boolean;
  v_is_official boolean;
  v_author_nick text;
  v_label text;
begin
  if v_uid is null or p_post_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select p.author_id, p.university_id, p.is_anonymous, coalesce(p.is_official, false)
    into v_author_id, v_post_uni, v_is_anon, v_is_official
    from public.posts p
   where p.id = p_post_id;

  if not found then
    raise exception 'POST_NOT_FOUND';
  end if;
  if v_is_official then
    raise exception 'CANNOT_BLOCK_OFFICIAL_POST' using errcode = '42501';
  end if;
  if v_author_id is null then
    raise exception 'POST_NOT_FOUND';
  end if;
  if not v_is_admin and (v_user_uni is null or v_post_uni <> v_user_uni) then
    raise exception 'FORBIDDEN_CROSS_UNIVERSITY' using errcode = '42501';
  end if;
  if v_author_id = v_uid then
    raise exception 'CANNOT_BLOCK_SELF';
  end if;

  if coalesce(v_is_anon, true) then
    v_label := 'anon_post:' || p_post_id::text;
  else
    select u.nickname into v_author_nick from public.users u where u.id = v_author_id;
    v_label := coalesce(nullif(btrim(v_author_nick), ''), v_author_id::text);
  end if;

  insert into public.user_blocks (blocker_id, university_id, blocked_label, blocked_user_id)
  values (v_uid, coalesce(v_post_uni, ''), v_label, v_author_id)
  on conflict (blocker_id, blocked_user_id) where blocked_user_id is not null
  do update set
    university_id = excluded.university_id,
    blocked_label = case
      when user_blocks.blocked_label like 'anon_post:%' then excluded.blocked_label
      else coalesce(nullif(btrim(user_blocks.blocked_label), ''), excluded.blocked_label)
    end;
end;
$$;

revoke all on function public.block_post_author(uuid) from public, anon;
grant execute on function public.block_post_author(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Expose official & HOT-pin columns in authenticated & guest RPCs
-- -----------------------------------------------------------------------------
drop function if exists public.get_masked_board_posts(text, uuid, timestamptz, integer);
create or replace function public.get_masked_board_posts(
  p_university_id text,
  p_board_id uuid default null,
  p_before_created_at timestamptz default null,
  p_limit integer default 60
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
  images jsonb,
  embed_url text,
  flea_status text,
  flea_spot text,
  flea_lat double precision,
  flea_lng double precision,
  hashtags text[],
  circle_badge text,
  event_schedule jsonb,
  like_count integer,
  comment_count integer,
  report_count integer,
  is_blinded boolean,
  is_official boolean,
  official_badge text,
  hot_pinned boolean,
  hot_pin_until timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
  v_safe_limit integer := greatest(1, least(coalesce(p_limit, 60), 100));
begin
  if v_uid is null then
    return;
  end if;
  if not v_is_admin and (v_user_uni is null or v_user_uni <> p_university_id) then
    return;
  end if;

  return query
  select
    p.id,
    p.university_id,
    p.board_id,
    case when coalesce(p.is_official, false) or p.is_anonymous or p.author_id is null then null else p.author_id end as author_id,
    case when coalesce(p.is_official, false) then false else coalesce(p.author_id = v_uid, false) end as is_mine,
    case when coalesce(p.is_official, false) then false else coalesce(p.is_anonymous, true) end as is_anonymous,
    case
      when coalesce(p.is_official, false) then 'コマナビ'
      when p.is_anonymous or p.author_id is null then null
      else u.nickname
    end as author_nickname,
    case
      when coalesce(p.is_official, false) or p.is_anonymous or p.author_id is null then null
      else coalesce(u.exp_points, 0)
    end as author_exp_points,
    p.title,
    p.body,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
    p.flea_status,
    p.flea_spot,
    p.flea_lat,
    p.flea_lng,
    p.hashtags,
    p.circle_badge,
    p.event_schedule,
    p.like_count,
    p.comment_count,
    p.report_count,
    p.is_blinded,
    coalesce(p.is_official, false) as is_official,
    p.official_badge,
    coalesce(p.hot_pinned, false) as hot_pinned,
    p.hot_pin_until,
    p.created_at
  from public.posts p
  left join public.users u on u.id = p.author_id
  where p.university_id = p_university_id
    and p.is_blinded = false
    and (p_board_id is null or p.board_id = p_board_id)
    and (p_before_created_at is null or p.created_at < p_before_created_at)
    and (
      coalesce(p.is_official, false)
      or p.author_id is null
      or not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = v_uid
          and ub.blocked_user_id = p.author_id
      )
    )
  order by
    (coalesce(p.hot_pinned, false) and (p.hot_pin_until is null or p.hot_pin_until > now())) desc,
    p.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

drop function if exists public.get_guest_board_list(text, text, integer, integer, text);
create or replace function public.get_guest_board_list(
  p_university_id text,
  p_category text default null,
  p_limit integer default 30,
  p_offset integer default 0,
  p_device_hash text default null
)
returns table (
  id uuid,
  board_id uuid,
  category text,
  title text,
  excerpt text,
  body text,
  is_anonymous boolean,
  author_nickname text,
  is_mine boolean,
  images jsonb,
  embed_url text,
  flea_status text,
  flea_spot text,
  flea_lat double precision,
  flea_lng double precision,
  likes_count integer,
  comments_count integer,
  has_image boolean,
  is_official boolean,
  official_badge text,
  hot_pinned boolean,
  hot_pin_until timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uni text := nullif(btrim(coalesce(p_university_id, '')), '');
  v_category text := nullif(btrim(coalesce(p_category, '')), '');
  v_hash text := nullif(lower(btrim(coalesce(p_device_hash, ''))), '');
  v_safe_limit integer := greatest(1, least(60, coalesce(p_limit, 30)));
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
    left(regexp_replace(coalesce(p.body, ''), E'[\\r\\n\\s]+', ' ', 'g'), 120) as excerpt,
    p.body,
    case when coalesce(p.is_official, false) then false else coalesce(p.is_anonymous, true) end as is_anonymous,
    case
      when coalesce(p.is_official, false) then 'コマナビ'
      when coalesce(p.is_anonymous, true) or p.author_id is null then null
      else u.nickname
    end as author_nickname,
    case
      when coalesce(p.is_official, false) then false
      else coalesce(v_hash is not null and p.guest_device_hash is not null and p.guest_device_hash = v_hash, false)
    end as is_mine,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
    p.flea_status,
    p.flea_spot,
    p.flea_lat,
    p.flea_lng,
    coalesce(p.like_count, 0) as likes_count,
    coalesce(p.comment_count, 0) as comments_count,
    (
      jsonb_typeof(coalesce(p.images, '[]'::jsonb)) = 'array'
      and jsonb_array_length(coalesce(p.images, '[]'::jsonb)) > 0
    ) as has_image,
    coalesce(p.is_official, false) as is_official,
    p.official_badge,
    coalesce(p.hot_pinned, false) as hot_pinned,
    p.hot_pin_until,
    p.created_at
  from public.posts p
  join public.boards b on b.id = p.board_id
  left join public.users u on u.id = p.author_id
  where p.university_id = v_uni
    and p.is_blinded = false
    and public.is_guest_public_board(b.name, b.is_minor)
    and (v_category is null or b.name = v_category)
  order by
    (coalesce(p.hot_pinned, false) and (p.hot_pin_until is null or p.hot_pin_until > now())) desc,
    p.created_at desc
  limit v_safe_limit
  offset v_safe_offset;
end;
$$;

revoke all on function public.get_guest_board_list(text, text, integer, integer, text) from public;
grant execute on function public.get_guest_board_list(text, text, integer, integer, text) to anon, authenticated, service_role;

create or replace function public.get_guest_post_detail(
  p_post_id uuid,
  p_university_id text,
  p_device_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uni text := nullif(btrim(coalesce(p_university_id, '')), '');
  v_hash text := lower(btrim(coalesce(p_device_hash, '')));
  v_post record;
  v_comments jsonb := '[]'::jsonb;
begin
  if v_uni is null or p_post_id is null or length(v_hash) < 16 or length(v_hash) > 128 then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_GUEST_REQUEST'
    );
  end if;

  select
    p.id,
    p.university_id,
    p.board_id,
    b.name as category,
    p.author_id as raw_author_id,
    p.guest_device_hash as raw_guest_hash,
    case when coalesce(p.is_official, false) then false else coalesce(p.is_anonymous, true) end as is_anonymous,
    case
      when coalesce(p.is_official, false) then 'コマナビ'
      when coalesce(p.is_anonymous, true) or p.author_id is null then null
      else u.nickname
    end as author_nickname,
    p.title,
    p.body,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
    p.flea_status,
    p.flea_spot,
    p.flea_lat,
    p.flea_lng,
    coalesce(p.hashtags, '{}'::text[]) as hashtags,
    coalesce(p.like_count, 0) as likes_count,
    coalesce(p.comment_count, 0) as comments_count,
    coalesce(p.is_official, false) as is_official,
    p.official_badge,
    coalesce(p.hot_pinned, false) as hot_pinned,
    p.hot_pin_until,
    p.created_at
  into v_post
  from public.posts p
  join public.boards b on b.id = p.board_id
  left join public.users u on u.id = p.author_id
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

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'post_id', c.post_id,
        'author_id', null,
        'author_nickname', case when coalesce(c.is_anonymous, true) or c.author_id is null then null else cu.nickname end,
        'is_anonymous', coalesce(c.is_anonymous, true),
        'is_mine', coalesce(c.guest_device_hash is not null and c.guest_device_hash = v_hash, false),
        'is_op', coalesce(
          (c.author_id is not null and v_post.raw_author_id is not null and c.author_id = v_post.raw_author_id)
          or (c.guest_device_hash is not null and v_post.raw_guest_hash is not null and c.guest_device_hash = v_post.raw_guest_hash),
          false
        ),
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
  left join public.users cu on cu.id = c.author_id
  where c.post_id = v_post.id;

  return jsonb_build_object(
    'ok', true,
    'already_read', true,
    'unlimited', true,
    'post', jsonb_build_object(
      'id', v_post.id,
      'university_id', v_post.university_id,
      'board_id', v_post.board_id,
      'category', v_post.category,
      'author_id', null,
      'author_nickname', v_post.author_nickname,
      'is_anonymous', v_post.is_anonymous,
      'is_mine', case when v_post.is_official then false else coalesce(v_post.raw_guest_hash is not null and v_post.raw_guest_hash = v_hash, false) end,
      'title', v_post.title,
      'content', v_post.body,
      'body', v_post.body,
      'images', v_post.images,
      'embed_url', v_post.embed_url,
      'flea_status', v_post.flea_status,
      'flea_spot', v_post.flea_spot,
      'flea_lat', v_post.flea_lat,
      'flea_lng', v_post.flea_lng,
      'hashtags', v_post.hashtags,
      'likes_count', v_post.likes_count,
      'comments_count', v_post.comments_count,
      'is_official', v_post.is_official,
      'official_badge', v_post.official_badge,
      'hot_pinned', v_post.hot_pinned,
      'hot_pin_until', v_post.hot_pin_until,
      'created_at', v_post.created_at
    ),
    'comments', v_comments
  );
end;
$$;

revoke all on function public.get_guest_post_detail(uuid, text, text) from public;
grant execute on function public.get_guest_post_detail(uuid, text, text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Admin-only RPCs for publishing & pinning official school intro / guide posts
-- -----------------------------------------------------------------------------
create or replace function public.admin_create_official_post(
  p_university_id text,
  p_board_name text,
  p_title text,
  p_body text,
  p_official_badge text default '公式ガイド',
  p_hot_pinned boolean default true,
  p_hot_pin_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_uni text := nullif(btrim(coalesce(p_university_id, '')), '');
  v_board_name text := coalesce(nullif(btrim(coalesce(p_board_name, '')), ''), '新入生板');
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_badge text := case
    when btrim(coalesce(p_official_badge, '')) in ('公式ガイド', '学校紹介', '運営お知らせ')
      then btrim(p_official_badge)
    else '公式ガイド'
  end;
  v_pin_until timestamptz := case
    when coalesce(p_hot_pinned, true) and p_hot_pin_days is not null and p_hot_pin_days > 0
      then now() + make_interval(days => least(p_hot_pin_days, 365))
    else null
  end;
  v_board_id uuid;
  v_slug text;
  v_post_id uuid;
  v_created_at timestamptz;
begin
  if not v_is_admin then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  if v_uni is null or v_title is null or v_body is null then
    raise exception 'INVALID_OFFICIAL_POST_INPUT';
  end if;

  select b.id
    into v_board_id
    from public.boards b
   where b.university_id = v_uni
     and b.name = v_board_name
   limit 1;

  if v_board_id is null then
    v_slug := 'official-' || substr(md5(v_uni || ':' || v_board_name), 1, 12);
    insert into public.boards (university_id, slug, name, is_official, is_minor, sort_order)
    values (v_uni, v_slug, v_board_name, true, false, 20)
    on conflict (university_id, slug) do update set name = excluded.name
    returning id into v_board_id;
  end if;

  insert into public.posts (
    university_id,
    board_id,
    author_id,
    is_anonymous,
    title,
    body,
    like_count,
    is_official,
    official_badge,
    hot_pinned,
    hot_pin_until
  )
  values (
    v_uni,
    v_board_id,
    v_uid,
    false,
    left(v_title, 160),
    left(v_body, 6000),
    0,
    true,
    v_badge,
    coalesce(p_hot_pinned, true),
    v_pin_until
  )
  returning id, created_at into v_post_id, v_created_at;

  return jsonb_build_object(
    'ok', true,
    'id', v_post_id,
    'university_id', v_uni,
    'board_id', v_board_id,
    'board_name', v_board_name,
    'official_badge', v_badge,
    'hot_pinned', coalesce(p_hot_pinned, true),
    'hot_pin_until', v_pin_until,
    'created_at', v_created_at
  );
end;
$$;

revoke all on function public.admin_create_official_post(text, text, text, text, text, boolean, integer) from public, anon;
grant execute on function public.admin_create_official_post(text, text, text, text, text, boolean, integer) to authenticated, service_role;

create or replace function public.admin_update_post_official_pin(
  p_post_id uuid,
  p_is_official boolean default null,
  p_hot_pinned boolean default null,
  p_official_badge text default null,
  p_hot_pin_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_row record;
  v_next_official boolean;
  v_next_pinned boolean;
  v_next_badge text;
  v_next_until timestamptz;
begin
  if not v_is_admin then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  if p_post_id is null then
    raise exception 'POST_NOT_FOUND';
  end if;

  select id, is_official, official_badge, hot_pinned, hot_pin_until
    into v_row
    from public.posts
   where id = p_post_id;

  if not found then
    raise exception 'POST_NOT_FOUND';
  end if;

  v_next_official := coalesce(p_is_official, v_row.is_official, false);
  v_next_pinned := coalesce(p_hot_pinned, v_row.hot_pinned, false);
  if not v_next_official then
    v_next_badge := null;
  elsif p_official_badge is not null and btrim(p_official_badge) in ('公式ガイド', '学校紹介', '運営お知らせ') then
    v_next_badge := btrim(p_official_badge);
  else
    v_next_badge := coalesce(v_row.official_badge, '公式ガイド');
  end if;

  if not v_next_pinned then
    v_next_until := null;
  elsif p_hot_pin_days is not null and p_hot_pin_days > 0 then
    v_next_until := now() + make_interval(days => least(p_hot_pin_days, 365));
  else
    v_next_until := null;
  end if;

  update public.posts
     set is_official = v_next_official,
         official_badge = v_next_badge,
         hot_pinned = v_next_pinned,
         hot_pin_until = v_next_until,
         is_anonymous = case when v_next_official then false else is_anonymous end
   where id = p_post_id;

  return jsonb_build_object(
    'ok', true,
    'id', p_post_id,
    'is_official', v_next_official,
    'official_badge', v_next_badge,
    'hot_pinned', v_next_pinned,
    'hot_pin_until', v_next_until
  );
end;
$$;

revoke all on function public.admin_update_post_official_pin(uuid, boolean, boolean, text, integer) from public, anon;
grant execute on function public.admin_update_post_official_pin(uuid, boolean, boolean, text, integer) to authenticated, service_role;

commit;
