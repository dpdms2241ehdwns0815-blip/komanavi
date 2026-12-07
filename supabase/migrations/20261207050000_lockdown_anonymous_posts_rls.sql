-- =============================================================================
-- KomaNavi 2026-12-07: Strict Lockdown of Direct Anonymous Author Reads
--   1) Restricts direct SELECT on `public.posts` and `public.post_comments`
--      to the row owner (`author_id = auth.uid()`) or master admin, preventing
--      direct REST scraping of `/rest/v1/posts?select=author_id`.
--   2) Exposes SECURITY DEFINER RPCs `get_masked_board_posts` and
--      `get_masked_post_comments` that enforce same-university isolation and
--      return `author_id = NULL`, `author_nickname = NULL` when `is_anonymous = true`
--      while returning boolean `is_mine` / `is_op`.
-- =============================================================================

begin;

-- 1. Restrict direct SELECT on base tables to self or master admin
drop policy if exists "posts_same_uni_read" on public.posts;
create policy "posts_same_uni_read" on public.posts
  for select
  to authenticated
  using (
    author_id = (select auth.uid())
    or lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch'
  );

drop policy if exists "post_comments_same_uni_read" on public.post_comments;
create policy "post_comments_same_uni_read" on public.post_comments
  for select
  to authenticated
  using (
    author_id = (select auth.uid())
    or lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch'
  );

-- 2. SECURITY DEFINER RPC: get_masked_board_posts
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

-- 3. SECURITY DEFINER RPC: get_masked_post_comments
create or replace function public.get_masked_post_comments(
  p_post_ids uuid[]
)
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
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_master boolean := lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch';
  v_user_uni text := public.current_user_university();
begin
  if v_uid is null or p_post_ids is null or cardinality(p_post_ids) = 0 then
    return;
  end if;

  return query
  select
    c.id,
    c.post_id,
    case when c.is_anonymous then null else c.author_id end as author_id,
    (c.author_id = v_uid) as is_mine,
    (c.author_id = p.author_id) as is_op,
    c.is_anonymous,
    c.anon_label,
    case when c.is_anonymous then null else u.nickname end as author_nickname,
    coalesce(u.exp_points, 0) as author_exp_points,
    c.body,
    coalesce(c.upvotes, 0) as upvotes,
    coalesce(c.downvotes, 0) as downvotes,
    c.created_at
  from public.post_comments c
  join public.posts p on p.id = c.post_id
  left join public.users u on u.id = c.author_id
  where c.post_id = any(p_post_ids)
    and p.is_blinded = false
    and (v_is_master or p.university_id = v_user_uni)
  order by c.created_at asc;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

revoke all on function public.get_masked_post_comments(uuid[]) from public, anon;
grant execute on function public.get_masked_post_comments(uuid[]) to authenticated, service_role;

commit;
