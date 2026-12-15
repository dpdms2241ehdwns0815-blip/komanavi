-- =============================================================================
-- KomaNavi: Open Official Boards to Guests (Unlimited Read + Anonymous-Only Write)
--   1. Makes `posts.author_id`, `post_comments.author_id`, and `media_assets.owner_id`
--      nullable and adds `guest_device_hash` for server-verified guest writes.
--      (Direct `anon` INSERT/UPDATE/DELETE RLS remains strictly denied.)
--   2. Opens ALL 8 official non-minor boards for unlimited guest reading via
--      `get_guest_board_list` and `get_guest_post_detail` (4-post wall removed).
--   3. Adds `is_guest_writable_board` allowing guest anonymous posts/comments on
--      general official boards while keeping `フリマ・譲ります` write/DM and
--      `ミニ板` creation strictly authenticated-member only.
--   4. Updates `get_masked_board_posts` and `get_masked_post_comments` so
--      guest-authored (`author_id IS NULL`) rows render seamlessly as anonymous
--      and preserve OP (`主`) badges on guest threads.
-- =============================================================================

begin;

-- 1. Schema support for server-mediated anonymous guest posts, comments & board images
alter table public.posts alter column author_id drop not null;
alter table public.posts add column if not exists guest_device_hash text null;
create index if not exists idx_posts_guest_device_hash
  on public.posts (guest_device_hash)
  where guest_device_hash is not null;

alter table public.post_comments alter column author_id drop not null;
alter table public.post_comments add column if not exists guest_device_hash text null;
create index if not exists idx_post_comments_guest_device_hash
  on public.post_comments (guest_device_hash)
  where guest_device_hash is not null;

alter table public.media_assets alter column owner_id drop not null;
alter table public.media_assets add column if not exists guest_device_hash text null;
create index if not exists idx_media_assets_guest_device_hash
  on public.media_assets (guest_device_hash)
  where guest_device_hash is not null;

-- 2. Board eligibility helpers
--    - Read: all official non-minor boards
--    - Write: all general official non-minor boards EXCEPT `フリマ・譲ります`
create or replace function public.is_guest_public_board(
  p_board_name text,
  p_is_minor boolean default false
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select
    not coalesce(p_is_minor, false)
    and coalesce(btrim(p_board_name), '') <> '';
$$;

revoke all on function public.is_guest_public_board(text, boolean) from public;
grant execute on function public.is_guest_public_board(text, boolean) to anon, authenticated, service_role;

create or replace function public.is_guest_writable_board(
  p_board_name text,
  p_is_minor boolean default false
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select
    public.is_guest_public_board(p_board_name, p_is_minor)
    and btrim(p_board_name) !~ '(フリマ|譲ります|譲渡)';
$$;

revoke all on function public.is_guest_writable_board(text, boolean) from public;
grant execute on function public.is_guest_writable_board(text, boolean) to anon, authenticated, service_role;

-- 3. Guest Board List RPC (unlimited official boards, full card fields, anon-masked)
drop function if exists public.get_guest_board_list(text, text, integer, integer);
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
    coalesce(p.is_anonymous, true) as is_anonymous,
    case when coalesce(p.is_anonymous, true) or p.author_id is null then null else u.nickname end as author_nickname,
    coalesce(v_hash is not null and p.guest_device_hash is not null and p.guest_device_hash = v_hash, false) as is_mine,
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
    p.created_at
  from public.posts p
  join public.boards b on b.id = p.board_id
  left join public.users u on u.id = p.author_id
  where p.university_id = v_uni
    and p.is_blinded = false
    and public.is_guest_public_board(b.name, b.is_minor)
    and (v_category is null or b.name = v_category)
  order by p.created_at desc
  limit v_safe_limit
  offset v_safe_offset;
end;
$$;

revoke all on function public.get_guest_board_list(text, text, integer, integer, text) from public;
grant execute on function public.get_guest_board_list(text, text, integer, integer, text) to anon, authenticated, service_role;

-- 4. Guest Post Detail RPC (unlimited read across all official boards, respects anon/named & guest OP)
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
    coalesce(p.is_anonymous, true) as is_anonymous,
    case when coalesce(p.is_anonymous, true) or p.author_id is null then null else u.nickname end as author_nickname,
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
      'is_mine', coalesce(v_post.raw_guest_hash is not null and v_post.raw_guest_hash = v_hash, false),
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
      'created_at', v_post.created_at
    ),
    'comments', v_comments
  );
end;
$$;

revoke all on function public.get_guest_post_detail(uuid, text, text) from public;
grant execute on function public.get_guest_post_detail(uuid, text, text) to anon, authenticated, service_role;

-- 5. Keep authenticated RPCs null-safe for guest-authored posts/comments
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
    case when p.is_anonymous or p.author_id is null then null else p.author_id end as author_id,
    coalesce(p.author_id = v_uid, false) as is_mine,
    coalesce(p.is_anonymous, true) as is_anonymous,
    case when p.is_anonymous or p.author_id is null then null else u.nickname end as author_nickname,
    case when p.is_anonymous or p.author_id is null then null else coalesce(u.exp_points, 0) end as author_exp_points,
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
    p.created_at
  from public.posts p
  left join public.users u on u.id = p.author_id
  where p.university_id = p_university_id
    and p.is_blinded = false
    and (p_board_id is null or p.board_id = p_board_id)
    and (p_before_created_at is null or p.created_at < p_before_created_at)
    and (
      p.author_id is null
      or not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = v_uid
          and ub.blocked_user_id = p.author_id
      )
    )
  order by p.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

drop function if exists public.get_masked_post_comments(uuid[]);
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
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_user_uni text := (select public.current_user_university());
begin
  if v_uid is null or p_post_ids is null or cardinality(p_post_ids) = 0 or cardinality(p_post_ids) > 100 then
    return;
  end if;
  return query
  select
    c.id,
    c.post_id,
    case when c.is_anonymous or c.author_id is null then null else c.author_id end,
    coalesce(c.author_id = v_uid, false),
    coalesce(
      (c.author_id is not null and p.author_id is not null and c.author_id = p.author_id)
      or (c.guest_device_hash is not null and p.guest_device_hash is not null and c.guest_device_hash = p.guest_device_hash),
      false
    ),
    coalesce(c.is_anonymous, true),
    c.anon_label,
    case when c.is_anonymous or c.author_id is null then null else u.nickname end,
    case when c.is_anonymous or c.author_id is null then null else coalesce(u.exp_points, 0) end,
    c.body,
    coalesce(c.upvotes, 0),
    coalesce(c.downvotes, 0),
    c.created_at
  from public.post_comments c
  join public.posts p on p.id = c.post_id
  left join public.users u on u.id = c.author_id
  where c.post_id = any(p_post_ids)
    and p.is_blinded = false
    and (v_is_admin or p.university_id = v_user_uni)
    and (
      c.author_id is null
      or not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = v_uid
          and ub.blocked_user_id = c.author_id
      )
    )
  order by c.created_at asc;
end;
$$;

revoke all on function public.get_masked_post_comments(uuid[]) from public, anon;
grant execute on function public.get_masked_post_comments(uuid[]) to authenticated, service_role;

commit;
