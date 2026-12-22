-- =============================================================================
-- KomaNavi 2026-12-22: Privacy Policy Alignment — Media Purge Triggers & Log TTL
--   1. Automatically enqueue deleted/replaced user-uploaded photos & audio from
--      posts, campus_feed_posts, campus_groups, users, komatomo_profiles, and
--      student_profiles into public.media_purge_queue so DB deletions reliably
--      purge linked R2 / Supabase Storage objects.
--   2. Add service_role-only public.purge_expired_security_and_abuse_logs()
--      so separated security/fault logs and expired cooldown/OTP/location rows
--      automatically expire without retaining PII or indefinite trails.
-- =============================================================================

begin;

create or replace function public.enqueue_media_ref_for_purge(
  p_owner_id uuid,
  p_ref text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_raw text := btrim(coalesce(p_ref, ''));
  v_clean text;
  v_bucket_type text := 'public';
  v_storage_bucket text := null;
  v_object_key text := null;
  v_match text[];
begin
  if v_raw = '' or to_regclass('public.media_purge_queue') is null then
    return;
  end if;

  -- Strip query string / fragment
  v_clean := split_part(split_part(v_raw, '#', 1), '?', 1);

  -- 1. Private R2 chat prefix (`r2chat:<object_key>`)
  if v_clean like 'r2chat:%' then
    v_bucket_type := 'chat_private';
    v_object_key := ltrim(substring(v_clean from 8), '/');

  -- 2. Supabase Storage URL (`/storage/v1/object/(public|sign|authenticated)/<bucket>/<path>`)
  elsif v_clean ~ '/storage/v1/object/(public|sign|authenticated)/[^/]+/.+' then
    v_match := regexp_match(v_clean, '/storage/v1/object/(?:public|sign|authenticated)/([^/]+)/(.+)$');
    if v_match is not null then
      v_storage_bucket := v_match[1];
      v_object_key := ltrim(v_match[2], '/');
      v_bucket_type := 'public';
    end if;

  -- 3. Known R2 key prefixes (full HTTPS URL or raw object key)
  elsif v_clean ~ '(^|/)(avatar|board|chat|course_note|freshman)/.+' then
    v_match := regexp_match(v_clean, '(?:^|/)((?:avatar|board|chat|course_note|freshman)/.+)$');
    if v_match is not null then
      v_object_key := ltrim(v_match[1], '/');
      v_bucket_type := case
        when v_object_key like 'chat/%' or v_object_key like 'freshman/%' then 'chat_private'
        else 'public'
      end;
    end if;
  end if;

  if v_object_key is null or v_object_key = '' then
    return;
  end if;

  -- Mark matching media_assets row deleted (if tracked)
  if to_regclass('public.media_assets') is not null then
    update public.media_assets
    set status = 'deleted'
    where (object_key = v_object_key or thumb_key = v_object_key)
      and status in ('pending', 'attached');
  end if;

  -- Avoid duplicate pending purge entries for the same object_key
  if not exists (
    select 1
    from public.media_purge_queue q
    where q.object_key = v_object_key
      and q.bucket_type = v_bucket_type
      and coalesce(q.storage_bucket, '') = coalesce(v_storage_bucket, '')
  ) then
    insert into public.media_purge_queue (
      owner_id,
      object_key,
      thumb_key,
      bucket_type,
      storage_bucket
    ) values (
      p_owner_id,
      v_object_key,
      null,
      v_bucket_type,
      v_storage_bucket
    );
  end if;
end;
$$;

revoke all on function public.enqueue_media_ref_for_purge(uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_media_ref_for_purge(uuid, text) to service_role;

create or replace function public.enqueue_media_jsonb_for_purge(
  p_owner_id uuid,
  p_items jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_elem jsonb;
  v_field text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return;
  end if;

  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_elem) = 'string' then
      perform public.enqueue_media_ref_for_purge(p_owner_id, trim(both '"' from v_elem::text));
    elsif jsonb_typeof(v_elem) = 'object' then
      foreach v_field in array array['key', 'objectKey', 'object_key', 'r2_key', 'url', 'thumbUrl', 'thumb_key', 'storage_path']
      loop
        if nullif(trim(coalesce(v_elem->>v_field, '')), '') is not null then
          perform public.enqueue_media_ref_for_purge(p_owner_id, v_elem->>v_field);
        end if;
      end loop;
    end if;
  end loop;
end;
$$;

revoke all on function public.enqueue_media_jsonb_for_purge(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_media_jsonb_for_purge(uuid, jsonb) to service_role;

-- 1) Board posts DELETE -> enqueue attached R2/Storage images
create or replace function public.trg_enqueue_post_media_purge()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_owner uuid;
begin
  v_owner := nullif(v_old->>'author_id', '')::uuid;
  perform public.enqueue_media_jsonb_for_purge(v_owner, v_old->'images');
  return old;
end;
$$;

-- 2) Campus feed posts DELETE -> enqueue photo_url & photo_urls
create or replace function public.trg_enqueue_campus_feed_media_purge()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_owner uuid;
begin
  v_owner := nullif(v_old->>'author_id', '')::uuid;
  perform public.enqueue_media_ref_for_purge(v_owner, v_old->>'photo_url');
  perform public.enqueue_media_jsonb_for_purge(v_owner, v_old->'photo_urls');
  return old;
end;
$$;

-- 3) Campus groups DELETE -> enqueue cover_image_url
create or replace function public.trg_enqueue_campus_group_media_purge()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_owner uuid;
begin
  v_owner := nullif(v_old->>'host_user_id', '')::uuid;
  perform public.enqueue_media_ref_for_purge(v_owner, v_old->>'cover_image_url');
  return old;
end;
$$;

-- 4) Users avatar UPDATE / DELETE -> enqueue replaced or removed custom_photo_key
create or replace function public.trg_enqueue_user_avatar_purge()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else '{}'::jsonb end;
  v_old_key text := nullif(trim(coalesce(v_old->>'custom_photo_key', '')), '');
  v_new_key text := nullif(trim(coalesce(v_new->>'custom_photo_key', '')), '');
  v_owner uuid;
begin
  if v_old_key is not null and (tg_op = 'DELETE' or v_old_key is distinct from v_new_key) then
    v_owner := nullif(v_old->>'id', '')::uuid;
    perform public.enqueue_media_ref_for_purge(v_owner, v_old_key);
  end if;
  return coalesce(new, old);
end;
$$;

-- 5) KomaTomo profiles UPDATE / DELETE -> enqueue removed lifestyle photos
create or replace function public.trg_enqueue_komatomo_media_purge()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else '{}'::jsonb end;
  v_owner uuid;
  v_old_photos jsonb := coalesce(v_old->'photos', '[]'::jsonb);
  v_new_photos_text text := coalesce((v_new->'photos')::text, '[]');
  v_elem jsonb;
  v_field text;
  v_val text;
begin
  v_owner := nullif(v_old->>'user_id', '')::uuid;
  if tg_op = 'DELETE' then
    perform public.enqueue_media_jsonb_for_purge(v_owner, v_old_photos);
  elsif jsonb_typeof(v_old_photos) = 'array' then
    for v_elem in select * from jsonb_array_elements(v_old_photos)
    loop
      if jsonb_typeof(v_elem) = 'string' then
        v_val := trim(both '"' from v_elem::text);
        if v_val <> '' and position(v_val in v_new_photos_text) = 0 then
          perform public.enqueue_media_ref_for_purge(v_owner, v_val);
        end if;
      elsif jsonb_typeof(v_elem) = 'object' then
        foreach v_field in array array['r2_key', 'key', 'objectKey', 'object_key', 'url', 'thumbUrl']
        loop
          v_val := nullif(trim(coalesce(v_elem->>v_field, '')), '');
          if v_val is not null and position(v_val in v_new_photos_text) = 0 then
            perform public.enqueue_media_ref_for_purge(v_owner, v_val);
          end if;
        end loop;
      end if;
    end loop;
  end if;
  return coalesce(new, old);
end;
$$;

-- 6) Student profiles voice intro UPDATE / DELETE -> enqueue replaced/removed voice intro
create or replace function public.trg_enqueue_student_voice_purge()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else '{}'::jsonb end;
  v_old_voice text := nullif(trim(coalesce(v_old->>'koma_voice_intro_url', '')), '');
  v_new_voice text := nullif(trim(coalesce(v_new->>'koma_voice_intro_url', '')), '');
  v_owner uuid;
begin
  if v_old_voice is not null and (tg_op = 'DELETE' or v_old_voice is distinct from v_new_voice) then
    v_owner := nullif(v_old->>'user_id', '')::uuid;
    perform public.enqueue_media_ref_for_purge(v_owner, v_old_voice);
  end if;
  return coalesce(new, old);
end;
$$;

-- Attach triggers conditionally (safe across staging/prod schemas)
do $$
begin
  if to_regclass('public.posts') is not null then
    drop trigger if exists trg_posts_enqueue_media_purge on public.posts;
    create trigger trg_posts_enqueue_media_purge
      before delete on public.posts
      for each row execute function public.trg_enqueue_post_media_purge();
  end if;

  if to_regclass('public.campus_feed_posts') is not null then
    drop trigger if exists trg_campus_feed_posts_enqueue_media_purge on public.campus_feed_posts;
    create trigger trg_campus_feed_posts_enqueue_media_purge
      before delete on public.campus_feed_posts
      for each row execute function public.trg_enqueue_campus_feed_media_purge();
  end if;

  if to_regclass('public.campus_groups') is not null then
    drop trigger if exists trg_campus_groups_enqueue_media_purge on public.campus_groups;
    create trigger trg_campus_groups_enqueue_media_purge
      before delete on public.campus_groups
      for each row execute function public.trg_enqueue_campus_group_media_purge();
  end if;

  if to_regclass('public.users') is not null then
    drop trigger if exists trg_users_enqueue_avatar_purge on public.users;
    create trigger trg_users_enqueue_avatar_purge
      after update or delete on public.users
      for each row execute function public.trg_enqueue_user_avatar_purge();
  end if;

  if to_regclass('public.komatomo_profiles') is not null then
    drop trigger if exists trg_komatomo_profiles_enqueue_media_purge on public.komatomo_profiles;
    create trigger trg_komatomo_profiles_enqueue_media_purge
      after update or delete on public.komatomo_profiles
      for each row execute function public.trg_enqueue_komatomo_media_purge();
  end if;

  if to_regclass('public.student_profiles') is not null then
    drop trigger if exists trg_student_profiles_enqueue_voice_purge on public.student_profiles;
    create trigger trg_student_profiles_enqueue_voice_purge
      after update or delete on public.student_profiles
      for each row execute function public.trg_enqueue_student_voice_purge();
  end if;
end $$;

-- =============================================================================
-- 7) Automatic Expiration for Separated Minimal Security / Abuse Logs
-- =============================================================================
create or replace function public.purge_expired_security_and_abuse_logs(
  p_audit_retention_days integer default 90
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer := greatest(30, least(365, coalesce(p_audit_retention_days, 90)));
  v_cutoff timestamptz := now() - make_interval(days => v_days);
  v_audit_deleted bigint := 0;
  v_cooldowns_deleted bigint := 0;
  v_otp_deleted bigint := 0;
  v_pings_deleted bigint := 0;
begin
  -- 1. Expire separated security audit logs beyond retention window
  if to_regclass('public.security_audit_logs') is not null then
    delete from public.security_audit_logs
    where created_at < v_cutoff;
    get diagnostics v_audit_deleted = row_count;
  end if;

  -- 2. Expire 30-day account deletion cooldown hashes once window elapsed
  if to_regclass('public.deleted_account_cooldowns') is not null then
    delete from public.deleted_account_cooldowns
    where recoverable_until <= now();
    get diagnostics v_cooldowns_deleted = row_count;
  end if;

  -- 3. Expire stale OTP verification codes (older than 24h past expiry)
  if to_regclass('public.email_verification_codes') is not null then
    delete from public.email_verification_codes
    where expires_at < now() - interval '1 day';
    get diagnostics v_otp_deleted = row_count;
  end if;

  -- 4. Expire stale location pings
  if to_regclass('public.location_pings') is not null then
    delete from public.location_pings
    where expires_at < now() or updated_at < now() - interval '24 hours';
    get diagnostics v_pings_deleted = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'retention_days', v_days,
    'security_audit_logs_deleted', v_audit_deleted,
    'cooldowns_deleted', v_cooldowns_deleted,
    'otp_codes_deleted', v_otp_deleted,
    'location_pings_deleted', v_pings_deleted
  );
end;
$$;

revoke all on function public.purge_expired_security_and_abuse_logs(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_security_and_abuse_logs(integer) to service_role;

-- Schedule daily automatic security/abuse log expiry when pg_cron is enabled
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'komanavi-purge-expired-security-logs',
      '30 3 * * *',
      'select public.purge_expired_security_and_abuse_logs(90)'
    );
  end if;
end $$;

commit;
