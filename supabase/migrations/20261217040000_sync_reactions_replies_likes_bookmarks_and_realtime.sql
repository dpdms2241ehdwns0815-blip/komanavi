-- =============================================================================
-- KomaNavi 2026-12-17 (Part 2): Shared Message Reactions (DM & OpenChat),
-- Feed Nested Replies, Feed Likes & Bookmarks, Post Edit, and Atomic Poll/Schedule
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Share public.message_reactions across DM room & Group OpenChat members
-- -----------------------------------------------------------------------------
drop policy if exists "message_reactions_self_all" on public.message_reactions;
drop policy if exists "message_reactions_member_select" on public.message_reactions;
drop policy if exists "message_reactions_self_insert" on public.message_reactions;
drop policy if exists "message_reactions_self_update" on public.message_reactions;
drop policy if exists "message_reactions_self_delete" on public.message_reactions;

create policy "message_reactions_member_select"
  on public.message_reactions
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1
      from public.chat_members cm
      where cm.room_id::text = message_reactions.thread_id
        and cm.user_id = (select auth.uid())
    )
    or exists (
      select 1
      from public.campus_group_members gm
      where gm.group_id::text = message_reactions.thread_id
        and gm.user_id = (select auth.uid())
        and gm.is_active = true
    )
  );

create policy "message_reactions_self_insert"
  on public.message_reactions
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      thread_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or exists (
        select 1
        from public.chat_members cm
        where cm.room_id::text = message_reactions.thread_id
          and cm.user_id = (select auth.uid())
      )
      or exists (
        select 1
        from public.campus_group_members gm
        where gm.group_id::text = message_reactions.thread_id
          and gm.user_id = (select auth.uid())
          and gm.is_active = true
      )
    )
  );

create policy "message_reactions_self_update"
  on public.message_reactions
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "message_reactions_self_delete"
  on public.message_reactions
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. Nested replies on campus_feed_comments + likes/bookmarks tables & RPCs
-- -----------------------------------------------------------------------------
alter table public.campus_feed_comments
  add column if not exists parent_comment_id uuid references public.campus_feed_comments(id) on delete cascade,
  add column if not exists reply_to_author_name text;

create index if not exists idx_campus_feed_comments_parent
  on public.campus_feed_comments (parent_comment_id)
  where parent_comment_id is not null;

create table if not exists public.campus_feed_likes (
  post_id uuid not null references public.campus_feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.campus_feed_likes enable row level security;

drop policy if exists "campus_feed_likes_select_same_uni" on public.campus_feed_likes;
create policy "campus_feed_likes_select_same_uni"
  on public.campus_feed_likes
  for select
  to authenticated
  using (
    exists (
      select 1 from public.campus_feed_posts p
      where p.id = post_id
        and (
          p.university_id = (select public.current_user_university())
          or lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
        )
    )
  );

drop policy if exists "campus_feed_likes_self_insert" on public.campus_feed_likes;
create policy "campus_feed_likes_self_insert"
  on public.campus_feed_likes
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "campus_feed_likes_self_delete" on public.campus_feed_likes;
create policy "campus_feed_likes_self_delete"
  on public.campus_feed_likes
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, delete on public.campus_feed_likes to authenticated, service_role;

create table if not exists public.campus_feed_bookmarks (
  post_id uuid not null references public.campus_feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.campus_feed_bookmarks enable row level security;

drop policy if exists "campus_feed_bookmarks_self_all" on public.campus_feed_bookmarks;
create policy "campus_feed_bookmarks_self_all"
  on public.campus_feed_bookmarks
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, delete on public.campus_feed_bookmarks to authenticated, service_role;

-- Update list_campus_feed_posts & create_campus_feed_post to return likes/bookmarks/nested replies
create or replace function public.list_campus_feed_posts(p_limit int default 60)
returns setof jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'university_id', p.university_id,
    'author_id', p.author_id,
    'author_name', coalesce(nullif(u.nickname, ''), '在学生'),
    'author_faculty', coalesce(nullif(u.faculty, ''), '在学生'),
    'author_year', coalesce(u.grade, ''),
    'author_doodle_no', coalesce(u.doodle_no, 1),
    'author_avatar_url', coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    ),
    'author_bio', coalesce(
      case when jsonb_typeof(kp.specs) = 'object' then nullif(kp.specs->>'bio', '') else null end,
      ''
    ),
    'category', p.category,
    'caption', p.caption,
    'photo_url', p.photo_url,
    'photo_urls', coalesce(p.photo_urls, '{}'::text[]),
    'filter_preset', coalesce(p.filter_preset, 'none'),
    'photo_scene', p.photo_scene,
    'spot_label', p.spot_label,
    'linked_group_id', p.linked_group_id,
    'linked_group_title', coalesce(g.title, p.linked_group_title),
    'tags', coalesce(p.tags, '{}'::text[]),
    'report_count', coalesce(p.report_count, 0),
    'like_count', (select count(*)::int from public.campus_feed_likes l where l.post_id = p.id),
    'liked_by_me', exists (
      select 1 from public.campus_feed_likes l where l.post_id = p.id and l.user_id = (select auth.uid())
    ),
    'bookmarked_by_me', exists (
      select 1 from public.campus_feed_bookmarks b where b.post_id = p.id and b.user_id = (select auth.uid())
    ),
    'created_at', p.created_at,
    'comments', coalesce(comments.list, '[]'::jsonb)
  )
  from public.campus_feed_posts p
  left join public.users u on u.id = p.author_id
  left join public.komatomo_profiles kp on kp.user_id = p.author_id
  left join public.campus_groups g on g.id = p.linked_group_id and g.university_id = p.university_id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'author_id', c.author_id,
        'author_name', coalesce(nullif(cu.nickname, ''), c.author_name, '在学生'),
        'author_meta', c.author_meta,
        'author_doodle_no', coalesce(cu.doodle_no, 1),
        'author_avatar_url', coalesce(
          nullif(cu.custom_photo_key, ''),
          case
            when jsonb_typeof(ckp.photos) = 'array' then nullif(ckp.photos->0->>'customUrl', '')
            else null
          end
        ),
        'parent_comment_id', c.parent_comment_id,
        'reply_to_author_name', c.reply_to_author_name,
        'text', c.body,
        'created_at', c.created_at
      )
      order by c.created_at asc, c.id asc
    ) as list
    from public.campus_feed_comments c
    left join public.users cu on cu.id = c.author_id
    left join public.komatomo_profiles ckp on ckp.user_id = c.author_id
    where c.post_id = p.id
  ) comments on true
  where (
    p.university_id = (select public.current_user_university())
    or lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  )
    and coalesce(p.is_blinded, false) = false
    and coalesce(p.report_count, 0) < 3
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = (select auth.uid()) and ub.blocked_user_id = p.author_id)
         or (ub.blocker_id = p.author_id and ub.blocked_user_id = (select auth.uid()))
    )
  order by p.created_at desc, p.id desc
  limit greatest(1, least(100, coalesce(p_limit, 60)));
$$;

revoke all on function public.list_campus_feed_posts(int) from public, anon;
grant execute on function public.list_campus_feed_posts(int) to authenticated, service_role;

create or replace function public.add_campus_feed_comment_v2(
  p_post_id uuid,
  p_body text,
  p_parent_comment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_uni text;
  v_post_uni text;
  v_name text;
  v_faculty text;
  v_grade text;
  v_meta text;
  v_doodle smallint;
  v_avatar_url text;
  v_clean text := trim(coalesce(p_body, ''));
  v_parent_id uuid := null;
  v_reply_to text := null;
  v_row public.campus_feed_comments%rowtype;
begin
  if v_user is null then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;
  if char_length(v_clean) < 1 or char_length(v_clean) > 300 then
    raise exception 'FEED_INVALID_COMMENT';
  end if;

  select
    u.university_id,
    coalesce(nullif(u.nickname, ''), '在学生'),
    coalesce(nullif(u.faculty, ''), ''),
    coalesce(nullif(u.grade, ''), ''),
    coalesce(u.doodle_no, 1),
    coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    )
  into v_uni, v_name, v_faculty, v_grade, v_doodle, v_avatar_url
  from public.users u
  left join public.komatomo_profiles kp on kp.user_id = u.id
  where u.id = v_user;

  select university_id into v_post_uni
  from public.campus_feed_posts
  where id = p_post_id;

  if v_post_uni is null then
    raise exception 'FEED_POST_NOT_FOUND';
  end if;

  if v_uni is null or (
    v_post_uni <> v_uni
    and lower(coalesce((select auth.jwt())->>'email', '')) <> 'wootama0@protonmail.ch'
  ) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  if p_parent_comment_id is not null then
    select
      coalesce(c.parent_comment_id, c.id),
      coalesce(nullif(pu.nickname, ''), c.author_name, '在学生')
    into v_parent_id, v_reply_to
    from public.campus_feed_comments c
    left join public.users pu on pu.id = c.author_id
    where c.id = p_parent_comment_id
      and c.post_id = p_post_id;
  end if;

  v_meta := coalesce(nullif(trim(v_faculty || ' ' || v_grade), ''), '在学生');

  insert into public.campus_feed_comments (
    post_id,
    author_id,
    author_name,
    author_meta,
    parent_comment_id,
    reply_to_author_name,
    body
  )
  values (p_post_id, v_user, v_name, v_meta, v_parent_id, v_reply_to, v_clean)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'author_id', v_row.author_id,
    'author_name', v_row.author_name,
    'author_meta', v_row.author_meta,
    'author_doodle_no', v_doodle,
    'author_avatar_url', v_avatar_url,
    'parent_comment_id', v_row.parent_comment_id,
    'reply_to_author_name', v_row.reply_to_author_name,
    'text', v_row.body,
    'created_at', v_row.created_at
  );
end;
$$;

revoke all on function public.add_campus_feed_comment_v2(uuid, text, uuid) from public, anon;
grant execute on function public.add_campus_feed_comment_v2(uuid, text, uuid) to authenticated, service_role;

create or replace function public.toggle_campus_feed_like(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_uni text := public.current_user_university();
  v_post_uni text;
  v_liked boolean;
  v_count integer;
begin
  if v_user is null then raise exception 'FEED_AUTH_REQUIRED'; end if;
  select university_id into v_post_uni from public.campus_feed_posts where id = p_post_id;
  if v_post_uni is null then raise exception 'FEED_POST_NOT_FOUND'; end if;
  if v_uni is null or (
    v_post_uni <> v_uni
    and lower(coalesce((select auth.jwt())->>'email', '')) <> 'wootama0@protonmail.ch'
  ) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  if exists (select 1 from public.campus_feed_likes where post_id = p_post_id and user_id = v_user) then
    delete from public.campus_feed_likes where post_id = p_post_id and user_id = v_user;
    v_liked := false;
  else
    insert into public.campus_feed_likes (post_id, user_id) values (p_post_id, v_user) on conflict do nothing;
    v_liked := true;
  end if;

  select count(*)::int into v_count from public.campus_feed_likes where post_id = p_post_id;
  return jsonb_build_object('like_count', v_count, 'liked_by_me', v_liked);
end;
$$;

revoke all on function public.toggle_campus_feed_like(uuid) from public, anon;
grant execute on function public.toggle_campus_feed_like(uuid) to authenticated, service_role;

create or replace function public.toggle_campus_feed_bookmark(p_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_uni text := public.current_user_university();
  v_post_uni text;
begin
  if v_user is null then raise exception 'FEED_AUTH_REQUIRED'; end if;
  select university_id into v_post_uni from public.campus_feed_posts where id = p_post_id;
  if v_post_uni is null then raise exception 'FEED_POST_NOT_FOUND'; end if;
  if v_uni is null or (
    v_post_uni <> v_uni
    and lower(coalesce((select auth.jwt())->>'email', '')) <> 'wootama0@protonmail.ch'
  ) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  if exists (select 1 from public.campus_feed_bookmarks where post_id = p_post_id and user_id = v_user) then
    delete from public.campus_feed_bookmarks where post_id = p_post_id and user_id = v_user;
    return false;
  else
    insert into public.campus_feed_bookmarks (post_id, user_id) values (p_post_id, v_user) on conflict do nothing;
    return true;
  end if;
end;
$$;

revoke all on function public.toggle_campus_feed_bookmark(uuid) from public, anon;
grant execute on function public.toggle_campus_feed_bookmark(uuid) to authenticated, service_role;

create or replace function public.update_campus_feed_post(p_post_id uuid, p_input jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := (
    lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  );
  v_post public.campus_feed_posts%rowtype;
  v_caption text;
  v_spot text;
begin
  if v_user is null then raise exception 'FEED_AUTH_REQUIRED'; end if;
  select * into v_post from public.campus_feed_posts where id = p_post_id for update;
  if not found then raise exception 'FEED_POST_NOT_FOUND'; end if;
  if v_post.author_id <> v_user and not v_is_master then
    raise exception 'FEED_FORBIDDEN';
  end if;

  v_caption := case
    when p_input ? 'caption' then trim(coalesce(p_input->>'caption', ''))
    else v_post.caption
  end;
  if char_length(v_caption) < 1 or char_length(v_caption) > 500 then
    raise exception 'FEED_INVALID_CAPTION';
  end if;

  v_spot := case
    when p_input ? 'spot_label' then nullif(left(trim(coalesce(p_input->>'spot_label', '')), 40), '')
    else v_post.spot_label
  end;

  update public.campus_feed_posts
  set caption = v_caption,
      spot_label = v_spot
  where id = p_post_id
  returning * into v_post;

  return jsonb_build_object(
    'id', v_post.id,
    'caption', v_post.caption,
    'spot_label', v_post.spot_label
  );
end;
$$;

revoke all on function public.update_campus_feed_post(uuid, jsonb) from public, anon;
grant execute on function public.update_campus_feed_post(uuid, jsonb) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Add realtime publication for message_reactions and campus_feed_likes
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
    ) then
      alter publication supabase_realtime add table public.message_reactions;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'campus_feed_likes'
    ) then
      alter publication supabase_realtime add table public.campus_feed_likes;
    end if;
  end if;
end
$$;

commit;
