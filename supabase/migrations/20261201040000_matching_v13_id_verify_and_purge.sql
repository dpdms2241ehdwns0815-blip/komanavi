-- =============================================================================
-- KomaNavi v13.0 — Daily Free Iine 10 Restoration, Real Footprints (Asiato),
--                   Q&A 5 Sync, AI+Admin ID Verification, Immediate Account Purge
-- =============================================================================

-- 1. Extend student_profiles with stealth_asiato & ensure v12 columns exist
alter table if exists public.student_profiles
  add column if not exists koma_qa jsonb not null default '[]'::jsonb,
  add column if not exists id_verification_status text not null default 'unsubmitted',
  add column if not exists koma_card_overlay_style jsonb,
  add column if not exists stealth_asiato boolean not null default false;

-- 2. Restore Daily Free Iine limit to 10/day (JST midnight reset) & fix user_id key
create or replace function public.consume_iine_v10(
  p_target_user_id text,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_cost integer := case when coalesce(trim(p_message), '') <> '' then 3 else 1 end;
  v_free_used integer;
  v_free_date date;
  v_paid integer;
  v_free_left integer;
  v_use_free integer;
  v_use_paid integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  select daily_free_iine_used, daily_free_iine_date, paid_iine_stock
    into v_free_used, v_free_date, v_paid
    from public.student_profiles
   where user_id = v_uid
     for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  if v_free_date is distinct from v_today then
    v_free_used := 0;
    v_free_date := v_today;
  end if;

  v_free_left := greatest(0, 10 - coalesce(v_free_used, 0));
  v_paid := greatest(0, coalesce(v_paid, 0));

  if v_free_left + v_paid < v_cost then
    update public.student_profiles
       set daily_free_iine_used = v_free_used,
           daily_free_iine_date = v_free_date
     where user_id = v_uid;
    return jsonb_build_object(
      'ok', false,
      'need_pack', true,
      'daily_free_iine_used', v_free_used,
      'paid_iine_stock', v_paid
    );
  end if;

  v_use_free := least(v_free_left, v_cost);
  v_use_paid := v_cost - v_use_free;
  v_free_used := v_free_used + v_use_free;
  v_paid := v_paid - v_use_paid;

  update public.student_profiles
     set daily_free_iine_used = v_free_used,
         daily_free_iine_date = v_free_date,
         paid_iine_stock = v_paid
   where user_id = v_uid;

  if v_use_paid > 0 then
    insert into public.iine_ticket_ledger (user_id, delta, reason)
    values (
      v_uid,
      -v_use_paid,
      case when v_cost = 3 then 'super_iine:' || coalesce(p_target_user_id, '') else 'iine:' || coalesce(p_target_user_id, '') end
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'daily_free_iine_used', v_free_used,
    'paid_iine_stock', v_paid
  );
end;
$$;

grant execute on function public.consume_iine_v10(text, text) to authenticated;

-- 3. Real-time KomaTomo Footprints (Asiato) table & RPC
create table if not exists public.koma_footprints (
  id uuid primary key default gen_random_uuid(),
  viewer_user_id uuid not null,
  target_user_id text not null,
  viewed_at timestamptz not null default now(),
  unique (viewer_user_id, target_user_id)
);

create index if not exists idx_koma_footprints_target_viewed
  on public.koma_footprints (target_user_id, viewed_at desc);

alter table public.koma_footprints enable row level security;

drop policy if exists "Users read received or own footprints" on public.koma_footprints;
create policy "Users read received or own footprints"
  on public.koma_footprints
  for select
  to authenticated
  using (auth.uid() = viewer_user_id or auth.uid()::text = target_user_id);

create or replace function public.record_koma_footprint_v10(p_target_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_stealth boolean := false;
begin
  if v_uid is null or coalesce(trim(p_target_user_id), '') = '' then
    return jsonb_build_object('ok', false, 'skipped', true);
  end if;
  if p_target_user_id = v_uid::text then
    return jsonb_build_object('ok', true, 'skipped', true);
  end if;

  select coalesce(stealth_asiato, false)
    into v_stealth
    from public.student_profiles
   where user_id = v_uid;

  if v_stealth then
    return jsonb_build_object('ok', true, 'stealth', true);
  end if;

  insert into public.koma_footprints (viewer_user_id, target_user_id, viewed_at)
  values (v_uid, p_target_user_id, now())
  on conflict (viewer_user_id, target_user_id)
  do update set viewed_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.record_koma_footprint_v10(text) to authenticated;

-- 4. Save Q&A (5 items) & stealth asiato flag
create or replace function public.save_koma_profile_extras_v10(
  p_qa jsonb,
  p_stealth_asiato boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  update public.student_profiles
     set koma_qa = coalesce(p_qa, '[]'::jsonb),
         stealth_asiato = coalesce(p_stealth_asiato, false)
   where user_id = v_uid;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.save_koma_profile_extras_v10(jsonb, boolean) to authenticated;

-- 5. Private ID Verification Storage Bucket & Moderation Queue Table
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('koma-id-verify', 'koma-id-verify', false, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Users upload own koma ID verify image" on storage.objects;
create policy "Users upload own koma ID verify image"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'koma-id-verify'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Master admin reads and deletes koma ID verify images" on storage.objects;
create policy "Master admin reads and deletes koma ID verify images"
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'koma-id-verify'
    and lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch'
  );

create table if not exists public.koma_id_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  university_name text,
  storage_path text,
  declared_birth_date date,
  ai_status text not null default 'manual_review'
    check (ai_status in ('ai_passed', 'manual_review', 'rejected', 'verified')),
  ai_reason text,
  detected_university text,
  age_verified boolean not null default false,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists idx_koma_id_verifications_status_created
  on public.koma_id_verifications (ai_status, created_at desc);

alter table public.koma_id_verifications enable row level security;

drop policy if exists "Users read own id verifications" on public.koma_id_verifications;
create policy "Users read own id verifications"
  on public.koma_id_verifications
  for select
  to authenticated
  using (
    auth.uid() = user_id
    or lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch'
  );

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

  update public.koma_id_verifications
     set ai_status = p_decision,
         reviewed_at = now(),
         storage_path = null
   where id = p_verification_id;

  update public.student_profiles
     set id_verification_status = p_decision
   where user_id = v_target_uid;

  return jsonb_build_object(
    'ok', true,
    'decision', p_decision,
    'storage_path', v_storage_path
  );
end;
$$;

grant execute on function public.admin_finalize_koma_id_v10(uuid, text) to authenticated;

-- 6. Immediate Account Purge + 30-Day Irreversible SHA-256 Email Cooldown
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

  if v_email <> '' then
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

  return jsonb_build_object('ok', true, 'purged', true, 'cooldown_days', 30);
end;
$$;

grant execute on function public.delete_my_account_immediately_v10(text) to authenticated;

-- 7. Complete RLS coverage & schema role grants (preserving v11 service_role-only locks)
alter table if exists public.campus_facilities enable row level security;
drop policy if exists "campus_facilities_read_all" on public.campus_facilities;
create policy "campus_facilities_read_all" on public.campus_facilities for select using (true);

alter table if exists public.course_edges enable row level security;
drop policy if exists "course_edges_read_all" on public.course_edges;
create policy "course_edges_read_all" on public.course_edges for select using (true);

alter table if exists public.course_enrollment_stats enable row level security;
drop policy if exists "course_enrollment_stats_read_all" on public.course_enrollment_stats;
create policy "course_enrollment_stats_read_all" on public.course_enrollment_stats for select using (true);

alter table if exists public.professor_aliases enable row level security;
drop policy if exists "professor_aliases_read_all" on public.professor_aliases;
create policy "professor_aliases_read_all" on public.professor_aliases for select using (true);

alter table if exists public.professors enable row level security;
drop policy if exists "professors_read_all" on public.professors;
create policy "professors_read_all" on public.professors for select using (true);

alter table if exists public.professor_style_votes enable row level security;
drop policy if exists "prof_style_votes_read_all" on public.professor_style_votes;
create policy "prof_style_votes_read_all" on public.professor_style_votes for select using (true);
drop policy if exists "prof_style_votes_self_write" on public.professor_style_votes;
create policy "prof_style_votes_self_write" on public.professor_style_votes
  for all to authenticated using (voter_user_id = auth.uid()) with check (voter_user_id = auth.uid());

alter table if exists public.location_pings enable row level security;
drop policy if exists "location_pings_auth_read" on public.location_pings;
create policy "location_pings_auth_read" on public.location_pings
  for select to authenticated using (is_sharing = true or user_id = auth.uid()::text);
drop policy if exists "location_pings_self_write" on public.location_pings;
create policy "location_pings_self_write" on public.location_pings
  for all to authenticated using (user_id = auth.uid()::text) with check (user_id = auth.uid()::text);

alter table if exists public.push_tokens enable row level security;
drop policy if exists "push_tokens_self" on public.push_tokens;
create policy "push_tokens_self" on public.push_tokens
  for all to authenticated using (user_id = auth.uid()::text) with check (user_id = auth.uid()::text);

alter table if exists public.iap_receipts enable row level security;
drop policy if exists "iap_receipts_self_read" on public.iap_receipts;
create policy "iap_receipts_self_read" on public.iap_receipts
  for select to authenticated using (user_id = auth.uid()::text);

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant all privileges on all routines in schema public to service_role;

grant select on table
  public.universities,
  public.faculties,
  public.campuses,
  public.professors,
  public.professor_aliases,
  public.courses,
  public.course_ai_tips,
  public.course_edges,
  public.course_enrollment_stats,
  public.campus_facilities,
  public.user_reviews,
  public.professor_style_votes,
  public.public_konomi_cards,
  public.university_cancel_notices
  to anon, authenticated;

grant select, insert, update, delete on table
  public.users,
  public.student_profiles,
  public.boards,
  public.board_favorites,
  public.posts,
  public.post_likes,
  public.post_comments,
  public.post_reports,
  public.timetable_plans,
  public.timetable_items,
  public.university_official_accounts,
  public.content_takedown_reports,
  public.university_update_requests,
  public.user_graduation_targets,
  public.course_reviews,
  public.course_ai_insights,
  public.university_notices,
  public.friendships,
  public.chat_rooms,
  public.chat_members,
  public.messages,
  public.status_notes,
  public.status_note_reads,
  public.komatomo_profiles,
  public.komatomo_likes,
  public.komatomo_footprints,
  public.komatomo_ephemeral_photos,
  public.komatomo_threads,
  public.komatomo_messages,
  public.user_blocks,
  public.user_rank_stats,
  public.location_pings,
  public.push_tokens,
  public.iap_receipts,
  public.iine_ticket_ledger,
  public.koma_footprints,
  public.koma_id_verifications,
  public.professor_style_votes
  to authenticated;

grant select, insert on table public.user_reviews to authenticated;
grant insert on table public.university_update_requests to anon, authenticated;

