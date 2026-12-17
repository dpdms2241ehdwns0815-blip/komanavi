-- =============================================================================
-- KomaNavi 2026-12-17: Sprint 1 P0 DB Emergency Patch
--   Note: Timestamped 20261217050000 because 20261217040000 is already taken by
--   `20261217040000_sync_reactions_replies_likes_bookmarks_and_realtime.sql`.
--
--   1. [P0-01] Fix non-existent `user_blocks.blocked_id` -> `blocked_user_id`
--      in `open_or_rejoin_dm_room`, `create_or_get_flea_dm_room`, and
--      `after_dm_message_auto_reinvite` trigger (fixes 42703 runtime crashes
--      on 1:1 DM sends, DM re-opens, and Furima DM launches).
--   2. [P1] Add bidirectional `user_blocks` filtering and deterministic radial
--      pin dispersion within coarsened cells in `get_coarsened_live_campus_pings`.
--   3. [P1] Restrict `sync_university_komatomo_unlock` and
--      `get_university_komatomo_unlock_status` strictly to
--      `u.verification_tier = 'verified_student'` and `.ac.jp` confirmed emails
--      so provisional freshmen / non-.ac.jp accounts cannot inflate unlock count.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. P0-01: Fix `b.blocked_id` -> `b.blocked_user_id` in 1:1 DM & Furima DM RPCs/Trigger
-- -----------------------------------------------------------------------------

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
    where (b.blocker_id = v_uid and b.blocked_user_id = p_peer_id)
       or (b.blocker_id = p_peer_id and b.blocked_user_id = v_uid)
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
    where (b.blocker_id = v_uid and b.blocked_user_id = v_post.author_id)
       or (b.blocker_id = v_post.author_id and b.blocked_user_id = v_uid)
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
    where (b.blocker_id = new.sender_id and b.blocked_user_id = v_peer_id)
       or (b.blocker_id = v_peer_id and b.blocked_user_id = new.sender_id)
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

-- -----------------------------------------------------------------------------
-- 2. Map Live Pings: Bidirectional `user_blocks` Filter + Co-located Pin Offset
-- -----------------------------------------------------------------------------

create or replace function public.get_coarsened_live_campus_pings(
  p_campus_name text,
  p_limit integer default 50
)
returns table (
  user_id text,
  university_id text,
  campus_name text,
  nickname text,
  avatar_url text,
  doodle_idx integer,
  lat double precision,
  lng double precision,
  radius_meters integer,
  status_text text,
  is_sharing boolean,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_university_id text := (select public.current_user_university());
  v_limit integer := greatest(1, least(50, coalesce(p_limit, 50)));
begin
  if v_uid is null or v_university_id is null or nullif(trim(p_campus_name), '') is null then
    return;
  end if;

  return query
  with coarsened as (
    select
      p.user_id,
      p.university_id,
      p.campus_name,
      coalesce(nullif(u.nickname, ''), p.nickname) as resolved_nickname,
      u.custom_photo_key as resolved_avatar_url,
      case when u.doodle_no is not null then greatest(0, u.doodle_no - 1) else p.doodle_idx end as resolved_doodle_idx,
      round(p.lat / cell.lat_step) * cell.lat_step as base_lat,
      round(p.lng / cell.lng_step) * cell.lng_step as base_lng,
      cell.cell_m,
      p.status_text,
      p.updated_at,
      p.expires_at
    from public.location_pings p
    left join public.users u on u.id::text = p.user_id
    cross join lateral (
      select greatest(500, least(1500, coalesce(p.radius_meters, 500)))::double precision as cell_m
    ) resolution
    cross join lateral (
      select
        resolution.cell_m / 111320.0 as lat_step,
        resolution.cell_m / (111320.0 * greatest(abs(cos(radians(p.lat))), 0.2)) as lng_step,
        resolution.cell_m
    ) cell
    where p.university_id = v_university_id
      and p.campus_name = trim(p_campus_name)
      and p.is_sharing = true
      and p.expires_at > now()
      and p.updated_at > now() - interval '24 hours'
      and p.lat between -90 and 90
      and p.lng between -180 and 180
      and not exists (
        select 1
        from public.user_blocks b
        where (b.blocker_id = v_uid and (b.blocked_user_id::text = p.user_id or b.blocked_label = p.user_id))
           or (b.blocker_id::text = p.user_id and (b.blocked_user_id = v_uid or b.blocked_label = v_uid::text))
      )
    order by p.expires_at desc
    limit v_limit
  ),
  ranked as (
    select
      c.*,
      row_number() over (partition by c.base_lat, c.base_lng order by c.user_id) as cell_rank,
      count(*) over (partition by c.base_lat, c.base_lng) as cell_cnt
    from coarsened c
  ),
  dispersed as (
    select
      r.*,
      case
        when r.cell_cnt <= 1 then 0.0::double precision
        else least(r.cell_m * 0.18, 28.0 + 14.0 * floor((r.cell_rank - 1)::double precision / 8.0))
      end as offset_m,
      case
        when r.cell_cnt <= 1 then 0.0::double precision
        else 2.0 * pi() * ((r.cell_rank - 1)::double precision / greatest(1.0, least(8.0, r.cell_cnt::double precision)))
             + 0.35 * floor((r.cell_rank - 1)::double precision / 8.0)
      end as angle_rad
    from ranked r
  )
  select
    d.user_id,
    d.university_id,
    d.campus_name,
    d.resolved_nickname,
    d.resolved_avatar_url,
    d.resolved_doodle_idx,
    greatest(-90.0::double precision, least(90.0::double precision, d.base_lat + (d.offset_m * cos(d.angle_rad)) / 111320.0)),
    greatest(
      -180.0::double precision,
      least(
        180.0::double precision,
        d.base_lng + (d.offset_m * sin(d.angle_rad)) / (111320.0 * greatest(abs(cos(radians(d.base_lat))), 0.2))
      )
    ),
    d.cell_m::integer,
    d.status_text,
    true,
    d.updated_at
  from dispersed d
  order by d.expires_at desc;
end;
$$;

revoke all on function public.get_coarsened_live_campus_pings(text, integer) from public, anon;
grant execute on function public.get_coarsened_live_campus_pings(text, integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. KomaTomo 50-User Unlock: Strictly Count Verified `.ac.jp` Students Only
-- -----------------------------------------------------------------------------

create or replace function public.sync_university_komatomo_unlock(p_university_id text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_aliases text[];
  v_threshold integer;
  v_unlocked_at timestamptz;
  v_verified_count integer := 0;
begin
  if nullif(btrim(coalesce(p_university_id, '')), '') is null then
    return;
  end if;

  v_aliases := public.komatomo_university_id_aliases(p_university_id);

  select
    coalesce(min(u_row.komatomo_unlock_threshold), 50),
    max(u_row.komatomo_unlocked_at)
  into v_threshold, v_unlocked_at
  from public.universities u_row
  where u_row.id = any(v_aliases);

  if not found or v_unlocked_at is not null then
    return;
  end if;

  select count(distinct u.id)::integer
  into v_verified_count
  from public.users u
  join auth.users au on au.id = u.id
  where u.university_id = any(v_aliases)
    and u.verification_tier = 'verified_student'
    and coalesce(au.email, '') ilike '%.ac.jp'
    and au.email_confirmed_at is not null
    and coalesce(au.is_anonymous, false) = false
    and au.deleted_at is null
    and (au.banned_until is null or au.banned_until <= now());

  if v_verified_count >= greatest(1, v_threshold) then
    update public.universities
    set komatomo_unlocked_at = now()
    where id = any(v_aliases)
      and komatomo_unlocked_at is null;
  end if;
end;
$$;

revoke all on function public.sync_university_komatomo_unlock(text) from public, anon, authenticated;
grant execute on function public.sync_university_komatomo_unlock(text) to service_role;

drop trigger if exists trg_users_komatomo_unlock_sync on public.users;
create trigger trg_users_komatomo_unlock_sync
  after insert or update of university_id, verification_tier on public.users
  for each row
  execute function public.trg_sync_university_komatomo_unlock();

create or replace function public.get_university_komatomo_unlock_status(p_university_id text)
returns table (
  university_id text,
  verified_count integer,
  threshold integer,
  is_unlocked boolean,
  is_force_open boolean,
  unlocked_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_canonical text := public.canonical_komatomo_university_id(p_university_id);
  v_aliases text[] := public.komatomo_university_id_aliases(p_university_id);
  v_row_id text;
  v_threshold integer := 50;
  v_unlocked_at timestamptz := null;
  v_force_open boolean := false;
  v_verified_count integer := 0;
  v_is_unlocked boolean := false;
begin
  if nullif(v_canonical, '') is null then
    return;
  end if;

  select
    u_row.id,
    greatest(1, coalesce(u_row.komatomo_unlock_threshold, 50)),
    u_row.komatomo_unlocked_at,
    coalesce(u_row.komatomo_force_open, false)
  into v_row_id, v_threshold, v_unlocked_at, v_force_open
  from public.universities u_row
  where u_row.id = any(v_aliases)
  order by (u_row.id = v_canonical) desc, coalesce(u_row.is_active, false) desc
  limit 1;

  select count(distinct u.id)::integer
  into v_verified_count
  from public.users u
  join auth.users au on au.id = u.id
  where u.university_id = any(v_aliases)
    and u.verification_tier = 'verified_student'
    and coalesce(au.email, '') ilike '%.ac.jp'
    and au.email_confirmed_at is not null
    and coalesce(au.is_anonymous, false) = false
    and au.deleted_at is null
    and (au.banned_until is null or au.banned_until <= now());

  -- Permanently record unlock timestamp if threshold reached and not yet recorded
  if v_row_id is not null and v_unlocked_at is null and v_verified_count >= v_threshold then
    update public.universities
    set komatomo_unlocked_at = now()
    where id = any(v_aliases)
      and komatomo_unlocked_at is null;

    select max(komatomo_unlocked_at)
    into v_unlocked_at
    from public.universities
    where id = any(v_aliases);
  end if;

  v_is_unlocked := v_force_open or (v_unlocked_at is not null) or (v_verified_count >= v_threshold);

  return query
  select
    coalesce(v_row_id, v_canonical),
    v_verified_count,
    v_threshold,
    v_is_unlocked,
    v_force_open,
    v_unlocked_at;
end;
$$;

revoke all on function public.get_university_komatomo_unlock_status(text) from public;
grant execute on function public.get_university_komatomo_unlock_status(text) to anon, authenticated, service_role;

commit;
