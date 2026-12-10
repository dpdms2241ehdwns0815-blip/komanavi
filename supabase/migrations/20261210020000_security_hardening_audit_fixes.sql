begin;

drop policy if exists "chat_rooms_member_update" on public.chat_rooms;
create policy "chat_rooms_member_update" on public.chat_rooms
  for update to authenticated
  using (public.is_chat_member(id) and university_id = public.current_user_university())
  with check (public.is_chat_member(id) and university_id = public.current_user_university());

drop policy if exists "chat_members_invite_same_uni" on public.chat_members;
create policy "chat_members_invite_same_uni" on public.chat_members
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or (public.is_chat_member(room_id) and exists (
      select 1 from public.users u join public.chat_rooms r on r.id = room_id
      where u.id = user_id and u.university_id = r.university_id
    ))
  );

drop policy if exists "chat_members_self_or_manager_delete" on public.chat_members;
create policy "chat_members_self_or_manager_delete" on public.chat_members
  for delete to authenticated
  using (
    user_id = (select auth.uid()) or exists (
      select 1 from public.chat_members me
      where me.room_id = room_id and me.user_id = (select auth.uid()) and me.role in ('owner', 'admin')
    )
  );

-- Harden the SECURITY DEFINER routines created in the Dec 9 migration series.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.proname = any(array[
        'get_same_university_public_profiles', 'delete_my_account_immediately_v10',
        'get_masked_board_posts', 'get_guest_board_list', 'purge_expired_guest_post_reads',
        'get_guest_post_detail', 'reserve_ai_quota', 'check_deletion_cooldown_v1',
        'admin_clear_deletion_cooldown_v1'
      ])
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.signature);
    execute format('revoke all on function %s from public, anon', f.signature);
  end loop;
end $$;

alter table public.media_purge_queue add column if not exists storage_bucket text;
create index if not exists idx_media_purge_queue_storage_bucket
  on public.media_purge_queue (storage_bucket, created_at asc) where storage_bucket is not null;

create or replace function public.delete_my_account_immediately_v10(p_email text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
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
    v_hash := encode(digest(v_email, 'sha256'), 'hex');
    select exists(select 1 from public.deletion_cooldown_exemptions e where e.email_hash = v_hash) into v_is_exempt;
  end if;
  if v_email <> '' and not v_is_admin and not v_is_exempt then
    insert into public.deleted_account_cooldowns (email_hash, deleted_at, recoverable_until, recovered_at)
    values (v_hash, now(), now() + interval '30 days', null)
    on conflict (email_hash) do update set deleted_at = now(), recoverable_until = now() + interval '30 days', recovered_at = null;
  elsif v_hash is not null then
    delete from public.deleted_account_cooldowns where email_hash = v_hash;
  end if;

  if to_regclass('public.media_assets') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    select ma.owner_id, ma.object_key, ma.thumb_key, ma.bucket_kind from public.media_assets ma
    where ma.owner_id = v_uid and ma.status in ('pending', 'attached', 'deleted');
  end if;
  if to_regclass('storage.objects') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type, storage_bucket)
    select v_uid, o.name, null, 'public', o.bucket_id from storage.objects o
    where o.bucket_id in ('koma-voice-intros', 'koma-id-verify')
      and split_part(o.name, '/', 1) = v_uid::text
    on conflict do nothing;
  end if;

  delete from public.koma_id_verifications where user_id = v_uid;
  delete from public.koma_footprints where viewer_user_id = v_uid or target_user_id = v_uid::text;
  if to_regclass('public.location_pings') is not null then delete from public.location_pings where user_id = v_uid::text; end if;
  if to_regclass('public.push_tokens') is not null then delete from public.push_tokens where user_id = v_uid::text; end if;
  if to_regclass('public.iap_receipts') is not null then delete from public.iap_receipts where user_id = v_uid::text; end if;
  if to_regclass('public.user_blocks') is not null then delete from public.user_blocks where blocker_id = v_uid or blocked_id = v_uid; end if;
  if to_regclass('public.status_note_reads') is not null then delete from public.status_note_reads where reader_id = v_uid; end if;
  if to_regclass('public.status_notes') is not null then delete from public.status_notes where user_id = v_uid; end if;
  if to_regclass('public.user_rank_stats') is not null then delete from public.user_rank_stats where user_id = v_uid; end if;
  if to_regclass('public.professor_style_votes') is not null then delete from public.professor_style_votes where voter_user_id = v_uid; end if;
  if to_regclass('public.board_favorites') is not null then delete from public.board_favorites where user_id = v_uid; end if;
  if to_regclass('public.komatomo_profiles') is not null then delete from public.komatomo_profiles where user_id = v_uid; end if;
  delete from public.student_profiles where user_id = v_uid;
  if to_regclass('public.users') is not null then delete from public.users where id = v_uid; end if;
  delete from auth.users where id = v_uid;
  return jsonb_build_object('ok', true, 'purged', true, 'cooldown_days', case when (v_is_admin or v_is_exempt) then 0 else 30 end, 'exempt', (v_is_admin or v_is_exempt));
end;
$$;
revoke all on function public.delete_my_account_immediately_v10(text) from public, anon;
grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

create or replace function public.cleanup_expired_location_pings()
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare v_deleted bigint;
begin
  delete from public.location_pings
  where expires_at < now() or updated_at < now() - interval '24 hours';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.cleanup_expired_location_pings() from public, anon, authenticated;
grant execute on function public.cleanup_expired_location_pings() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('komanavi-cleanup-expired-location-pings', '15 * * * *', 'select public.cleanup_expired_location_pings()');
  end if;
end $$;

commit;
