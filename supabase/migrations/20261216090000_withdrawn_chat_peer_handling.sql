-- =============================================================================
-- KomaNavi: Withdrawn Chat Peer Handling (KakaoTalk Parity)
--   1. Adds `peer_withdrawn boolean not null default false` to `public.chat_rooms`.
--   2. Backfills existing orphaned 1:1 DM rooms (active peer gone + no pending invite).
--   3. Updates `delete_my_account_immediately_v10` to mark affected 1:1 DM rooms as
--      `peer_withdrawn = true` before cascading `public.users` / `auth.users`.
--   4. Adds `get_my_dm_room_peer_states(p_room_ids uuid[])` so clients distinguish
--      active peer / pending invite / withdrawn peer accurately without leaking PII.
--   5. Adds BEFORE INSERT guards on `public.messages` and `public.komatomo_messages`
--      so sending messages to a withdrawn 1:1 peer is rejected server-side too.
-- =============================================================================

begin;

alter table if exists public.chat_rooms
  add column if not exists peer_withdrawn boolean not null default false;

-- Backfill any existing 1:1 DM room whose peer already withdrew (leaving <2 active users and 0 valid pending invites)
do $$
begin
  if to_regclass('public.chat_invitations') is not null then
    update public.chat_rooms r
    set
      peer_withdrawn = true,
      title = case
        when coalesce(r.is_anonymous_peer, false) then r.title
        when btrim(coalesce(r.title, '')) in ('', '学生', 'キャンパスチャット', 'キャンパスメンバー') then '退会済みユーザー'
        else r.title
      end
    where r.room_type = 'dm'
      and coalesce(r.peer_withdrawn, false) = false
      and (
        select count(*)
        from public.chat_members cm
        join public.users u on u.id = cm.user_id
        where cm.room_id = r.id
      ) < 2
      and not exists (
        select 1
        from public.chat_invitations ci
        join public.users iu on iu.id = ci.user_id
        where ci.room_id = r.id
      );
  else
    update public.chat_rooms r
    set
      peer_withdrawn = true,
      title = case
        when coalesce(r.is_anonymous_peer, false) then r.title
        when btrim(coalesce(r.title, '')) in ('', '学生', 'キャンパスチャット', 'キャンパスメンバー') then '退会済みユーザー'
        else r.title
      end
    where r.room_type = 'dm'
      and coalesce(r.peer_withdrawn, false) = false
      and (
        select count(*)
        from public.chat_members cm
        join public.users u on u.id = cm.user_id
        where cm.room_id = r.id
      ) < 2;
  end if;
end $$;

-- Caller-scoped DM room peer status RPC
create or replace function public.get_my_dm_room_peer_states(p_room_ids uuid[])
returns table (
  room_id uuid,
  active_peer_count integer,
  pending_invite_count integer,
  peer_withdrawn boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    return;
  end if;

  if to_regclass('public.chat_invitations') is not null then
    return query
    with my_rooms as (
      select r.id, r.room_type, coalesce(r.peer_withdrawn, false) as stored_withdrawn
      from public.chat_rooms r
      join public.chat_members self_m
        on self_m.room_id = r.id
       and self_m.user_id = v_uid
      where r.id = any(coalesce(p_room_ids, '{}'::uuid[]))
    ),
    active_peers as (
      select cm.room_id, count(*)::integer as cnt
      from public.chat_members cm
      join public.users u on u.id = cm.user_id
      where cm.room_id in (select id from my_rooms)
        and cm.user_id <> v_uid
      group by cm.room_id
    ),
    pending_invites as (
      select ci.room_id, count(*)::integer as cnt
      from public.chat_invitations ci
      join public.users u on u.id = ci.user_id
      where ci.room_id in (select id from my_rooms)
        and ci.user_id <> v_uid
      group by ci.room_id
    )
    select
      mr.id as room_id,
      coalesce(ap.cnt, 0) as active_peer_count,
      coalesce(pi.cnt, 0) as pending_invite_count,
      (
        mr.stored_withdrawn
        or (mr.room_type = 'dm' and coalesce(ap.cnt, 0) = 0 and coalesce(pi.cnt, 0) = 0)
      ) as peer_withdrawn
    from my_rooms mr
    left join active_peers ap on ap.room_id = mr.id
    left join pending_invites pi on pi.room_id = mr.id;
  else
    return query
    with my_rooms as (
      select r.id, r.room_type, coalesce(r.peer_withdrawn, false) as stored_withdrawn
      from public.chat_rooms r
      join public.chat_members self_m
        on self_m.room_id = r.id
       and self_m.user_id = v_uid
      where r.id = any(coalesce(p_room_ids, '{}'::uuid[]))
    ),
    active_peers as (
      select cm.room_id, count(*)::integer as cnt
      from public.chat_members cm
      join public.users u on u.id = cm.user_id
      where cm.room_id in (select id from my_rooms)
        and cm.user_id <> v_uid
      group by cm.room_id
    )
    select
      mr.id as room_id,
      coalesce(ap.cnt, 0) as active_peer_count,
      0::integer as pending_invite_count,
      (
        mr.stored_withdrawn
        or (mr.room_type = 'dm' and coalesce(ap.cnt, 0) = 0)
      ) as peer_withdrawn
    from my_rooms mr
    left join active_peers ap on ap.room_id = mr.id;
  end if;
end;
$$;

revoke all on function public.get_my_dm_room_peer_states(uuid[]) from public, anon;
grant execute on function public.get_my_dm_room_peer_states(uuid[]) to authenticated;

-- Update account deletion RPC to flag 1:1 DM rooms before deleting public.users / auth.users
create or replace function public.delete_my_account_immediately_v10(p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_jwt_email text := lower(coalesce((select auth.jwt())->>'email', ''));
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_email text;
  v_hash text;
  v_is_exempt boolean := false;
begin
  if v_uid is null then raise exception 'Authentication required to delete account'; end if;
  v_email := coalesce(nullif(trim(v_jwt_email), ''), lower(trim(coalesce(p_email, ''))));
  if v_email <> '' then
    v_hash := encode(extensions.digest(v_email, 'sha256'), 'hex');
    select exists(select 1 from public.deletion_cooldown_exemptions e where e.email_hash = v_hash) into v_is_exempt;
  end if;
  if v_email <> '' and not v_is_admin and not v_is_exempt then
    insert into public.deleted_account_cooldowns (email_hash, deleted_at, recoverable_until, recovered_at)
    values (v_hash, now(), now() + interval '30 days', null)
    on conflict (email_hash) do update set deleted_at = now(), recoverable_until = now() + interval '30 days', recovered_at = null;
  elsif v_hash is not null then
    delete from public.deleted_account_cooldowns where email_hash = v_hash;
  end if;

  -- Mark 1:1 DM rooms involving this user as withdrawn so surviving peers see 退会済みユーザー and cannot send messages
  if to_regclass('public.chat_rooms') is not null then
    update public.chat_rooms r
    set
      peer_withdrawn = true,
      title = case
        when coalesce(r.is_anonymous_peer, false) then r.title
        else '退会済みユーザー'
      end
    where r.room_type = 'dm'
      and (
        exists (
          select 1 from public.chat_members cm
          where cm.room_id = r.id and cm.user_id = v_uid
        )
        or (
          to_regclass('public.chat_invitations') is not null
          and exists (
            select 1 from public.chat_invitations ci
            where ci.room_id = r.id and ci.user_id = v_uid
          )
        )
      );
  end if;

  if to_regclass('public.media_assets') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    select ma.owner_id, ma.object_key, ma.thumb_key, ma.bucket_kind
    from public.media_assets ma
    where ma.owner_id = v_uid and ma.status in ('pending', 'attached', 'deleted');
  end if;

  if to_regclass('storage.objects') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type, storage_bucket)
    select v_uid, o.name, null, 'public', o.bucket_id
    from storage.objects o
    where o.bucket_id in ('koma-voice-intros', 'avatars', 'post-images', 'komatomo-photos', 'chat-media')
      and (o.owner = v_uid or split_part(o.name, '/', 1) = v_uid::text)
    on conflict do nothing;
  end if;

  delete from public.koma_footprints where viewer_user_id = v_uid or target_user_id = v_uid::text;
  if to_regclass('public.location_pings') is not null then delete from public.location_pings where user_id = v_uid::text; end if;
  if to_regclass('public.push_tokens') is not null then delete from public.push_tokens where user_id = v_uid::text; end if;
  if to_regclass('public.iap_receipts') is not null then delete from public.iap_receipts where user_id = v_uid::text; end if;
  if to_regclass('public.user_blocks') is not null then
    delete from public.user_blocks where blocker_id = v_uid or blocked_user_id = v_uid;
  end if;
  if to_regclass('public.status_note_reads') is not null then delete from public.status_note_reads where reader_id = v_uid; end if;
  if to_regclass('public.status_notes') is not null then delete from public.status_notes where user_id = v_uid; end if;
  if to_regclass('public.user_rank_stats') is not null then delete from public.user_rank_stats where user_id = v_uid; end if;
  if to_regclass('public.professor_style_votes') is not null then delete from public.professor_style_votes where voter_user_id = v_uid; end if;
  if to_regclass('public.board_favorites') is not null then delete from public.board_favorites where user_id = v_uid; end if;
  if to_regclass('public.komatomo_profiles') is not null then delete from public.komatomo_profiles where user_id = v_uid; end if;
  delete from public.student_profiles where user_id = v_uid;
  if to_regclass('public.users') is not null then delete from public.users where id = v_uid; end if;
  delete from auth.users where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'purged', true,
    'cooldown_days', case when (v_is_admin or v_is_exempt) then 0 else 30 end,
    'exempt', (v_is_admin or v_is_exempt)
  );
end;
$$;

revoke all on function public.delete_my_account_immediately_v10(text) from public, anon;
grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

-- Server-side guard: block new messages to withdrawn 1:1 DM rooms (except system leave notices)
create or replace function public.guard_messages_withdrawn_dm()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room_type text;
  v_withdrawn boolean := false;
begin
  if coalesce(new.body, '') like '%__komanavi_chat_v2__%' and coalesce(new.body, '') like '%"from":"system"%' then
    return new;
  end if;
  select r.room_type, coalesce(r.peer_withdrawn, false)
  into v_room_type, v_withdrawn
  from public.chat_rooms r
  where r.id = new.room_id;

  if v_room_type = 'dm' and v_withdrawn then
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

-- Server-side guard: block new KomaTomo messages when the other participant no longer exists in public.users
create or replace function public.guard_komatomo_messages_withdrawn_peer()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_peer_id uuid;
begin
  select case when t.user_a = new.sender_id then t.user_b else t.user_a end
  into v_peer_id
  from public.komatomo_threads t
  where t.id = new.thread_id;

  if v_peer_id is not null and not exists (select 1 from public.users u where u.id = v_peer_id) then
    raise exception 'CHAT_PEER_WITHDRAWN';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.komatomo_messages') is not null then
    drop trigger if exists trg_guard_komatomo_messages_withdrawn_peer on public.komatomo_messages;
    create trigger trg_guard_komatomo_messages_withdrawn_peer
      before insert on public.komatomo_messages
      for each row
      execute function public.guard_komatomo_messages_withdrawn_peer();
  end if;
end $$;

commit;
