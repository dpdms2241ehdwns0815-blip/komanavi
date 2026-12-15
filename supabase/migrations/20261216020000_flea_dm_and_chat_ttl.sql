-- =============================================================================
-- KomaNavi: Flea Market Seller Direct Message RPC + KakaoTalk-style 30d Chat TTL
--   1. `create_or_get_flea_dm_room(p_post_id uuid)`:
--      Securely connects a buyer on a `フリマ・譲ります` post to the seller via
--      a 1:1 DM room (reusing an existing DM room if one exists), supporting both
--      named and anonymous Flea posts without exposing `author_id` on public boards.
--   2. `purge_expired_chat_messages(p_retention_days integer default 30)`:
--      Trims server-side messages older than `p_retention_days` (min 7d) from
--      regular DM/circle rooms while preserving rooms referenced in moderation
--      takedown reports and leaving client-side IndexedDB local histories intact.
-- =============================================================================

begin;

-- 1. Flea Market Seller DM RPC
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

  select
    coalesce(nullif(btrim(u.nickname), ''), 'キャンパスメンバー'),
    coalesce(u.doodle_no, 0)::smallint,
    u.custom_photo_key
  into v_seller_nick, v_seller_doodle, v_seller_avatar
  from public.users u
  where u.id = v_post.author_id;

  if coalesce(v_post.is_anonymous, false) then
    v_seller_nick := 'フリマ出品者';
    v_seller_avatar := null;
  end if;

  -- Reuse existing 1:1 DM room between buyer and seller in same university
  select r.id
  into v_existing_room_id
  from public.chat_rooms r
  join public.chat_members m1 on m1.room_id = r.id and m1.user_id = v_uid
  join public.chat_members m2 on m2.room_id = r.id and m2.user_id = v_post.author_id
  where r.university_id = v_uni
    and r.room_type = 'dm'
    and (
      select count(*)
      from public.chat_members mc
      where mc.room_id = r.id
    ) = 2
  order by r.created_at desc
  limit 1;

  if v_existing_room_id is not null then
    return query
    select
      v_existing_room_id,
      v_post.author_id,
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
      when coalesce(v_post.is_anonymous, false) then 'フリマ: ' || coalesce(v_post.title, '出品')
      else v_seller_nick
    end,
    48
  );

  insert into public.chat_rooms (id, university_id, room_type, title, circle_badge)
  values (v_new_room_id, v_uni, 'dm', v_room_title, 'none');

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
    v_post.author_id,
    v_seller_nick,
    v_seller_doodle,
    v_seller_avatar,
    v_post.title,
    true;
end;
$$;

revoke all on function public.create_or_get_flea_dm_room(uuid) from public, anon;
grant execute on function public.create_or_get_flea_dm_room(uuid) to authenticated, service_role;

-- 2. KakaoTalk-style server-side message retention cleanup (service_role cron only)
create or replace function public.purge_expired_chat_messages(p_retention_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer := greatest(7, coalesce(p_retention_days, 30));
  v_cutoff timestamptz := now() - make_interval(days => v_days);
  v_deleted_dm integer := 0;
  v_deleted_koma integer := 0;
begin
  -- Delete messages older than cutoff in regular dm/circle rooms,
  -- excluding rooms referenced in moderation takedown reports.
  with deleted_rows as (
    delete from public.messages m
    using public.chat_rooms r
    where m.room_id = r.id
      and r.room_type in ('dm', 'circle')
      and m.created_at < v_cutoff
      and not exists (
        select 1
        from public.content_takedown_reports ctr
        where ctr.target_ref like '%' || r.id::text || '%'
      )
    returning 1
  )
  select count(*)::integer into v_deleted_dm from deleted_rows;

  if to_regclass('public.komatomo_messages') is not null then
    execute $sql$
      with deleted_koma as (
        delete from public.komatomo_messages km
        where km.created_at < $1
          and not exists (
            select 1
            from public.content_takedown_reports ctr
            where ctr.target_ref like '%' || km.thread_id::text || '%'
          )
        returning 1
      )
      select count(*)::integer from deleted_koma
    $sql$
    into v_deleted_koma
    using v_cutoff;
  end if;

  return coalesce(v_deleted_dm, 0) + coalesce(v_deleted_koma, 0);
end;
$$;

revoke all on function public.purge_expired_chat_messages(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_chat_messages(integer) to service_role;

commit;
