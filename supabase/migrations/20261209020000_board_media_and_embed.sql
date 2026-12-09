-- =============================================================================
-- KomaNavi 2026-12-09: Board Image Attachments (2-Tier WebP + R2) & External Media Embeds
--   1) Adds `images jsonb not null default '[]'::jsonb` and `embed_url text`
--      to `public.posts` with safe array / https:// check constraints.
--   2) Recreates `public.v_posts_masked` and `public.get_masked_board_posts`
--      to expose `images` and `embed_url` while preserving strict anonymous
--      author masking and same-university isolation.
-- =============================================================================

begin;

alter table public.posts
  add column if not exists images jsonb not null default '[]'::jsonb,
  add column if not exists embed_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'posts_images_is_array'
  ) then
    alter table public.posts
      add constraint posts_images_is_array
      check (jsonb_typeof(images) = 'array' and jsonb_array_length(images) <= 4);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'posts_embed_url_https_only'
  ) then
    alter table public.posts
      add constraint posts_embed_url_https_only
      check (
        embed_url is null
        or (char_length(embed_url) <= 2048 and embed_url ~* '^https://[^[:space:]]+$')
      );
  end if;
end $$;

drop view if exists public.v_posts_masked;

create view public.v_posts_masked
with (security_invoker = true)
as
select
  p.id,
  p.university_id,
  p.board_id,
  case when p.is_anonymous then null else p.author_id end as author_id,
  (p.author_id = (select auth.uid())) as is_mine,
  p.is_anonymous,
  case when p.is_anonymous then null else u.nickname end as author_nickname,
  coalesce(u.exp_points, 0) as author_exp_points,
  p.title,
  p.body,
  p.images,
  p.embed_url,
  p.hashtags,
  p.circle_badge,
  p.event_schedule,
  p.like_count,
  p.comment_count,
  p.report_count,
  p.is_blinded,
  p.created_at
from public.posts p
left join public.users u on u.id = p.author_id;

grant select on public.v_posts_masked to authenticated, anon;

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
  images jsonb,
  embed_url text,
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
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_master boolean := lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch';
  v_user_uni text := public.current_user_university();
  v_safe_limit integer := greatest(1, least(50, coalesce(p_limit, 30)));
begin
  if v_uid is null then
    return;
  end if;
  if not v_is_master and (v_user_uni is null or p_university_id <> v_user_uni) then
    return;
  end if;

  return query
  select
    p.id,
    p.university_id,
    p.board_id,
    case when p.is_anonymous then null else p.author_id end as author_id,
    (p.author_id = v_uid) as is_mine,
    p.is_anonymous,
    case when p.is_anonymous then null else u.nickname end as author_nickname,
    coalesce(u.exp_points, 0) as author_exp_points,
    p.title,
    p.body,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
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
  order by p.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

commit;
