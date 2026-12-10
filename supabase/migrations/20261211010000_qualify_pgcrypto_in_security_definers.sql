-- Keep pgcrypto calls working under hardened SECURITY DEFINER search paths.

begin;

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
    where o.bucket_id in ('koma-voice-intros', 'koma-id-verify')
      and split_part(o.name, '/', 1) = v_uid::text
    on conflict do nothing;
  end if;

  delete from public.koma_id_verifications where user_id = v_uid;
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

create or replace function public.admin_clear_deletion_cooldown_v1(
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_clean text := lower(trim(coalesce(p_email, '')));
  v_hash text;
  v_deleted integer := 0;
begin
  if not v_is_admin then
    raise exception 'Admin privileges required';
  end if;
  if v_clean = '' or position('@' in v_clean) = 0 then
    return jsonb_build_object('ok', false, 'error', 'INVALID_EMAIL');
  end if;

  v_hash := encode(extensions.digest(v_clean, 'sha256'), 'hex');
  delete from public.deleted_account_cooldowns
  where email_hash = v_hash;
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('ok', true, 'cleared', v_deleted > 0);
end;
$$;

create or replace function public.admin_finalize_koma_id_v10(
  p_verification_id uuid,
  p_decision text,
  p_identity_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_target_uid uuid;
  v_storage_path text;
  v_uni_name text;
  v_birth text;
  v_fallback_hash text;
begin
  if current_setting('role', true) <> 'service_role' and not v_is_admin then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if p_decision not in ('verified', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'invalid_decision');
  end if;

  select user_id, storage_path, university_name, declared_birth_date
    into v_target_uid, v_storage_path, v_uni_name, v_birth
    from public.koma_id_verifications
   where id = p_verification_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  v_fallback_hash := coalesce(
    nullif(trim(p_identity_hash), ''),
    encode(
      extensions.digest(
        coalesce(v_uni_name, '') || ':' || coalesce(v_birth, '') || ':' || coalesce(v_target_uid::text, ''),
        'sha256'
      ),
      'hex'
    )
  );

  insert into public.koma_id_cooldown_hashes (identity_hash, university_id, decision, cooldown_until)
  values (v_fallback_hash, v_uni_name, p_decision, now() + interval '30 days')
  on conflict (identity_hash) do update
    set decision = excluded.decision,
        cooldown_until = now() + interval '30 days';

  -- Immediately null storage_path in DB (client/admin also executes storage.remove(v_storage_path))
  update public.koma_id_verifications
     set ai_status = p_decision,
         reviewed_at = now(),
         storage_path = null,
         storage_expires_at = now()
   where id = p_verification_id;

  update public.student_profiles
     set id_verification_status = p_decision
   where user_id = v_target_uid;

  return jsonb_build_object(
    'ok', true,
    'decision', p_decision,
    'purged_storage_path', v_storage_path,
    'cooldown_hash', v_fallback_hash,
    'cooldown_days', 30
  );
end;
$$;

commit;
