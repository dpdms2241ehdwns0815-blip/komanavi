-- =============================================================================
-- KomaNavi v14.0 — 30-Day ID Verification Retention, Master Purge Exemption,
--                   & KomaTomo 5 New Matching Features Schema
-- =============================================================================

-- 1. Retain ID verification documents for 30 days (not deleted immediately)
alter table if exists public.koma_id_verifications
  add column if not exists storage_expires_at timestamptz not null default (now() + interval '30 days');

create or replace function public.admin_finalize_koma_id_v10(
  p_verification_id uuid,
  p_decision text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_target_uid uuid;
  v_storage_path text;
begin
  if current_setting('role', true) <> 'service_role' and v_email <> 'wootama0@protonmail.ch' then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if p_decision not in ('verified', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'invalid_decision');
  end if;

  select user_id, storage_path
    into v_target_uid, v_storage_path
    from public.koma_id_verifications
   where id = p_verification_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- Keep storage_path for 30 days from review completion for dispute/audit compliance
  update public.koma_id_verifications
     set ai_status = p_decision,
         reviewed_at = now(),
         storage_expires_at = now() + interval '30 days'
   where id = p_verification_id;

  update public.student_profiles
     set id_verification_status = p_decision
   where user_id = v_target_uid;

  return jsonb_build_object(
    'ok', true,
    'decision', p_decision,
    'retention_days', 30
  );
end;
$$;

grant execute on function public.admin_finalize_koma_id_v10(uuid, text) to authenticated;

-- Scheduled/cleanup RPC for ID records past 30-day retention window
create or replace function public.purge_expired_koma_id_docs_v10()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cnt integer := 0;
begin
  update public.koma_id_verifications
     set storage_path = null
   where storage_path is not null
     and storage_expires_at <= now();
  get diagnostics v_cnt = row_count;
  return v_cnt;
end;
$$;

revoke all on function public.purge_expired_koma_id_docs_v10() from public, anon, authenticated;
grant execute on function public.purge_expired_koma_id_docs_v10() to service_role;

-- 2. Account Immediate Purge: skip 30-day cooldown block for master maintenance email wootama0@protonmail.ch
create or replace function public.delete_my_account_immediately_v10(
  p_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(nullif(auth.jwt()->>'email', ''), p_email, '')));
  v_hash text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  if v_email <> '' and v_email <> 'wootama0@protonmail.ch' then
    v_hash := encode(digest(v_email, 'sha256'), 'hex');
    insert into public.deleted_account_cooldowns (email_hash, deleted_at, recoverable_until, recovered_at)
    values (v_hash, now(), now() + interval '30 days', null)
    on conflict (email_hash) do update
      set deleted_at = now(),
          recoverable_until = now() + interval '30 days',
          recovered_at = null;
  end if;

  delete from public.koma_id_verifications where user_id = v_uid;
  delete from public.koma_footprints where viewer_user_id = v_uid or target_user_id = v_uid::text;

  if to_regclass('public.location_pings') is not null then
    delete from public.location_pings where user_id = v_uid::text;
  end if;
  if to_regclass('public.push_tokens') is not null then
    delete from public.push_tokens where user_id = v_uid::text;
  end if;
  if to_regclass('public.iap_receipts') is not null then
    delete from public.iap_receipts where user_id = v_uid::text;
  end if;
  if to_regclass('public.user_blocks') is not null then
    delete from public.user_blocks where blocker_id = v_uid or blocked_id = v_uid;
  end if;
  if to_regclass('public.status_note_reads') is not null then
    delete from public.status_note_reads where reader_id = v_uid;
  end if;
  if to_regclass('public.status_notes') is not null then
    delete from public.status_notes where user_id = v_uid;
  end if;
  if to_regclass('public.user_rank_stats') is not null then
    delete from public.user_rank_stats where user_id = v_uid;
  end if;
  if to_regclass('public.professor_style_votes') is not null then
    delete from public.professor_style_votes where voter_user_id = v_uid;
  end if;
  if to_regclass('public.board_favorites') is not null then
    delete from public.board_favorites where user_id = v_uid;
  end if;
  if to_regclass('public.komatomo_profiles') is not null then
    delete from public.komatomo_profiles where user_id = v_uid;
  end if;
  delete from public.student_profiles where user_id = v_uid;
  if to_regclass('public.users') is not null then
    delete from public.users where id = v_uid;
  end if;

  delete from auth.users where id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'purged', true,
    'cooldown_days', case when v_email = 'wootama0@protonmail.ch' then 0 else 30 end
  );
end;
$$;

grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

-- 3. Support 5 New Matching App Features (2h Campus Spot Status, Voice Intro, Study Filter, Icebreaker Poll, Meetup Spots)
alter table if exists public.student_profiles
  add column if not exists koma_now_spot text,
  add column if not exists koma_now_expires_at timestamptz,
  add column if not exists koma_voice_intro_url text,
  add column if not exists koma_icebreaker_answer text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('koma-voice-intros', 'koma-voice-intros', false, 2097152, array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'])
on conflict (id) do nothing;

drop policy if exists "Users manage own koma voice intro" on storage.objects;
create policy "Users manage own koma voice intro"
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'koma-voice-intros'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or auth.role() = 'authenticated'
    )
  )
  with check (
    bucket_id = 'koma-voice-intros'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create or replace function public.set_koma_now_status_v10(
  p_spot text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_exp timestamptz := case when coalesce(trim(p_spot), '') <> '' then now() + interval '2 hours' else null end;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  update public.student_profiles
     set koma_now_spot = nullif(trim(p_spot), ''),
         koma_now_expires_at = v_exp
   where user_id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'spot', nullif(trim(p_spot), ''),
    'expires_at', v_exp
  );
end;
$$;

grant execute on function public.set_koma_now_status_v10(text) to authenticated;
