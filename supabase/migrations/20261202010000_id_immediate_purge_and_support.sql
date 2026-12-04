-- =============================================================================
-- KomaNavi v15.0 — Immediate ID Original Purge + SHA-256 30d Cooldown Hashes,
--                   Support Tickets, In-App Notifications & Strike Sanctions
-- =============================================================================

-- 1. One-way SHA-256 identity cooldown hashes (30 days; raw ID images deleted immediately)
create table if not exists public.koma_id_cooldown_hashes (
  id uuid primary key default gen_random_uuid(),
  identity_hash text not null unique,
  university_id text,
  decision text not null check (decision in ('verified', 'rejected')),
  cooldown_until timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now()
);

alter table public.koma_id_cooldown_hashes enable row level security;

drop policy if exists "Master or owner read cooldown hashes" on public.koma_id_cooldown_hashes;
create policy "Master or owner read cooldown hashes"
  on public.koma_id_cooldown_hashes
  for select
  to authenticated
  using (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch');

-- 2. Immediate original image purge when admin approves or rejects + hash cooldown log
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
  v_email text := lower(coalesce(auth.jwt()->>'email', ''));
  v_target_uid uuid;
  v_storage_path text;
  v_uni_name text;
  v_birth text;
  v_fallback_hash text;
begin
  if current_setting('role', true) <> 'service_role' and v_email <> 'wootama0@protonmail.ch' then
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
      digest(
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

grant execute on function public.admin_finalize_koma_id_v10(uuid, text, text) to authenticated;

-- 3. User Support Tickets & Bug Reports
create table if not exists public.user_support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  university_id text,
  email text,
  category text not null default 'bug',
  subject text not null,
  detail text not null,
  app_version text default 'web-mvp',
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_support_tickets enable row level security;

drop policy if exists "Users insert own support tickets" on public.user_support_tickets;
create policy "Users insert own support tickets"
  on public.user_support_tickets
  for insert
  to authenticated
  with check (auth.uid() = user_id or user_id is null);

drop policy if exists "Users read own or master reads all tickets" on public.user_support_tickets;
create policy "Users read own or master reads all tickets"
  on public.user_support_tickets
  for select
  to authenticated
  using (
    auth.uid() = user_id
    or lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch'
  );

drop policy if exists "Master updates support tickets" on public.user_support_tickets;
create policy "Master updates support tickets"
  on public.user_support_tickets
  for update
  to authenticated
  using (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch')
  with check (lower(coalesce(auth.jwt()->>'email', '')) = 'wootama0@protonmail.ch');

-- 4. In-App Notification Center table
create table if not exists public.in_app_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'system',
  title text not null,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.in_app_notifications enable row level security;

drop policy if exists "Users read and update own notifications" on public.in_app_notifications;
create policy "Users read and update own notifications"
  on public.in_app_notifications
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Strike Sanctions & 3-Report Auto-Blind
alter table if exists public.student_profiles
  add column if not exists strike_count integer not null default 0,
  add column if not exists posting_restricted_until timestamptz,
  add column if not exists account_role_mode text not null default 'student';

create or replace function public.report_board_post_with_strike_v10(
  p_post_id uuid,
  p_reporter_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reports integer := 0;
  v_blinded boolean := false;
  v_author_id uuid;
  v_strikes integer := 0;
begin
  insert into public.post_reports (post_id, reporter_id)
  values (p_post_id, p_reporter_id)
  on conflict do nothing;

  select count(*)::integer into v_reports
    from public.post_reports
   where post_id = p_post_id;

  v_blinded := v_reports >= 3;

  update public.board_posts
     set report_count = v_reports,
         is_blinded = (is_blinded or v_blinded)
   where id = p_post_id
   returning author_id into v_author_id;

  if v_blinded and v_author_id is not null then
    update public.student_profiles
       set strike_count = coalesce(strike_count, 0) + 1,
           posting_restricted_until = case
             when coalesce(strike_count, 0) + 1 >= 3 then now() + interval '7 days'
             else posting_restricted_until
           end
     where user_id = v_author_id
     returning strike_count into v_strikes;
  end if;

  return jsonb_build_object(
    'ok', true,
    'report_count', v_reports,
    'is_blinded', v_blinded,
    'author_strikes', v_strikes
  );
end;
$$;

grant execute on function public.report_board_post_with_strike_v10(uuid, uuid) to authenticated;
