-- =============================================================================
-- KomaNavi 2026-12-07: Server-Side Anonymous Author Masking Views
--   1) v_posts_masked: returns author_id = NULL and author_nickname = NULL
--      whenever is_anonymous = true, while exposing boolean `is_mine`.
--   2) v_post_comments_masked: returns author_id = NULL and author_nickname = NULL
--      whenever is_anonymous = true, while exposing `is_mine` and `is_op`.
--   Uses security_invoker = true so existing table RLS policies remain enforced.
-- =============================================================================

begin;

drop view if exists public.v_post_comments_masked;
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

create view public.v_post_comments_masked
with (security_invoker = true)
as
select
  c.id,
  c.post_id,
  case when c.is_anonymous then null else c.author_id end as author_id,
  (c.author_id = (select auth.uid())) as is_mine,
  (c.author_id = p.author_id) as is_op,
  c.is_anonymous,
  c.anon_label,
  case when c.is_anonymous then null else u.nickname end as author_nickname,
  coalesce(u.exp_points, 0) as author_exp_points,
  c.body,
  c.upvotes,
  c.downvotes,
  c.created_at
from public.post_comments c
join public.posts p on p.id = c.post_id
left join public.users u on u.id = c.author_id;

grant select on public.v_posts_masked to authenticated, anon;
grant select on public.v_post_comments_masked to authenticated, anon;

commit;
