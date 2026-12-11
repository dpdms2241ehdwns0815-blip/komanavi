begin;

-- Replace every historical policy that can access the private voice-intro bucket.
do $$
declare
  p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (
        policyname = 'Users manage own koma voice intro'
        or coalesce(qual, '') ilike '%koma-voice-intros%'
        or coalesce(with_check, '') ilike '%koma-voice-intros%'
      )
  loop
    execute format('drop policy if exists %I on storage.objects', p.policyname);
  end loop;
end;
$$;

drop policy if exists koma_voice_intros_select_own_folder on storage.objects;
create policy koma_voice_intros_select_own_folder
  on storage.objects for select to authenticated
  using (
    bucket_id = 'koma-voice-intros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists koma_voice_intros_insert_own_folder on storage.objects;
create policy koma_voice_intros_insert_own_folder
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'koma-voice-intros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists koma_voice_intros_update_own_folder on storage.objects;
create policy koma_voice_intros_update_own_folder
  on storage.objects for update to authenticated
  using (
    bucket_id = 'koma-voice-intros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'koma-voice-intros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists koma_voice_intros_delete_own_folder on storage.objects;
create policy koma_voice_intros_delete_own_folder
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'koma-voice-intros'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Admin review is authorized only by trusted app_metadata or service_role.
-- Preserve manual-review originals for up to 30 days after the decision.
drop function if exists public.admin_finalize_koma_id_v10(uuid, text, text);
create or replace function public.admin_finalize_koma_id_v10(
  p_verification_id uuid,
  p_decision text,
  p_identity_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_target_uid uuid;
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

  select user_id, university_name, declared_birth_date
    into v_target_uid, v_uni_name, v_birth
    from public.koma_id_verifications
   where id = p_verification_id
     and ai_status = 'manual_review'
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found_or_not_pending');
  end if;

  v_fallback_hash := coalesce(
    nullif(trim(p_identity_hash), ''),
    encode(extensions.digest(
      coalesce(v_uni_name, '') || ':' || coalesce(v_birth, '') || ':' || coalesce(v_target_uid::text, ''),
      'sha256'
    ), 'hex')
  );

  insert into public.koma_id_cooldown_hashes (identity_hash, university_id, decision, cooldown_until)
  values (v_fallback_hash, v_uni_name, p_decision, now() + interval '30 days')
  on conflict (identity_hash) do update
    set decision = excluded.decision,
        cooldown_until = excluded.cooldown_until;

  update public.koma_id_verifications
     set ai_status = p_decision,
         reviewed_at = now(),
         storage_expires_at = now() + interval '30 days' - interval '6 hours'
   where id = p_verification_id;

  update public.student_profiles
     set id_verification_status = p_decision
   where user_id = v_target_uid;

  return jsonb_build_object('ok', true, 'decision', p_decision, 'retention_days', 30);
end;
$$;

drop function if exists public.admin_finalize_koma_id_v10(uuid, text);
create or replace function public.admin_finalize_koma_id_v10(
  p_verification_id uuid,
  p_decision text
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select public.admin_finalize_koma_id_v10(p_verification_id, p_decision, null::text);
$$;

revoke all on function public.admin_finalize_koma_id_v10(uuid, text, text) from public, anon;
revoke all on function public.admin_finalize_koma_id_v10(uuid, text) from public, anon;
grant execute on function public.admin_finalize_koma_id_v10(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_finalize_koma_id_v10(uuid, text) to authenticated, service_role;

-- Preserve paths in the durable media queue before clearing expired verification rows.
alter table public.media_purge_queue add column if not exists storage_bucket text;

drop function if exists public.purge_expired_koma_id_docs_v10();
create or replace function public.purge_expired_koma_id_docs_v10()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
begin
  if current_setting('role', true) <> 'service_role' then
    raise exception 'SERVICE_ROLE_REQUIRED';
  end if;

  with expired as materialized (
    select id, user_id, storage_path
      from public.koma_id_verifications
     where storage_path is not null
       and storage_expires_at <= now()
     for update skip locked
  ), queued as (
    insert into public.media_purge_queue (owner_id, object_key, bucket_type, storage_bucket)
    select user_id, storage_path, 'public', 'koma-id-verify'
      from expired
    returning id
  ), cleared as (
    update public.koma_id_verifications v
       set storage_path = null
      from expired e
     where v.id = e.id
    returning v.id
  )
  select count(*)::integer into v_count from cleared;

  return v_count;
end;
$$;

revoke all on function public.purge_expired_koma_id_docs_v10() from public, anon, authenticated;
grant execute on function public.purge_expired_koma_id_docs_v10() to service_role;

commit;
