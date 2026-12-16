-- =============================================================================
-- KomaNavi 2026-12-16: KakaoTalk-style 1:1 DM leave / auto-reinvite & repair
-- -----------------------------------------------------------------------------
-- Fixes false "退会済みユーザー" when a 1:1 peer simply deletes/leaves a DM room:
--   1. Stores canonical 1:1 DM participant IDs (`dm_user_a`, `dm_user_b` with
--      `on delete set null`) on `public.chat_rooms` + `history_cleared_at` on
--      `public.chat_members` and `public.chat_dm_clear_states`.
--   2. Repairs existing 1:1 DM rooms falsely marked `peer_withdrawn = true` /
--      `'退会済みユーザー'` by 20261216090000 where both users still exist in
--      `public.users`.
--   3. Updates `get_my_dm_room_peer_states(uuid[])` to return peer metadata and
--      set `peer_withdrawn = true` ONLY when the other participant's account
--      no longer exists in `public.users` (never just because they left room).
--   4. Adds KakaoTalk auto-reinvite trigger on `public.messages` INSERT for
--      `room_type = 'dm'`: when User B sends a message while User A deleted/left
--      the room, User A is automatically re-inserted into `chat_members` with
--      `history_cleared_at` preserved so pre-delete messages stay hidden, and
--      `last_read_at < new.created_at` so the new message arrives unread.
--   5. Adds `leave_chat_room_clean(uuid)`, `open_or_rejoin_dm_room(...)`, and
--      updates `create_or_get_flea_dm_room(uuid)` so deleted rooms reuse cleanly
--      without duplicating room-creation system banners.
-- =============================================================================

begin;

alter table public.chat_rooms
  add column if not exists dm_user_a uuid references public.users(id) on delete set null,
  add column if not exists dm_user_b uuid references public.users(id) on delete set null;

create index if not exists idx_chat_rooms_dm_pair
  on public.chat_rooms (university_id, dm_user_a, dm_user_b)
  where room_type = 'dm';

alter table public.chat_members
  add column if not exists history_cleared_at timestamptz null;

create table if not exists public.chat_dm_clear_states (
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  cleared_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

alter table public.chat_dm_clear_states enable row level security;

drop policy if exists "chat_dm_clear_states_select_own" on public.chat_dm_clear_states;
create policy "chat_dm_clear_states_select_own"
  on public.chat_dm_clear_states
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Canonicalize 1:1 DM participants from existing members/invites/senders/flea post author
create or replace function public.sync_dm_room_participants(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.chat_rooms;
  v_ids uuid[];
  v_a uuid;
  v_b uuid;
  v_flea_title text;
begin
  select * into v_room
  from public.chat_rooms
  where id = p_room_id
  for update;

  if not found or v_room.room_type <> 'dm' then
    return;
  end if;

  select array_agg(uid order by uid::text)
  into v_ids
  from (
    select distinct cand.uid
    from (
      select v_room.dm_user_a as uid
      union
      select v_room.dm_user_b as uid
      union
      select cm.user_id as uid from public.chat_members cm where cm.room_id = p_room_id
      union
      select ci.user_id as uid from public.chat_invitations ci where ci.room_id = p_room_id
      union
      select ci.invited_by as uid from public.chat_invitations ci where ci.room_id = p_room_id
      union
      select m.sender_id as uid from public.messages m where m.room_id = p_room_id
      union
      select p.author_id as uid from public.posts p where v_room.flea_post_id is not null and p.id = v_room.flea_post_id
    ) cand
    join public.users u on u.id = cand.uid and u.university_id = v_room.university_id
    limit 2
  ) ordered;

  v_a := case when array_length(v_ids, 1) >= 1 then v_ids[1] else null end;
  v_b := case when array_length(v_ids, 1) >= 2 then v_ids[2] else null end;

  if v_a is not null and v_b is not null then
    if coalesce(v_room.is_anonymous_peer, false) and v_room.flea_post_id is not null and btrim(coalesce(v_room.title, '')) = '退会済みユーザー' then
      select p.title into v_flea_title from public.posts p where p.id = v_room.flea_post_id;
    end if;

    update public.chat_rooms
    set
      dm_user_a = v_a,
      dm_user_b = v_b,
      peer_withdrawn = false,
      title = case
        when btrim(coalesce(title, '')) = '退会済みユーザー' and coalesce(is_anonymous_peer, false)
          then left('フリマ: ' || coalesce(v_flea_title, '出品'), 48)
        when btrim(coalesce(title, '')) = '退会済みユーザー'
          then 'キャンパスチャット'
        else title
      end
    where id = p_room_id;
  else
    update public.chat_rooms
    set
      dm_user_a = coalesce(v_a, dm_user_a),
      dm_user_b = coalesce(v_b, dm_user_b)
    where id = p_room_id;
  end if;
end;
$$;

-- Backfill all existing 1:1 DM rooms and undo false peer_withdrawn flags where both users still exist
do $$
declare
  v_rec record;
begin
  for v_rec in
    select id from public.chat_rooms where room_type = 'dm'
  loop
    perform public.sync_dm_room_participants(v_rec.id);
  end loop;
end $$;

create or replace function public.trg_sync_dm_participants_from_child()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.sync_dm_room_participants(new.room_id);
  return new;
end;
$$;

drop trigger if exists trg_chat_members_sync_dm_pair on public.chat_members;
create trigger trg_chat_members_sync_dm_pair
  after insert on public.chat_members
  for each row
  execute function public.trg_sync_dm_participants_from_child();

drop trigger if exists trg_chat_invitations_sync_dm_pair on public.chat_invitations;
create trigger trg_chat_invitations_sync_dm_pair
  after insert on public.chat_invitations
  for each row
  execute function public.trg_sync_dm_participants_from_child();

-- Record cleared timestamp and preserve 1:1 pair when user directly leaves `chat_members`
create or replace function public.trg_chat_members_record_dm_leave()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room_type text;
  v_withdrawn boolean := false;
begin
  if pg_trigger_depth() > 1 then
    return old;
  end if;

  select r.room_type, coalesce(r.peer_withdrawn, false)
  into v_room_type, v_withdrawn
  from public.chat_rooms r
  where r.id = old.room_id;

  if v_room_type = 'dm' and not v_withdrawn and exists (select 1 from public.users u where u.id = old.user_id) then
    perform public.sync_dm_room_participants(old.room_id);
    insert into public.chat_dm_clear_states (room_id, user_id, cleared_at)
    values (old.room_id, old.user_id, now())
    on conflict (room_id, user_id) do update
      set cleared_at = greatest(public.chat_dm_clear_states.cleared_at, excluded.cleared_at);
  end if;

  return old;
end;
$$;

drop trigger if exists trg_chat_members_before_delete_dm_leave on public.chat_members;
create trigger trg_chat_members_before_delete_dm_leave
  before delete on public.chat_members
  for each row
  execute function public.trg_chat_members_record_dm_leave();

-- Mark 1:1 DM rooms peer_withdrawn = true ONLY when an account is actually deleted
create or replace function public.trg_users_before_delete_mark_dm_withdrawn()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.chat_rooms r
  set
    peer_withdrawn = true,
    title = case
      when coalesce(r.is_anonymous_peer, false) or r.title like 'フリマ: %' then r.title
      else '退会済みユーザー'
    end
  where r.room_type = 'dm'
    and (
      r.dm_user_a = old.id
      or r.dm_user_b = old.id
      or exists (
        select 1
        from public.chat_members cm
        where cm.room_id = r.id
          and cm.user_id = old.id
      )
      or exists (
        select 1
        from public.chat_invitations ci
        where ci.room_id = r.id
          and (ci.user_id = old.id or ci.invited_by = old.id)
      )
    );

  return old;
end;
$$;

drop trigger if exists trg_users_before_delete_mark_dm_withdrawn on public.users;
create trigger trg_users_before_delete_mark_dm_withdrawn
  before delete on public.users
  for each row
  execute function public.trg_users_before_delete_mark_dm_withdrawn();

-- Clean leave RPC: captures dm clear timestamp, syncs DM participant pair, deletes membership
create or replace function public.leave_chat_room_clean(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_room_type text;
begin
  if v_uid is null or p_room_id is null then
    return false;
  end if;

  select r.room_type into v_room_type
  from public.chat_rooms r
  where r.id = p_room_id;

  if v_room_type = 'dm' then
    perform public.sync_dm_room_participants(p_room_id);
    insert into public.chat_dm_clear_states (room_id, user_id, cleared_at)
    values (p_room_id, v_uid, now())
    on conflict (room_id, user_id) do update
      set cleared_at = greatest(public.chat_dm_clear_states.cleared_at, excluded.cleared_at);
  end if;

  delete from public.chat_members
  where room_id = p_room_id
    and user_id = v_uid;

  return true;
end;
$$;

revoke all on function public.leave_chat_room_clean(uuid) from public, anon;
grant execute on function public.leave_chat_room_clean(uuid) to authenticated, service_role;

-- Open or rejoin canonical 1:1 non-anonymous DM room so re-starting chat after local delete never orphans old room
create or replace function public.open_or_rejoin_dm_room(
  p_university_id text,
  p_peer_id uuid,
  p_title text,
  p_room_id uuid default null
)
returns table(room_id uuid, reused boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_uni text := public.current_user_university();
  v_pair_a uuid;
  v_pair_b uuid;
  v_existing_id uuid;
  v_new_id uuid;
  v_cleared_at timestamptz;
begin
  if v_uid is null or v_uni is null or p_university_id is distinct from v_uni then
    raise exception 'CHAT_CREATE_FORBIDDEN';
  end if;
  if p_peer_id is null or p_peer_id = v_uid then
    raise exception 'CHAT_INVALID_PEER';
  end if;
  if not exists (select 1 from public.users u where u.id = p_peer_id and u.university_id = v_uni) then
    raise exception 'CHAT_PEER_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = v_uid and b.blocked_id = p_peer_id)
       or (b.blocker_id = p_peer_id and b.blocked_id = v_uid)
  ) then
    raise exception 'CHAT_USER_BLOCKED';
  end if;

  v_pair_a := case when v_uid::text <= p_peer_id::text then v_uid else p_peer_id end;
  v_pair_b := case when v_uid::text <= p_peer_id::text then p_peer_id else v_uid end;

  select r.id into v_existing_id
  from public.chat_rooms r
  where r.university_id = v_uni
    and r.room_type = 'dm'
    and coalesce(r.is_anonymous_peer, false) = false
    and r.flea_post_id is null
    and r.dm_user_a = v_pair_a
    and r.dm_user_b = v_pair_b
  order by r.created_at desc
  limit 1;

  if v_existing_id is not null then
    select cs.cleared_at into v_cleared_at
    from public.chat_dm_clear_states cs
    where cs.room_id = v_existing_id and cs.user_id = v_uid;

    insert into public.chat_members (room_id, user_id, role, last_read_at, history_cleared_at)
    values (v_existing_id, v_uid, 'member', now(), v_cleared_at)
    on conflict (room_id, user_id) do update
      set last_read_at = now();

    update public.chat_rooms
    set peer_withdrawn = false
    where id = v_existing_id
      and peer_withdrawn = true;

    return query select v_existing_id, true;
    return;
  end if;

  v_new_id := coalesce(p_room_id, gen_random_uuid());
  insert into public.chat_rooms (
    id, university_id, room_type, title, circle_badge, dm_user_a, dm_user_b, peer_withdrawn
  )
  values (
    v_new_id, v_uni, 'dm', left(coalesce(nullif(btrim(p_title), ''), 'キャンパスチャット'), 48),
    'none', v_pair_a, v_pair_b, false
  );

  insert into public.chat_members (room_id, user_id, role)
  values (v_new_id, v_uid, 'owner')
  on conflict do nothing;

  insert into public.chat_invitations (room_id, user_id, invited_by)
  values (v_new_id, p_peer_id, v_uid)
  on conflict do nothing;

  return query select v_new_id, false;
end;
$$;

revoke all on function public.open_or_rejoin_dm_room(text, uuid, text, uuid) from public, anon;
grant execute on function public.open_or_rejoin_dm_room(text, uuid, text, uuid) to authenticated, service_role;

-- Update Flea DM RPC to reuse deleted rooms cleanly via (dm_user_a, dm_user_b) without duplicating room_created banners
create or replace function public.create_or_get_flea_dm_room(p_post_id uuid)
returns table(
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
  v_is_anon boolean := false;
  v_existing_room_id uuid;
  v_new_room_id uuid;
  v_room_title text;
  v_seller_nick text := 'フリマ出品者';
  v_seller_doodle smallint := 0;
  v_seller_avatar text := null;
  v_out_seller_id uuid := null;
  v_pair_a uuid;
  v_pair_b uuid;
  v_cleared_at timestamptz;
begin
  if v_uid is null or v_uni is null then
    raise exception 'FLEA_DM_AUTH_REQUIRED';
  end if;

  select p.id, p.author_id, p.university_id, p.board, p.title, p.is_anon, p.flea_status
  into v_post
  from public.posts p
  where p.id = p_post_id;

  if not found or v_post.university_id is distinct from v_uni then
    raise exception 'FLEA_POST_NOT_FOUND';
  end if;

  if v_post.author_id = v_uid then
    raise exception 'FLEA_SELF_POST';
  end if;

  if v_post.flea_status in ('取引完了', '手渡し完了') then
    raise exception 'FLEA_POST_COMPLETED';
  end if;

  if not exists (
    select 1 from public.users u
    where u.id = v_post.author_id
      and u.university_id = v_uni
  ) then
    raise exception 'CHAT_PEER_WITHDRAWN';
  end if;

  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = v_uid and b.blocked_id = v_post.author_id)
       or (b.blocker_id = v_post.author_id and b.blocked_id = v_uid)
  ) then
    raise exception 'FLEA_USER_BLOCKED';
  end if;

  v_is_anon := coalesce(v_post.is_anon, false);
  v_pair_a := case when v_uid::text <= v_post.author_id::text then v_uid else v_post.author_id end;
  v_pair_b := case when v_uid::text <= v_post.author_id::text then v_post.author_id else v_uid end;

  if v_is_anon then
    v_seller_nick := 'フリマ出品者';
    v_seller_doodle := 0;
    v_seller_avatar := null;
    v_out_seller_id := null;

    select r.id
    into v_existing_room_id
    from public.chat_rooms r
    where r.university_id = v_uni
      and r.room_type = 'dm'
      and r.flea_post_id = v_post.id
      and coalesce(r.is_anonymous_peer, false) = true
      and (
        (r.dm_user_a = v_pair_a and r.dm_user_b = v_pair_b)
        or (
          exists (select 1 from public.chat_members m1 where m1.room_id = r.id and m1.user_id = v_uid)
          and exists (select 1 from public.chat_members m2 where m2.room_id = r.id and m2.user_id = v_post.author_id)
        )
      )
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

    select r.id
    into v_existing_room_id
    from public.chat_rooms r
    where r.university_id = v_uni
      and r.room_type = 'dm'
      and coalesce(r.is_anonymous_peer, false) = false
      and (
        (r.dm_user_a = v_pair_a and r.dm_user_b = v_pair_b)
        or (
          exists (select 1 from public.chat_members m1 where m1.room_id = r.id and m1.user_id = v_uid)
          and exists (select 1 from public.chat_members m2 where m2.room_id = r.id and m2.user_id = v_post.author_id)
        )
      )
    order by r.created_at desc
    limit 1;
  end if;

  if v_existing_room_id is not null then
    select cs.cleared_at into v_cleared_at
    from public.chat_dm_clear_states cs
    where cs.room_id = v_existing_room_id and cs.user_id = v_uid;

    insert into public.chat_members (room_id, user_id, role, last_read_at, history_cleared_at)
    values (v_existing_room_id, v_uid, 'member', now(), v_cleared_at)
    on conflict (room_id, user_id) do nothing;

    perform public.sync_dm_room_participants(v_existing_room_id);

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
    is_anonymous_peer,
    dm_user_a,
    dm_user_b,
    peer_withdrawn
  )
  values (
    v_new_room_id,
    v_uni,
    'dm',
    v_room_title,
    'none',
    v_post.id,
    v_is_anon,
    v_pair_a,
    v_pair_b,
    false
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

-- Accurate DM peer state RPC: peer_withdrawn = true ONLY when the peer account no longer exists in public.users
drop function if exists public.get_my_dm_room_peer_states(uuid[]);
create or replace function public.get_my_dm_room_peer_states(p_room_ids uuid[])
returns table(
  room_id uuid,
  active_peer_count bigint,
  pending_invite_count bigint,
  peer_withdrawn boolean,
  peer_left_room boolean,
  peer_id uuid,
  peer_name text,
  peer_avatar_url text,
  peer_doodle_no smallint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or p_room_ids is null or array_length(p_room_ids, 1) is null then
    return;
  end if;

  return query
  with my_rooms as (
    select
      r.id,
      r.room_type,
      r.university_id,
      coalesce(r.is_anonymous_peer, false) as is_anon,
      coalesce(r.peer_withdrawn, false) as stored_withdrawn,
      r.dm_user_a,
      r.dm_user_b
    from public.chat_rooms r
    where r.id = any(p_room_ids)
      and exists (
        select 1
        from public.chat_members cm_self
        where cm_self.room_id = r.id
          and cm_self.user_id = v_uid
      )
  ),
  active_peers as (
    select cm.room_id, count(*)::bigint as cnt, min(cm.user_id::text)::uuid as first_peer_id
    from public.chat_members cm
    join public.users u on u.id = cm.user_id
    where cm.room_id in (select id from my_rooms)
      and cm.user_id <> v_uid
    group by cm.room_id
  ),
  pending_invites as (
    select ci.room_id, count(*)::bigint as cnt, min(ci.user_id::text)::uuid as first_invite_id
    from public.chat_invitations ci
    join public.users u on u.id = ci.user_id
    where ci.room_id in (select id from my_rooms)
      and ci.user_id <> v_uid
    group by ci.room_id
  ),
  resolved_peers as (
    select
      mr.*,
      coalesce(ap.cnt, 0) as active_cnt,
      coalesce(pi.cnt, 0) as pending_cnt,
      coalesce(
        ap.first_peer_id,
        pi.first_invite_id,
        case
          when mr.dm_user_a is not null and mr.dm_user_a <> v_uid
            and exists (select 1 from public.users u where u.id = mr.dm_user_a and u.university_id = mr.university_id)
            then mr.dm_user_a
          when mr.dm_user_b is not null and mr.dm_user_b <> v_uid
            and exists (select 1 from public.users u where u.id = mr.dm_user_b and u.university_id = mr.university_id)
            then mr.dm_user_b
          else null
        end
      ) as known_peer_id
    from my_rooms mr
    left join active_peers ap on ap.room_id = mr.id
    left join pending_invites pi on pi.room_id = mr.id
  )
  select
    rp.id as room_id,
    rp.active_cnt as active_peer_count,
    rp.pending_cnt as pending_invite_count,
    (
      rp.room_type = 'dm'
      and rp.known_peer_id is null
      and rp.stored_withdrawn
    ) as peer_withdrawn,
    (
      rp.room_type = 'dm'
      and rp.known_peer_id is not null
      and rp.active_cnt = 0
      and rp.pending_cnt = 0
    ) as peer_left_room,
    case when rp.is_anon then null else u.id end as peer_id,
    case
      when rp.is_anon and rp.known_peer_id is not null then 'フリマ出品者'
      when u.id is not null then coalesce(nullif(btrim(u.nickname), ''), 'キャンパスメンバー')
      else null
    end as peer_name,
    case when rp.is_anon then null else u.custom_photo_key end as peer_avatar_url,
    case when rp.is_anon or u.id is null then null else coalesce(u.doodle_no, 1)::smallint end as peer_doodle_no
  from resolved_peers rp
  left join public.users u on u.id = rp.known_peer_id;
end;
$$;

revoke all on function public.get_my_dm_room_peer_states(uuid[]) from public, anon;
grant execute on function public.get_my_dm_room_peer_states(uuid[]) to authenticated, service_role;

-- Update withdrawn DM insert guard: only block when no active peer user exists
create or replace function public.guard_messages_withdrawn_dm()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.chat_rooms;
  v_is_system boolean := false;
  v_has_live_peer boolean := false;
begin
  v_is_system := (
    coalesce(new.body, '') like '__KN_CHAT_V1__:%'
    or coalesce(new.body, '') like '__KNM__:%'
    or coalesce(new.body, '') like '%__komanavi_chat_v2__%'
  ) and (
    coalesce(new.body, '') ~ '"from"\s*:\s*"system"'
    or coalesce(new.body, '') ~ '"sys"\s*:'
  );

  if v_is_system then
    return new;
  end if;

  select * into v_room
  from public.chat_rooms r
  where r.id = new.room_id;

  if not found or v_room.room_type <> 'dm' then
    return new;
  end if;

  v_has_live_peer := (
    (v_room.dm_user_a is not null and v_room.dm_user_a <> new.sender_id and exists (select 1 from public.users u where u.id = v_room.dm_user_a))
    or (v_room.dm_user_b is not null and v_room.dm_user_b <> new.sender_id and exists (select 1 from public.users u where u.id = v_room.dm_user_b))
    or exists (
      select 1 from public.chat_members cm
      join public.users u on u.id = cm.user_id
      where cm.room_id = new.room_id and cm.user_id <> new.sender_id
    )
    or exists (
      select 1 from public.chat_invitations ci
      join public.users u on u.id = ci.user_id
      where ci.room_id = new.room_id and ci.user_id <> new.sender_id
    )
  );

  if coalesce(v_room.peer_withdrawn, false) and not v_has_live_peer then
    raise exception 'CHAT_PEER_WITHDRAWN';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_messages_withdrawn_dm on public.messages;
create trigger trg_guard_messages_withdrawn_dm
  before insert on public.messages
  for each row
  execute function public.guard_messages_withdrawn_dm();

-- KakaoTalk auto-reinvite trigger: when sending a non-system DM message in a 1:1 DM room,
-- automatically restore the other participant into chat_members with history_cleared_at preserved
create or replace function public.after_dm_message_auto_reinvite()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.chat_rooms;
  v_is_system boolean := false;
  v_peer_id uuid;
  v_cleared_at timestamptz;
  v_cut timestamptz;
begin
  v_is_system := (
    coalesce(new.body, '') like '__KN_CHAT_V1__:%'
    or coalesce(new.body, '') like '__KNM__:%'
    or coalesce(new.body, '') like '%__komanavi_chat_v2__%'
  ) and (
    coalesce(new.body, '') ~ '"from"\s*:\s*"system"'
    or coalesce(new.body, '') ~ '"sys"\s*:'
  );

  if v_is_system then
    return new;
  end if;

  select * into v_room
  from public.chat_rooms r
  where r.id = new.room_id;

  if not found or v_room.room_type <> 'dm' then
    return new;
  end if;

  v_peer_id := coalesce(
    case
      when v_room.dm_user_a is not null and v_room.dm_user_a <> new.sender_id then v_room.dm_user_a
      when v_room.dm_user_b is not null and v_room.dm_user_b <> new.sender_id then v_room.dm_user_b
      else null
    end,
    (
      select ci.user_id from public.chat_invitations ci
      where ci.room_id = new.room_id and ci.user_id <> new.sender_id
      limit 1
    ),
    (
      select p.author_id from public.posts p
      where v_room.flea_post_id is not null and p.id = v_room.flea_post_id and p.author_id <> new.sender_id
      limit 1
    )
  );

  if v_peer_id is null then
    return new;
  end if;

  if not exists (
    select 1 from public.users u
    where u.id = v_peer_id
      and u.university_id = v_room.university_id
  ) then
    return new;
  end if;

  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = new.sender_id and b.blocked_id = v_peer_id)
       or (b.blocker_id = v_peer_id and b.blocked_id = new.sender_id)
  ) then
    return new;
  end if;

  if not exists (
    select 1 from public.chat_members cm
    where cm.room_id = new.room_id
      and cm.user_id = v_peer_id
  ) then
    select cs.cleared_at into v_cleared_at
    from public.chat_dm_clear_states cs
    where cs.room_id = new.room_id
      and cs.user_id = v_peer_id;

    v_cut := least(
      coalesce(v_cleared_at, new.created_at - interval '1 millisecond'),
      new.created_at - interval '1 millisecond'
    );

    delete from public.chat_invitations
    where room_id = new.room_id
      and user_id = v_peer_id;

    insert into public.chat_members (room_id, user_id, role, last_read_at, history_cleared_at)
    values (new.room_id, v_peer_id, 'member', v_cut, v_cut)
    on conflict (room_id, user_id) do nothing;
  end if;

  if coalesce(v_room.peer_withdrawn, false) then
    update public.chat_rooms
    set peer_withdrawn = false
    where id = new.room_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_messages_after_dm_auto_reinvite on public.messages;
create trigger trg_messages_after_dm_auto_reinvite
  after insert on public.messages
  for each row
  execute function public.after_dm_message_auto_reinvite();

-- Ensure chat_members & chat_rooms are in supabase_realtime so auto-reinvited users sync immediately
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['chat_members', 'chat_rooms'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;

commit;
