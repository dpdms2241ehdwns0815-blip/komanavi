begin;

-- Remove every legacy student-ID review and retention entry point.
drop function if exists public.admin_finalize_koma_id_v10(uuid, text, text);
drop function if exists public.admin_finalize_koma_id_v10(uuid, text);
drop function if exists public.purge_expired_koma_id_docs_v10();

-- Queue remaining originals before removing their metadata table or bucket policies.
insert into public.media_purge_queue (owner_id, object_key, bucket_type, storage_bucket)
select split_part(o.name, '/', 1)::uuid, o.name, 'public', o.bucket_id
  from storage.objects o
 where o.bucket_id = 'koma-id-verify'
   and split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
on conflict do nothing;

-- Storage policies created by earlier versions varied by name; remove only policies
-- that mention the legacy bucket, preserving unrelated storage access rules.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) like '%koma-id-verify%'
  loop
    execute format('drop policy if exists %I on storage.objects', p.policyname);
  end loop;
end $$;

drop table if exists public.koma_id_verifications;
drop table if exists public.koma_id_cooldown_hashes;
alter table if exists public.student_profiles drop column if exists id_verification_status;

-- Preserve the durable R2/Storage purge queue before deleting the account row.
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

  if to_regclass('public.media_assets') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type)
    select ma.owner_id, ma.object_key, ma.thumb_key, ma.bucket_kind from public.media_assets ma
    where ma.owner_id = v_uid and ma.status in ('pending', 'attached', 'deleted');
  end if;
  if to_regclass('storage.objects') is not null then
    insert into public.media_purge_queue (owner_id, object_key, thumb_key, bucket_type, storage_bucket)
    select v_uid, o.name, null, 'public', o.bucket_id from storage.objects o
    where o.bucket_id = 'koma-voice-intros'
      and split_part(o.name, '/', 1) = v_uid::text
    on conflict do nothing;
  end if;

  delete from public.koma_footprints where viewer_user_id = v_uid or target_user_id = v_uid::text;
  if to_regclass('public.location_pings') is not null then delete from public.location_pings where user_id = v_uid::text; end if;
  if to_regclass('public.push_tokens') is not null then delete from public.push_tokens where user_id = v_uid::text; end if;
  if to_regclass('public.iap_receipts') is not null then delete from public.iap_receipts where user_id = v_uid::text; end if;
  if to_regclass('public.user_blocks') is not null then delete from public.user_blocks where blocker_id = v_uid; end if;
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

commit;
