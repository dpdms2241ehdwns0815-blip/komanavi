-- =============================================================================
-- KomaNavi: Anonymous Flea Market DM Privacy Hardening
--   Prevents de-anonymizing an anonymous `フリマ・譲ります` poster when a buyer
--   taps `出品者にメッセージする`:
--   1. Adds `flea_post_id` and `is_anonymous_peer` columns to `public.chat_rooms`.
--   2. For anonymous Flea posts (`is_anonymous = true`):
--      - NEVER reuses a pre-existing general 1:1 DM room between buyer & seller.
--      - Reuses only a dedicated post-scoped room (`flea_post_id = v_post.id`).
--      - Returns `seller_id = NULL` (never leaks `author_id` in RPC JSON).
--   3. For named Flea posts (`is_anonymous = false`):
--      - Reuses only non-anonymous 1:1 DM rooms (`is_anonymous_peer = false`).
-- =============================================================================

begin;

alter table public.chat_rooms
  add column if not exists flea_post_id uuid null references public.posts(id) on delete set null;

alter table public.chat_rooms
  add column if not exists is_anonymous_peer boolean not null default false;

create index if not exists idx_chat_rooms_flea_post_id
  on public.chat_rooms (flea_post_id)
  where flea_post_id is not null;

create or replace function public.create_or_get_flea_dm_room(p_post_id uuid)
returns table (
  room_id uuid,
  seller_id uuid,
  seller_name text,
  seller_doodle smallint,
  seller_avatar_url text,
  post_title text,
  created boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_uni text := public.current_user_university();
  v_post record;
  v_existing_room_id uuid;
  v_new_room_id uuid;
  v_seller_nick text;
  v_seller_doodle smallint := 0;
  v_seller_avatar text := null;
  v_room_title text;
  v_is_blocked boolean := false;
  v_is_anon boolean := false;
  v_out_seller_id uuid := null;
begin
  if v_uid is null or v_uni is null then
    raise exception 'FLEA_DM_AUTH_REQUIRED';
  end if;

  select
    p.id,
    p.university_id,
    p.author_id,
    p.is_anonymous,
    p.title,
    p.is_blinded,
    coalesce(p.flea_status, '募集中') as flea_status,
    b.name as board_name
  into v_post
  from public.posts p
  join public.boards b on b.id = p.board_id
  where p.id = p_post_id
    and p.university_id = v_uni
    and coalesce(p.is_blinded, false) = false;

  if not found then
    raise exception 'FLEA_POST_NOT_FOUND';
  end if;

  if v_post.board_name <> 'フリマ・譲ります' then
    raise exception 'FLEA_BOARD_ONLY';
  end if;

  if v_post.author_id is null or v_post.author_id = v_uid then
    raise exception 'FLEA_SELF_POST';
  end if;

  if v_post.flea_status = '取引完了' then
    raise exception 'FLEA_POST_COMPLETED';
  end if;

  if to_regclass('public.user_blocks') is not null then
    select exists (
      select 1
      from public.user_blocks ub
      where (ub.blocker_id = v_uid and ub.blocked_user_id = v_post.author_id)
         or (ub.blocker_id = v_post.author_id and ub.blocked_user_id = v_uid)
    )
    into v_is_blocked;

    if v_is_blocked then
      raise exception 'FLEA_USER_BLOCKED';
    end if;
  end if;

  v_is_anon := coalesce(v_post.is_anonymous, false);

  if v_is_anon then
    v_seller_nick := 'フリマ出品者';
    v_seller_doodle := 0;
    v_seller_avatar := null;
    v_out_seller_id := null;

    -- Only reuse a post-scoped anonymous Flea DM room (never collide with friend DMs)
    select r.id
    into v_existing_room_id
    from public.chat_rooms r
    join public.chat_members m1 on m1.room_id = r.id and m1.user_id = v_uid
    join public.chat_members m2 on m2.room_id = r.id and m2.user_id = v_post.author_id
    where r.university_id = v_uni
      and r.room_type = 'dm'
      and r.flea_post_id = v_post.id
      and coalesce(r.is_anonymous_peer, false) = true
      and (
        select count(*)
        from public.chat_members mc
        where mc.room_id = r.id
      ) = 2
    order by r.created_at desc
    limit 1;
  else
    select
      coalesce(nullif(btrim(u.nickname), ''), 'キャンパスメンバー'),
      coalesce(u.doodle_no, 0)::smallint,
      u.custom_photo_key
    into v_seller_nick, v_seller_doodle, v_seller_avatar
    from public.users u
    where u.id = v_post.author_id;

    v_out_seller_id := v_post.author_id;

    -- Reuse existing non-anonymous 1:1 DM room between buyer and seller in same university
    select r.id
    into v_existing_room_id
    from public.chat_rooms r
    join public.chat_members m1 on m1.room_id = r.id and m1.user_id = v_uid
    join public.chat_members m2 on m2.room_id = r.id and m2.user_id = v_post.author_id
    where r.university_id = v_uni
      and r.room_type = 'dm'
      and coalesce(r.is_anonymous_peer, false) = false
      and (
        select count(*)
        from public.chat_members mc
        where mc.room_id = r.id
      ) = 2
    order by r.created_at desc
    limit 1;
  end if;

  if v_existing_room_id is not null then
    return query
    select
      v_existing_room_id,
      v_out_seller_id,
      v_seller_nick,
      v_seller_doodle,
      v_seller_avatar,
      v_post.title,
      false;
    return;
  end if;

  v_new_room_id := gen_random_uuid();
  v_room_title := left(
    case
      when v_is_anon then 'フリマ: ' || coalesce(v_post.title, '出品')
      else v_seller_nick
    end,
    48
  );

  insert into public.chat_rooms (
    id,
    university_id,
    room_type,
    title,
    circle_badge,
    flea_post_id,
    is_anonymous_peer
  )
  values (
    v_new_room_id,
    v_uni,
    'dm',
    v_room_title,
    'none',
    v_post.id,
    v_is_anon
  );

  insert into public.chat_members (room_id, user_id, role)
  values
    (v_new_room_id, v_uid, 'owner'),
    (v_new_room_id, v_post.author_id, 'member')
  on conflict do nothing;

  insert into public.messages (id, room_id, sender_id, msg_type, body)
  values (
    gen_random_uuid(),
    v_new_room_id,
    v_uid,
    'text',
    '__KNM__:' || jsonb_build_object(
      't', 'フリマ「' || left(coalesce(v_post.title, '出品'), 32) || '」についてトークを開始しました',
      'sys', 'room_created'
    )::text
  );

  return query
  select
    v_new_room_id,
    v_out_seller_id,
    v_seller_nick,
    v_seller_doodle,
    v_seller_avatar,
    v_post.title,
    true;
end;
$$;

revoke all on function public.create_or_get_flea_dm_room(uuid) from public, anon;
grant execute on function public.create_or_get_flea_dm_room(uuid) to authenticated, service_role;

commit;
