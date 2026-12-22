-- =============================================================================
-- KomaNavi 2026-12-22: Full In-App Permission Unlock for Privileged Accounts
--   Unlocks full student/recruitment/community/feed/board/review/flea permissions
--   (identified strictly via irreversible SHA-256 email digests — zero plaintext
--   personal emails in policies/functions):
--     - Master admin hash (29f47bb9...)
--     - Reviewer / store QA hashes (ff7c9456..., 51b9eec5...)
--   Covers:
--     1. `deletion_cooldown_exemptions` (non-.ac.jp OTP signup + no 30d cooldown)
--     2. Verified-student status backfill + auto-verify trigger on `public.users`
--     3. `is_privileged_member_account()` & `is_privileged_member_user_id(uuid)`
--     4. `is_user_write_allowed` & `is_verified_student_user`
--     5. `get_university_komatomo_unlock_status` (bypasses 50-user KomaTomo gate)
--     6. Campus Groups (`list_campus_groups`, `mutate_campus_group`, RLS, manager guard)
--     7. Campus Feed (`list_campus_feed_posts`, `create_campus_feed_post`,
--        `add_campus_feed_comment`, `add_campus_feed_comment_v2`,
--        `toggle_campus_feed_like`, `toggle_campus_feed_bookmark`,
--        `update_campus_feed_post`, `delete_campus_feed_post`,
--        `report_campus_feed_post`, `campus_feed_likes` policy)
--     8. Public profiles, board posts/comments, & message reactions policies
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Idempotent prerequisite columns & tables (safe on any DB schema state)
-- -----------------------------------------------------------------------------
alter table public.users
  add column if not exists verification_tier text not null default 'verified_student',
  add column if not exists provisional_status text not null default 'approved',
  add column if not exists ac_jp_upgrade_deadline timestamptz null;

alter table public.campus_groups
  add column if not exists is_persistent boolean not null default false,
  add column if not exists report_count integer not null default 0,
  add column if not exists is_blinded boolean not null default false,
  add column if not exists blinded_at timestamptz null;

alter table public.campus_feed_comments
  add column if not exists parent_comment_id uuid references public.campus_feed_comments(id) on delete cascade,
  add column if not exists reply_to_author_name text;

create table if not exists public.campus_feed_likes (
  post_id uuid not null references public.campus_feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.campus_feed_likes enable row level security;
grant select, insert, delete on public.campus_feed_likes to authenticated, service_role;

create table if not exists public.campus_feed_bookmarks (
  post_id uuid not null references public.campus_feed_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.campus_feed_bookmarks enable row level security;
grant select, insert, delete on public.campus_feed_bookmarks to authenticated, service_role;

alter table public.user_blocks
  add column if not exists blocked_user_id uuid references auth.users(id) on delete cascade;
create unique index if not exists uq_user_blocks_blocker_blocked_user
  on public.user_blocks (blocker_id, blocked_user_id)
  where blocked_user_id is not null;

-- -----------------------------------------------------------------------------
-- 1. Seed SHA-256 cooldown & non-.ac.jp OTP exemptions (idempotent)
-- -----------------------------------------------------------------------------
insert into public.deletion_cooldown_exemptions (email_hash, role_label)
values
  ('29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02', 'admin_master'),
  ('ff7c945603e16dcc29e58d80a5e14083e35a4b9f347b37eb81fd181b20a03847', 'qa_student'),
  ('51b9eec589d581cd3e87cc196a51a7f57f53fa92fddd41048eecc994be8f02fb', 'qa_student')
on conflict (email_hash) do update
  set role_label = excluded.role_label;

delete from public.deleted_account_cooldowns
where email_hash in (
  '29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02',
  'ff7c945603e16dcc29e58d80a5e14083e35a4b9f347b37eb81fd181b20a03847',
  '51b9eec589d581cd3e87cc196a51a7f57f53fa92fddd41048eecc994be8f02fb'
);

-- -----------------------------------------------------------------------------
-- 2. Reusable SHA-256 privileged-member helpers
-- -----------------------------------------------------------------------------
create or replace function public.is_privileged_email_hash(p_email text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select
    nullif(lower(btrim(coalesce(p_email, ''))), '') is not null
    and encode(pg_catalog.sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex') in (
      '29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02',
      'ff7c945603e16dcc29e58d80a5e14083e35a4b9f347b37eb81fd181b20a03847',
      '51b9eec589d581cd3e87cc196a51a7f57f53fa92fddd41048eecc994be8f02fb'
    );
$$;

revoke all on function public.is_privileged_email_hash(text) from public;
grant execute on function public.is_privileged_email_hash(text) to anon, authenticated, service_role;

create or replace function public.is_privileged_member_account()
returns boolean
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select
    coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
    or public.is_privileged_email_hash((select auth.jwt())->>'email');
$$;

revoke all on function public.is_privileged_member_account() from public;
grant execute on function public.is_privileged_member_account() to anon, authenticated, service_role;

create or replace function public.is_privileged_member_user_id(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, extensions, pg_temp
as $$
declare
  v_email text;
  v_role text;
begin
  if p_uid is null then
    return false;
  end if;
  select au.email, coalesce(au.raw_app_meta_data->>'role', '')
    into v_email, v_role
    from auth.users au
   where au.id = p_uid;
  if not found then
    return false;
  end if;
  return v_role = 'admin' or public.is_privileged_email_hash(v_email);
end;
$$;

revoke all on function public.is_privileged_member_user_id(uuid) from public;
grant execute on function public.is_privileged_member_user_id(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Backfill & auto-verify privileged accounts in auth.users / public.users
-- -----------------------------------------------------------------------------
-- Ensure master admin account retains app_metadata.role = 'admin' and confirmed email
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb,
       email_confirmed_at = coalesce(email_confirmed_at, now()),
       banned_until = null
 where encode(pg_catalog.sha256(convert_to(lower(btrim(coalesce(email, ''))), 'UTF8')), 'hex') =
       '29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02';

-- Ensure reviewer accounts have confirmed email and no ban
update auth.users
   set email_confirmed_at = coalesce(email_confirmed_at, now()),
       banned_until = null
 where encode(pg_catalog.sha256(convert_to(lower(btrim(coalesce(email, ''))), 'UTF8')), 'hex') in (
         'ff7c945603e16dcc29e58d80a5e14083e35a4b9f347b37eb81fd181b20a03847',
         '51b9eec589d581cd3e87cc196a51a7f57f53fa92fddd41048eecc994be8f02fb'
       );

-- Promote existing public.users rows for privileged accounts to full verified_student
update public.users u
   set verification_tier = 'verified_student',
       provisional_status = 'approved',
       ac_jp_upgrade_deadline = null,
       updated_at = now()
  from auth.users au
 where au.id = u.id
   and public.is_privileged_email_hash(au.email);

-- Clear any strike/posting restrictions on student_profiles for privileged accounts (only when moderation columns exist)
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'strike_count'
  ) and exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'posting_restricted_until'
  ) then
    execute $sql$
      update public.student_profiles sp
         set strike_count = 0,
             posting_restricted_until = null
        from auth.users au
       where au.id = sp.user_id
         and public.is_privileged_email_hash(au.email)
    $sql$;
  end if;
end $$;

-- Auto-verify privileged accounts on future signup/profile inserts/updates
create or replace function public.trg_auto_verify_privileged_users_fn()
returns trigger
language plpgsql
security definer
set search_path = public, auth, extensions, pg_temp
as $$
begin
  if public.is_privileged_member_user_id(new.id) then
    new.verification_tier := 'verified_student';
    new.provisional_status := 'approved';
    new.ac_jp_upgrade_deadline := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_auto_verify_privileged_users on public.users;
create trigger trg_auto_verify_privileged_users
  before insert or update on public.users
  for each row
  execute function public.trg_auto_verify_privileged_users_fn();

-- -----------------------------------------------------------------------------
-- 4. Update write & verified-student guard helpers
-- -----------------------------------------------------------------------------
create or replace function public.is_user_write_allowed(p_uid uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, extensions, pg_temp
as $$
declare
  v_tier text;
  v_status text;
  v_deadline timestamptz;
begin
  if public.is_privileged_member_account() then
    return true;
  end if;
  if p_uid is null then
    return false;
  end if;
  if public.is_privileged_member_user_id(p_uid) then
    return true;
  end if;

  select verification_tier, provisional_status, ac_jp_upgrade_deadline
    into v_tier, v_status, v_deadline
    from public.users
   where id = p_uid;

  if not found then
    return true;
  end if;

  if v_tier = 'provisional_freshman' then
    if v_status in ('rejected', 'expired') then
      return false;
    end if;
    if v_deadline is not null and now() >= v_deadline then
      return false;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.is_user_write_allowed(uuid) from public;
grant execute on function public.is_user_write_allowed(uuid) to authenticated, service_role;

create or replace function public.is_verified_student_user(p_uid uuid default auth.uid())
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth, extensions, pg_temp
as $$
declare
  v_tier text;
begin
  if public.is_privileged_member_account() then
    return true;
  end if;
  if p_uid is null then
    return false;
  end if;
  if public.is_privileged_member_user_id(p_uid) then
    return true;
  end if;

  select verification_tier
    into v_tier
    from public.users
   where id = p_uid;

  if not found then
    return false;
  end if;

  return coalesce(v_tier, 'verified_student') = 'verified_student';
end;
$$;

revoke all on function public.is_verified_student_user(uuid) from public;
grant execute on function public.is_verified_student_user(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. KomaTomo 50-User Unlock RPC: immediately unlocked for privileged accounts
-- -----------------------------------------------------------------------------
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
set search_path = public, auth, extensions, pg_temp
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
  v_is_privileged boolean := public.is_privileged_member_account();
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

  v_is_unlocked := v_is_privileged or v_force_open or (v_unlocked_at is not null) or (v_verified_count >= v_threshold);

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

-- -----------------------------------------------------------------------------
-- 6. Campus Groups (募集) RPCs & RLS policies for privileged accounts
-- -----------------------------------------------------------------------------
-- Ensure table grants exist for RLS subqueries and message unsend (prevents 42501)
grant select on table public.campus_group_members to authenticated;
grant select, delete on table public.campus_group_messages to authenticated;
grant select, update on table public.campus_groups to authenticated;

drop policy if exists "campus_groups_select_same_uni" on public.campus_groups;
create policy "campus_groups_select_same_uni"
  on public.campus_groups
  for select to authenticated
  using (
    public.is_privileged_member_account()
    or university_id = (select public.current_user_university())
  );

drop policy if exists "campus_group_members_select_own_active" on public.campus_group_members;
create policy "campus_group_members_select_own_active"
  on public.campus_group_members
  for select to authenticated
  using (
    public.is_privileged_member_account()
    or (user_id = (select auth.uid()) and is_active)
  );

drop policy if exists "campus_group_messages_select_member_only" on public.campus_group_messages;
create policy "campus_group_messages_select_member_only"
  on public.campus_group_messages
  for select to authenticated
  using (
    public.is_privileged_member_account()
    or exists (
      select 1
      from public.campus_group_members gm
      where gm.group_id = campus_group_messages.group_id
        and gm.user_id = (select auth.uid())
        and gm.is_active
    )
  );

drop policy if exists "campus_group_messages_delete_own" on public.campus_group_messages;
create policy "campus_group_messages_delete_own"
  on public.campus_group_messages
  for delete to authenticated
  using (
    public.is_privileged_member_account()
    or (
      sender_id = (select auth.uid())
      and exists (
        select 1
        from public.campus_group_members gm
        where gm.group_id = campus_group_messages.group_id
          and gm.user_id = (select auth.uid())
          and gm.is_active
      )
    )
  );

drop policy if exists "campus_group_messages_insert_member_only" on public.campus_group_messages;
create policy "campus_group_messages_insert_member_only"
  on public.campus_group_messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (
      public.is_privileged_member_account()
      or (
        exists (
          select 1
          from public.campus_group_members gm
          where gm.group_id = campus_group_messages.group_id
            and gm.user_id = (select auth.uid())
            and gm.is_active
        )
        and exists (
          select 1
          from public.campus_groups g
          where g.id = campus_group_messages.group_id
            and g.university_id = (select public.current_user_university())
            and not g.is_archived
            and g.auto_archive_at > now()
        )
      )
    )
  );

drop policy if exists "campus_groups_manager_update" on public.campus_groups;
create policy "campus_groups_manager_update"
  on public.campus_groups
  for update to authenticated
  using (
    public.is_privileged_member_account()
    or (
      university_id = (select public.current_user_university())
      and (
        host_user_id = (select auth.uid())
        or (
          exists (
            select 1
            from public.campus_group_members gm
            where gm.group_id = campus_groups.id
              and gm.user_id = (select auth.uid())
              and gm.is_active
          )
          and exists (
            select 1
            from jsonb_array_elements(
              case when jsonb_typeof(campus_groups.extras->'members') = 'array'
                then campus_groups.extras->'members'
                else '[]'::jsonb
              end
            ) as em(entry)
            where em.entry->>'id' = (select auth.uid())::text
              and em.entry->>'role' in ('manager', 'sub_manager')
          )
        )
      )
    )
  );

create or replace function public.guard_campus_group_manager_update()
returns trigger
language plpgsql
set search_path = public, extensions, pg_temp
as $$
begin
  if current_user = 'authenticated'
    and not public.is_privileged_member_account()
    and (new.id, new.university_id, new.host_user_id, new.created_at,
         new.report_count, new.is_blinded, new.blinded_at)
      is distinct from
        (old.id, old.university_id, old.host_user_id, old.created_at,
         old.report_count, old.is_blinded, old.blinded_at)
  then
    raise exception 'Only admins can change campus group identity or moderation fields'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.list_campus_groups(p_group_id uuid default null)
returns setof jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select to_jsonb(g) || jsonb_build_object(
    'host_name', coalesce(nullif(host_user.nickname, ''), host.display_name, 'キャンパスメンバー'),
    'host_doodle_no', coalesce(host_user.doodle_no, 1),
    'host_avatar_url', coalesce(
      nullif(host_user.custom_photo_key, ''),
      case
        when jsonb_typeof(host_kp.photos) = 'array' then nullif(host_kp.photos->0->>'customUrl', '')
        else null
      end
    ),
    'host_score', greatest(1, least(100, 75 + coalesce(feedback.score, 0))),
    'rated_by_me', coalesce(feedback.rated, false),
    'member_names', coalesce(members.names, '[]'::jsonb),
    'member_profiles', coalesce(members.profiles, '[]'::jsonb),
    'joined', coalesce(members.joined, false),
    'checked_in', exists (
      select 1 from public.campus_group_messages m
      where m.group_id = g.id and m.sender_id = (select auth.uid()) and m.is_safety_checkin
    ),
    'last_message', case
      when coalesce(members.joined, false)
        or public.is_privileged_member_account()
      then latest_msg.msg
      else null
    end,
    'extras', coalesce(g.extras, '{}'::jsonb) - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
  )
  from public.campus_groups g
  left join public.campus_group_members host on host.group_id = g.id and host.user_id = g.host_user_id
  left join public.users host_user on host_user.id = g.host_user_id
  left join public.komatomo_profiles host_kp on host_kp.user_id = g.host_user_id
  left join lateral (
    select
      jsonb_agg(
        coalesce(nullif(u.nickname, ''), m.display_name)
        order by (m.user_id = g.host_user_id) desc, coalesce(nullif(u.nickname, ''), m.display_name), m.user_id
      ) as names,
      jsonb_agg(
        jsonb_build_object(
          'id', m.user_id,
          'name', coalesce(nullif(u.nickname, ''), m.display_name, 'メンバー'),
          'faculty', coalesce(nullif(u.faculty, ''), ''),
          'grade', coalesce(nullif(u.grade, ''), ''),
          'doodle_no', coalesce(u.doodle_no, 1),
          'avatar_url', coalesce(
            nullif(u.custom_photo_key, ''),
            case
              when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
              else null
            end
          ),
          'role', case
            when m.user_id = g.host_user_id then 'manager'
            else coalesce(
              (
                select em->>'role'
                from jsonb_array_elements(
                  case when jsonb_typeof(g.extras->'members') = 'array' then g.extras->'members' else '[]'::jsonb end
                ) em
                where (
                  em->>'id' = m.user_id::text
                  or nullif(trim(coalesce(em->>'name', '')), '') = coalesce(nullif(u.nickname, ''), m.display_name)
                )
                  and em->>'role' in ('manager', 'sub_manager', 'member')
                limit 1
              ),
              'member'
            )
          end
        )
        order by (m.user_id = g.host_user_id) desc, coalesce(nullif(u.nickname, ''), m.display_name), m.user_id
      ) as profiles,
      bool_or(m.user_id = (select auth.uid())) as joined
    from public.campus_group_members m
    left join public.users u on u.id = m.user_id
    left join public.komatomo_profiles kp on kp.user_id = m.user_id
    where m.group_id = g.id and m.is_active
  ) members on true
  left join lateral (
    select sum(f.delta_celsius * 10)::int as score,
      bool_or(f.rater_id = (select auth.uid())) as rated
    from public.campus_manner_feedback f where f.group_id = g.id and f.target_user_id = g.host_user_id
  ) feedback on true
  left join lateral (
    select jsonb_build_object(
      'id', m.id,
      'sender_id', m.sender_id,
      'sender_name', coalesce(nullif(su.nickname, ''), m.sender_name, 'メンバー'),
      'sender_doodle_no', coalesce(su.doodle_no, 1),
      'sender_avatar_url', coalesce(
        nullif(su.custom_photo_key, ''),
        case
          when jsonb_typeof(skp.photos) = 'array' then nullif(skp.photos->0->>'customUrl', '')
          else null
        end
      ),
      'body', m.body,
      'is_safety_checkin', m.is_safety_checkin,
      'created_at', m.created_at
    ) as msg
    from public.campus_group_messages m
    left join public.users su on su.id = m.sender_id
    left join public.komatomo_profiles skp on skp.user_id = m.sender_id
    where m.group_id = g.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  where (
    g.university_id = (select public.current_user_university())
    or public.is_privileged_member_account()
  )
    and coalesce((g.extras->>'deletedOverride')::boolean, false) = false
    and (
      not g.is_blinded
      or public.is_privileged_member_account()
    )
    and (p_group_id is null or g.id = p_group_id)
  order by g.created_at desc, g.id desc
  limit 100;
$$;

revoke all on function public.list_campus_groups(uuid) from public, anon;
grant execute on function public.list_campus_groups(uuid) to authenticated, service_role;

create or replace function public.mutate_campus_group(
  p_action text,
  p_group_id uuid,
  p_input jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text;
  v_name text;
  v_faculty text;
  v_grade text;
  v_group public.campus_groups%rowtype;
  v_target uuid;
  v_gender text;
  v_host_gender text;
  v_body text;
  v_cover text;
  v_is_persistent boolean;
  v_is_expired boolean;
  v_is_active_member boolean := false;
  v_is_manager boolean := false;
  v_clean_input jsonb;
  v_req_id text;
  v_target_user_id uuid;
  v_target_name text;
  v_pending jsonb;
  v_members jsonb;
  v_existing_req jsonb;
  v_new_req jsonb;
  v_next_extras jsonb;
  v_active_count integer;
begin
  if v_user is null then raise exception 'AUTH_REQUIRED'; end if;

  select university_id,
    coalesce(nullif(nickname, ''), nullif(faculty, ''), 'キャンパスメンバー'),
    coalesce(nullif(faculty, ''), ''),
    coalesce(nullif(grade, ''), '')
  into v_uni, v_name, v_faculty, v_grade
  from public.users where id = v_user;

  if not v_is_master and v_uni is null then raise exception 'PROFILE_NOT_FOUND'; end if;
  v_uni := coalesce(v_uni, 'ritsumei');
  v_name := coalesce(nullif(v_name, ''), 'キャンパスメンバー');
  v_faculty := coalesce(v_faculty, '');
  v_grade := coalesce(v_grade, '');

  if p_action = 'create' then
    if not v_is_master and p_input->>'gender_policy' = 'same_gender' and not exists (
      select 1 from public.komatomo_profiles where user_id = v_user and gender in ('男性', '女性')
    ) then
      raise exception 'GROUP_GENDER_REQUIRED';
    end if;
    v_cover := nullif(trim(coalesce(p_input->>'cover_image_url', '')), '');
    if v_cover is not null and (char_length(v_cover) > 1000 or v_cover !~* '^https?://') then
      raise exception 'GROUP_INVALID_COVER';
    end if;

    v_is_persistent := coalesce(
      case when p_input ? 'is_persistent' then (p_input->>'is_persistent')::boolean else null end,
      case when p_input ? 'isPersistentClub' then (p_input->>'isPersistentClub')::boolean else null end,
      case when p_input ? 'auto_archive_hours' then ((p_input->>'auto_archive_hours')::integer = 0) else null end,
      (p_input->>'category') in ('趣味・サークル', 'スポーツ・運動', '留学・語学', 'プログラミング・制作', 'ゲーム・エンタメ', '音楽・アート')
    );

    v_clean_input := case
      when jsonb_typeof(p_input->'extras') = 'object'
      then (p_input->'extras') - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
      else '{}'::jsonb
    end;

    insert into public.campus_groups
      (id, university_id, host_user_id, category, title, description, campus_spot, schedule_label,
       gender_policy, min_members, max_members, auto_archive_at, is_persistent, cover_image_url, extras)
    values (
      p_group_id,
      v_uni,
      v_user,
      p_input->>'category',
      trim(p_input->>'title'),
      trim(p_input->>'description'),
      left(p_input->>'campus_spot', 100),
      left(p_input->>'schedule_label', 100),
      p_input->>'gender_policy',
      case when p_input->>'gender_policy' = 'same_gender' then 2 else 3 end,
      (p_input->>'max_members')::int,
      case when v_is_persistent then now() + interval '10 years' else now() + interval '48 hours' end,
      v_is_persistent,
      v_cover,
      v_clean_input
    )
    on conflict (id) do nothing;
  end if;

  select * into v_group from public.campus_groups
  where id = p_group_id and (university_id = v_uni or v_is_master) for update;
  if not found or (p_action = 'create' and v_group.host_user_id <> v_user and not v_is_master) then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  select exists (
    select 1 from public.campus_group_members
    where group_id = p_group_id and user_id = v_user and is_active
  ) into v_is_active_member;

  v_is_manager := v_is_master
    or v_group.host_user_id = v_user
    or (
      v_is_active_member
      and jsonb_typeof(v_group.extras->'members') = 'array'
      and exists (
        select 1 from jsonb_array_elements(v_group.extras->'members') em
        where (em->>'id' = v_user::text or em->>'name' = v_name)
          and em->>'role' in ('manager', 'sub_manager')
      )
    );

  v_is_expired := v_group.is_archived or (
    not coalesce(v_group.is_persistent, false)
    and coalesce((v_group.extras->>'isPersistentClub')::boolean, false) = false
    and v_group.category not in ('趣味・サークル', 'スポーツ・運動', '留学・語学', 'プログラミング・制作', 'ゲーム・エンタメ', '音楽・アート')
    and v_group.auto_archive_at <= now()
  );

  if p_action = 'update_cover' then
    if not v_is_manager then raise exception 'GROUP_HOST_ONLY'; end if;
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    v_cover := nullif(trim(coalesce(p_input->>'cover_image_url', '')), '');
    if v_cover is not null and (char_length(v_cover) > 1000 or v_cover !~* '^https?://') then
      raise exception 'GROUP_INVALID_COVER';
    end if;
    update public.campus_groups set cover_image_url = v_cover where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'archive' then
    if not v_is_manager then raise exception 'GROUP_HOST_ONLY'; end if;
    update public.campus_groups
      set is_archived = true,
          extras = coalesce(extras, '{}'::jsonb) || '{"archivedOverride": true}'::jsonb
      where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'delete' then
    if v_group.host_user_id <> v_user and not v_is_master then raise exception 'GROUP_HOST_ONLY'; end if;
    delete from public.campus_groups where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'update_extras' then
    v_clean_input := coalesce(p_input, '{}'::jsonb) - 'joinedOverride' - 'deletedOverride' - 'myClubProfile';

    if not v_is_active_member and not v_is_manager then
      v_clean_input := (
        case when v_clean_input ? 'interestCount' then jsonb_build_object('interestCount', v_clean_input->'interestCount') else '{}'::jsonb end
      ) || (
        case when v_clean_input ? 'pendingRequests' then jsonb_build_object('pendingRequests', v_clean_input->'pendingRequests') else '{}'::jsonb end
      );
      if v_clean_input = '{}'::jsonb then
        raise exception 'GROUP_JOIN_REQUIRED';
      end if;
    elsif not v_is_manager then
      v_clean_input := v_clean_input
        - 'titleOverride'
        - 'descriptionOverride'
        - 'campusSpotOverride'
        - 'maxMembersOverride'
        - 'isUnlimitedOverride'
        - 'coverImageUrlOverride'
        - 'archivedOverride'
        - 'joinApprovalRequired'
        - 'recruitmentClosed'
        - 'circleBadge'
        - 'members'
        - 'pendingRequests';
    end if;

    v_next_extras := (coalesce(v_group.extras, '{}'::jsonb) || v_clean_input) - 'joinedOverride' - 'deletedOverride' - 'myClubProfile';

    update public.campus_groups
    set extras = v_next_extras,
        title = case
          when v_is_manager and v_clean_input ? 'titleOverride'
            and char_length(trim(coalesce(v_clean_input->>'titleOverride', ''))) between 4 and 48
          then trim(v_clean_input->>'titleOverride')
          else title
        end,
        description = case
          when v_is_manager and v_clean_input ? 'descriptionOverride'
            and char_length(trim(coalesce(v_clean_input->>'descriptionOverride', ''))) between 8 and 260
          then trim(v_clean_input->>'descriptionOverride')
          else description
        end,
        campus_spot = case
          when v_is_manager and v_clean_input ? 'campusSpotOverride'
            and nullif(trim(coalesce(v_clean_input->>'campusSpotOverride', '')), '') is not null
          then left(trim(v_clean_input->>'campusSpotOverride'), 100)
          else campus_spot
        end,
        is_archived = case
          when v_is_manager and v_clean_input ? 'archivedOverride'
          then coalesce((v_clean_input->>'archivedOverride')::boolean, is_archived)
          else is_archived
        end,
        max_members = case
          when v_is_manager and coalesce((v_next_extras->>'isUnlimitedOverride')::boolean, false) then 0
          when v_is_manager and v_clean_input ? 'maxMembersOverride'
            and (v_clean_input->>'maxMembersOverride') ~ '^[0-9]+$'
            and (
              (v_clean_input->>'maxMembersOverride')::int = 0
              or (
                (v_clean_input->>'maxMembersOverride')::int >= case when gender_policy = 'mixed_3plus' then 3 else 2 end
              )
            )
          then (v_clean_input->>'maxMembersOverride')::int
          else max_members
        end
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'request_join' then
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    if v_group.is_blinded and not v_is_master then raise exception 'GROUP_NOT_FOUND'; end if;
    if v_is_active_member then return p_group_id; end if;
    if not v_is_master and coalesce((v_group.extras->>'recruitmentClosed')::boolean, false) then
      raise exception 'GROUP_RECRUITMENT_CLOSED';
    end if;
    if not v_is_master and v_group.gender_policy = 'same_gender' then
      select gender into v_gender from public.komatomo_profiles where user_id = v_user;
      select gender into v_host_gender from public.komatomo_profiles where user_id = v_group.host_user_id;
      if v_gender not in ('男性', '女性') then raise exception 'GROUP_GENDER_REQUIRED'; end if;
      if v_host_gender in ('男性', '女性') and v_gender <> v_host_gender then
        raise exception 'GROUP_GENDER_MISMATCH';
      end if;
    end if;

    v_pending := case
      when jsonb_typeof(v_group.extras->'pendingRequests') = 'array' then v_group.extras->'pendingRequests'
      else '[]'::jsonb
    end;
    v_new_req := jsonb_build_object(
      'id', coalesce(nullif(trim(coalesce(p_input->>'id', '')), ''), 'req_' || extract(epoch from now())::bigint::text),
      'userId', v_user::text,
      'name', coalesce(nullif(trim(coalesce(p_input->>'name', '')), ''), v_name),
      'campusMeta', coalesce(nullif(trim(coalesce(p_input->>'campusMeta', '')), ''), nullif(trim(v_faculty || ' ' || v_grade), ''), '在学生'),
      'intro', left(trim(coalesce(p_input->>'intro', '')), 200),
      'preferredTime', left(trim(coalesce(p_input->>'preferredTime', '空きコマ・放課後')), 60),
      'attributeSummary', nullif(left(trim(coalesce(p_input->>'attributeSummary', '')), 80), ''),
      'createdAt', coalesce(nullif(trim(coalesce(p_input->>'createdAt', '')), ''), to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    );
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_pending
    from jsonb_array_elements(v_pending) elem
    where coalesce(elem->>'userId', '') <> v_user::text
      and coalesce(elem->>'name', '') <> (v_new_req->>'name');

    v_pending := jsonb_build_array(v_new_req) || v_pending;

    update public.campus_groups
    set extras = (coalesce(extras, '{}'::jsonb) || jsonb_build_object('pendingRequests', v_pending))
      - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'approve_request' then
    if not v_is_manager then raise exception 'GROUP_HOST_ONLY'; end if;
    v_req_id := nullif(trim(coalesce(p_input->>'request_id', '')), '');
    v_pending := case
      when jsonb_typeof(v_group.extras->'pendingRequests') = 'array' then v_group.extras->'pendingRequests'
      else '[]'::jsonb
    end;

    select elem into v_existing_req
    from jsonb_array_elements(v_pending) elem
    where (v_req_id is not null and elem->>'id' = v_req_id)
       or (nullif(coalesce(p_input->>'target_user_id', ''), '') is not null and elem->>'userId' = p_input->>'target_user_id')
    limit 1;

    v_target_user_id := coalesce(
      case
        when trim(coalesce(p_input->>'target_user_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then trim(p_input->>'target_user_id')::uuid
        else null
      end,
      case
        when trim(coalesce(v_existing_req->>'userId', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then trim(v_existing_req->>'userId')::uuid
        else null
      end
    );
    if v_target_user_id is null then
      raise exception 'GROUP_MEMBER_NOT_FOUND';
    end if;

    select coalesce(nullif(u.nickname, ''), v_existing_req->>'name', 'メンバー')
    into v_target_name
    from public.users u
    where u.id = v_target_user_id;

    if not v_is_master
       and not coalesce((v_group.extras->>'isUnlimitedOverride')::boolean, false)
       and v_group.max_members > 0 then
      select count(*) into v_active_count
      from public.campus_group_members
      where group_id = p_group_id and is_active;
      if v_active_count >= v_group.max_members then
        raise exception 'GROUP_FULL';
      end if;
    end if;

    insert into public.campus_group_members (group_id, user_id, display_name, is_active)
    values (p_group_id, v_target_user_id, coalesce(v_target_name, 'メンバー'), true)
    on conflict (group_id, user_id) do update
      set display_name = excluded.display_name,
          is_active = true;

    select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_pending
    from jsonb_array_elements(v_pending) elem
    where (v_req_id is null or elem->>'id' <> v_req_id)
      and coalesce(elem->>'userId', '') <> v_target_user_id::text;

    v_members := case
      when jsonb_typeof(v_group.extras->'members') = 'array' then v_group.extras->'members'
      else '[]'::jsonb
    end;
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_members
    from jsonb_array_elements(v_members) elem
    where coalesce(elem->>'id', '') <> v_target_user_id::text;

    v_members := v_members || jsonb_build_array(
      jsonb_build_object(
        'id', v_target_user_id::text,
        'name', coalesce(v_target_name, 'メンバー'),
        'campusMeta', coalesce(v_existing_req->>'campusMeta', '在学生'),
        'intro', v_existing_req->>'intro',
        'preferredTime', v_existing_req->>'preferredTime',
        'attributeSummary', v_existing_req->>'attributeSummary',
        'role', 'member',
        'verifiedLabel', '在学メール認証済',
        'joinedAt', to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM-DD')
      )
    );

    update public.campus_groups
    set extras = (coalesce(extras, '{}'::jsonb) || jsonb_build_object('pendingRequests', v_pending, 'members', v_members))
      - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'reject_request' then
    if not v_is_manager then raise exception 'GROUP_HOST_ONLY'; end if;
    v_req_id := nullif(trim(coalesce(p_input->>'request_id', '')), '');
    v_pending := case
      when jsonb_typeof(v_group.extras->'pendingRequests') = 'array' then v_group.extras->'pendingRequests'
      else '[]'::jsonb
    end;
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_pending
    from jsonb_array_elements(v_pending) elem
    where (v_req_id is null or elem->>'id' <> v_req_id)
      and (nullif(coalesce(p_input->>'target_user_id', ''), '') is null or coalesce(elem->>'userId', '') <> p_input->>'target_user_id');

    update public.campus_groups
    set extras = (coalesce(extras, '{}'::jsonb) || jsonb_build_object('pendingRequests', v_pending))
      - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'kick_member' then
    if not v_is_manager then raise exception 'GROUP_HOST_ONLY'; end if;
    if trim(coalesce(p_input->>'target_user_id', '')) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'GROUP_MEMBER_NOT_FOUND';
    end if;
    v_target_user_id := trim(p_input->>'target_user_id')::uuid;
    if v_target_user_id = v_group.host_user_id and not v_is_master then raise exception 'GROUP_CANNOT_KICK_HOST'; end if;

    update public.campus_group_members
      set is_active = false
      where group_id = p_group_id and user_id = v_target_user_id;

    v_members := case
      when jsonb_typeof(v_group.extras->'members') = 'array' then v_group.extras->'members'
      else '[]'::jsonb
    end;
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
    into v_members
    from jsonb_array_elements(v_members) elem
    where coalesce(elem->>'id', '') <> v_target_user_id::text;

    update public.campus_groups
    set extras = (coalesce(extras, '{}'::jsonb) || jsonb_build_object('members', v_members))
      - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'leave' then
    update public.campus_group_members set is_active = false where group_id = p_group_id and user_id = v_user;
    if jsonb_typeof(v_group.extras->'members') = 'array' then
      select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_members
      from jsonb_array_elements(v_group.extras->'members') elem
      where coalesce(elem->>'id', '') <> v_user::text;
      update public.campus_groups
      set extras = (coalesce(extras, '{}'::jsonb) || jsonb_build_object('members', v_members))
        - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
      where id = p_group_id;
    end if;
    return p_group_id;
  end if;

  if p_action in ('create', 'join') then
    if v_is_active_member then
      return p_group_id;
    end if;
    if p_action = 'join' and not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    if p_action = 'join' and v_group.is_blinded and not v_is_master then raise exception 'GROUP_NOT_FOUND'; end if;
    if p_action = 'join' and v_user <> v_group.host_user_id and not v_is_master then
      if coalesce((v_group.extras->>'recruitmentClosed')::boolean, false) then
        raise exception 'GROUP_RECRUITMENT_CLOSED';
      end if;
      if coalesce((v_group.extras->>'joinApprovalRequired')::boolean, false) then
        raise exception 'GROUP_APPROVAL_REQUIRED';
      end if;
    end if;
    if p_action = 'join' and not v_is_master and v_group.gender_policy = 'same_gender' then
      select gender into v_gender from public.komatomo_profiles where user_id = v_user;
      select gender into v_host_gender from public.komatomo_profiles where user_id = v_group.host_user_id;
      if v_gender not in ('男性', '女性') then raise exception 'GROUP_GENDER_REQUIRED'; end if;
      if v_host_gender in ('男性', '女性') and v_gender <> v_host_gender then
        raise exception 'GROUP_GENDER_MISMATCH';
      end if;
    end if;
    if not v_is_master
       and not coalesce((v_group.extras->>'isUnlimitedOverride')::boolean, false)
       and v_group.max_members > 0 and (
      select count(*) from public.campus_group_members where group_id = p_group_id and is_active
    ) >= v_group.max_members then raise exception 'GROUP_FULL'; end if;

    insert into public.campus_group_members (group_id, user_id, display_name, is_active)
    values (p_group_id, v_user, v_name, true)
    on conflict (group_id, user_id) do update
      set display_name = excluded.display_name,
          is_active = true;

    if p_action = 'join' and jsonb_typeof(v_group.extras->'pendingRequests') = 'array' then
      select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_pending
      from jsonb_array_elements(v_group.extras->'pendingRequests') elem
      where coalesce(elem->>'userId', '') <> v_user::text;
      update public.campus_groups
      set extras = (coalesce(extras, '{}'::jsonb) || jsonb_build_object('pendingRequests', v_pending))
        - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
      where id = p_group_id;
    end if;

    return p_group_id;
  end if;

  if not exists (
    select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active
  ) and not v_is_master then
    raise exception 'GROUP_JOIN_REQUIRED';
  end if;

  if p_action = 'rate' then
    v_target := coalesce((p_input->>'target_user_id')::uuid, v_group.host_user_id);
    insert into public.campus_manner_feedback (group_id, target_user_id, rater_id, feedback_code, delta_celsius)
    values (
      p_group_id,
      v_target,
      v_user,
      coalesce(nullif(p_input->>'feedback_code', ''), nullif(p_input->>'feedback_tag', ''), 'friendly'),
      case coalesce(p_input->>'feedback_code', p_input->>'feedback_tag', '')
        when 'punctual' then 0.3
        when 'friendly' then 0.2
        when 'focused' then 0.4
        when 'noshow' then -1.5
        when 'late_no_show' then -0.5
        else 0.3
      end
    )
    on conflict (group_id, rater_id, target_user_id) do nothing;
  elsif p_action in ('send', 'check_in') then
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    if p_action = 'check_in' and exists (
      select 1 from public.campus_group_messages where group_id = p_group_id and sender_id = v_user and is_safety_checkin
    ) then return p_group_id; end if;
    v_body := case when p_action = 'check_in' then v_name || 'さんが無事合流チェックインを完了しました。'
      else trim(coalesce(p_input->>'body', '')) end;
    insert into public.campus_group_messages (id, group_id, sender_id, sender_name, body, is_safety_checkin)
    values ((p_input->>'message_id')::uuid, p_group_id, v_user, v_name, v_body, p_action = 'check_in')
    on conflict (id) do nothing;
  else
    raise exception 'GROUP_INVALID_ACTION';
  end if;

  return p_group_id;
end;
$$;

revoke all on function public.mutate_campus_group(text, uuid, jsonb) from public, anon;
grant execute on function public.mutate_campus_group(text, uuid, jsonb) to authenticated, service_role;

create table if not exists public.campus_group_reports (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.campus_groups(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'community_report',
  created_at timestamptz not null default now(),
  unique (group_id, reporter_id)
);
alter table public.campus_group_reports enable row level security;
grant select, insert on public.campus_group_reports to authenticated, service_role;

drop policy if exists "campus_group_reports_select_self_or_admin" on public.campus_group_reports;
create policy "campus_group_reports_select_self_or_admin"
  on public.campus_group_reports
  for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or public.is_privileged_member_account()
  );

create or replace function public.report_campus_group(p_group_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text := public.current_user_university();
  v_count integer := 0;
  v_was_blinded boolean := false;
  v_now_blinded boolean := false;
  v_host_id uuid;
  v_strikes integer := 0;
begin
  if v_uid is null or (not v_is_master and v_uni is null) then
    raise exception 'GROUP_AUTH_REQUIRED';
  end if;

  select coalesce(g.is_blinded, false), g.host_user_id
    into v_was_blinded, v_host_id
    from public.campus_groups g
   where g.id = p_group_id
     and (g.university_id = v_uni or v_is_master)
   for update;

  if not found then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  insert into public.campus_group_reports (group_id, reporter_id)
  values (p_group_id, v_uid)
  on conflict (group_id, reporter_id) do nothing;

  select count(*)::integer into v_count
    from public.campus_group_reports
   where group_id = p_group_id;

  v_now_blinded := v_was_blinded or (v_count >= 3);

  update public.campus_groups
     set report_count = v_count,
         is_blinded = v_now_blinded,
         blinded_at = case
           when v_now_blinded and blinded_at is null then now()
           else blinded_at
         end
   where id = p_group_id;

  if v_now_blinded and not v_was_blinded and v_host_id is not null then
    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'strike_count'
    ) and exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'student_profiles' and column_name = 'posting_restricted_until'
    ) then
      execute $sql$
        update public.student_profiles
           set strike_count = coalesce(strike_count, 0) + 1,
               posting_restricted_until = case
                 when coalesce(strike_count, 0) + 1 >= 3 then now() + interval '7 days'
                 else posting_restricted_until
               end
         where user_id = $1
         returning strike_count
      $sql$ into v_strikes using v_host_id;
    end if;

    if to_regclass('public.security_audit_logs') is not null then
      insert into public.security_audit_logs (actor_id, event_type, target_type, target_id, metadata)
      values (
        v_uid,
        'post_auto_blinded',
        'campus_group',
        p_group_id::text,
        jsonb_build_object('total_reports', v_count)
      );
    end if;
  end if;

  return jsonb_build_object(
    'report_count', v_count,
    'is_blinded', v_now_blinded,
    'author_strikes', coalesce(v_strikes, 0)
  );
end;
$$;

revoke all on function public.report_campus_group(uuid) from public, anon;
grant execute on function public.report_campus_group(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. Campus Feed RPCs & RLS policies for privileged accounts
-- -----------------------------------------------------------------------------
drop policy if exists "campus_feed_likes_select_same_uni" on public.campus_feed_likes;
create policy "campus_feed_likes_select_same_uni"
  on public.campus_feed_likes
  for select to authenticated
  using (
    exists (
      select 1 from public.campus_feed_posts p
      where p.id = post_id
        and (
          p.university_id = (select public.current_user_university())
          or public.is_privileged_member_account()
        )
    )
  );

create or replace function public.list_campus_feed_posts(p_limit int default 60)
returns setof jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'university_id', p.university_id,
    'author_id', p.author_id,
    'author_name', coalesce(nullif(u.nickname, ''), '在学生'),
    'author_faculty', coalesce(nullif(u.faculty, ''), '在学生'),
    'author_year', coalesce(u.grade, ''),
    'author_doodle_no', coalesce(u.doodle_no, 1),
    'author_avatar_url', coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    ),
    'author_bio', coalesce(
      case when jsonb_typeof(kp.specs) = 'object' then nullif(kp.specs->>'bio', '') else null end,
      ''
    ),
    'category', p.category,
    'caption', p.caption,
    'photo_url', p.photo_url,
    'photo_urls', coalesce(p.photo_urls, '{}'::text[]),
    'filter_preset', coalesce(p.filter_preset, 'none'),
    'photo_scene', p.photo_scene,
    'spot_label', p.spot_label,
    'linked_group_id', p.linked_group_id,
    'linked_group_title', coalesce(g.title, p.linked_group_title),
    'tags', coalesce(p.tags, '{}'::text[]),
    'report_count', coalesce(p.report_count, 0),
    'like_count', (select count(*)::int from public.campus_feed_likes l where l.post_id = p.id),
    'liked_by_me', exists (
      select 1 from public.campus_feed_likes l where l.post_id = p.id and l.user_id = (select auth.uid())
    ),
    'bookmarked_by_me', exists (
      select 1 from public.campus_feed_bookmarks b where b.post_id = p.id and b.user_id = (select auth.uid())
    ),
    'created_at', p.created_at,
    'comments', coalesce(comments.list, '[]'::jsonb)
  )
  from public.campus_feed_posts p
  left join public.users u on u.id = p.author_id
  left join public.komatomo_profiles kp on kp.user_id = p.author_id
  left join public.campus_groups g on g.id = p.linked_group_id and g.university_id = p.university_id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'author_id', c.author_id,
        'author_name', coalesce(nullif(cu.nickname, ''), c.author_name, '在学生'),
        'author_meta', c.author_meta,
        'author_doodle_no', coalesce(cu.doodle_no, 1),
        'author_avatar_url', coalesce(
          nullif(cu.custom_photo_key, ''),
          case
            when jsonb_typeof(ckp.photos) = 'array' then nullif(ckp.photos->0->>'customUrl', '')
            else null
          end
        ),
        'parent_comment_id', c.parent_comment_id,
        'reply_to_author_name', c.reply_to_author_name,
        'text', c.body,
        'created_at', c.created_at
      )
      order by c.created_at asc, c.id asc
    ) as list
    from public.campus_feed_comments c
    left join public.users cu on cu.id = c.author_id
    left join public.komatomo_profiles ckp on ckp.user_id = c.author_id
    where c.post_id = p.id
  ) comments on true
  where (
    p.university_id = (select public.current_user_university())
    or public.is_privileged_member_account()
  )
    and coalesce(p.is_blinded, false) = false
    and coalesce(p.report_count, 0) < 3
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = (select auth.uid()) and ub.blocked_user_id = p.author_id)
         or (ub.blocker_id = p.author_id and ub.blocked_user_id = (select auth.uid()))
    )
  order by p.created_at desc, p.id desc
  limit greatest(1, least(100, coalesce(p_limit, 60)));
$$;

revoke all on function public.list_campus_feed_posts(int) from public, anon;
grant execute on function public.list_campus_feed_posts(int) to authenticated, service_role;

create or replace function public.create_campus_feed_post(p_input jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text;
  v_name text;
  v_faculty text;
  v_grade text;
  v_doodle smallint;
  v_avatar_url text;
  v_bio text := '';
  v_category text := coalesce(nullif(trim(coalesce(p_input->>'category', '')), ''), '日常・スナップ');
  v_caption text := trim(coalesce(p_input->>'caption', ''));
  v_spot text := nullif(left(trim(coalesce(p_input->>'spot_label', '')), 40), '');
  v_tags text[] := '{}';
  v_photo_url text := nullif(trim(coalesce(p_input->>'photo_url', '')), '');
  v_photo_urls text[] := '{}';
  v_filter text := coalesce(nullif(trim(coalesce(p_input->>'filter_preset', '')), ''), 'none');
  v_scene text := nullif(trim(coalesce(p_input->>'photo_scene', '')), '');
  v_linked_group_id uuid := case
    when trim(coalesce(p_input->>'linked_group_id', '')) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then trim(p_input->>'linked_group_id')::uuid
    else null
  end;
  v_linked_group_title text := nullif(left(trim(coalesce(p_input->>'linked_group_title', '')), 80), '');
  v_post public.campus_feed_posts%rowtype;
begin
  if v_user is null then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;

  select
    u.university_id,
    coalesce(nullif(u.nickname, ''), '在学生'),
    coalesce(nullif(u.faculty, ''), '在学生'),
    coalesce(u.grade, ''),
    coalesce(u.doodle_no, 1),
    coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    ),
    coalesce(
      case when jsonb_typeof(kp.specs) = 'object' then nullif(kp.specs->>'bio', '') else null end,
      ''
    )
  into v_uni, v_name, v_faculty, v_grade, v_doodle, v_avatar_url, v_bio
  from public.users u
  left join public.komatomo_profiles kp on kp.user_id = u.id
  where u.id = v_user;

  if not v_is_master and v_uni is null then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;
  v_uni := coalesce(v_uni, 'ritsumei');

  if char_length(v_caption) < 1 or char_length(v_caption) > 500 then
    raise exception 'FEED_INVALID_CAPTION';
  end if;

  if v_filter not in ('none', 'mono', 'film', 'vivid') then
    v_filter := 'none';
  end if;

  if v_category not in (
    '交流',
    '日常・スナップ',
    'カフェ・学食',
    '勉強・ゼミ',
    '就活・資格',
    'サークル・趣味',
    '日常・写真',
    'サークル・広報',
    '今すぐ募集（3名〜）'
  ) then
    raise exception 'INVALID_FEED_CATEGORY';
  end if;

  if jsonb_typeof(p_input->'tags') = 'array' then
    select coalesce(array_agg(left(trim(val), 40)), '{}')
    into v_tags
    from jsonb_array_elements_text(p_input->'tags') as t(val)
    where trim(val) <> '';
  end if;

  if jsonb_typeof(p_input->'photo_urls') = 'array' then
    select coalesce(array_agg(left(trim(val), 1000)), '{}')
    into v_photo_urls
    from jsonb_array_elements_text(p_input->'photo_urls') as t(val)
    where trim(val) ~* '^https?://' and char_length(trim(val)) <= 1000;
  end if;

  if v_photo_url is not null and (v_photo_url !~* '^https?://' or char_length(v_photo_url) > 1000) then
    v_photo_url := null;
  end if;

  if v_linked_group_id is not null then
    select title into v_linked_group_title
    from public.campus_groups
    where id = v_linked_group_id
      and (university_id = v_uni or v_is_master);
    if v_linked_group_title is null then
      v_linked_group_id := null;
    end if;
  end if;

  insert into public.campus_feed_posts (
    university_id, author_id, category, caption, photo_url, photo_urls,
    filter_preset, photo_scene, spot_label, tags, linked_group_id, linked_group_title
  ) values (
    v_uni, v_user, v_category, v_caption, v_photo_url, coalesce(v_photo_urls, '{}'),
    v_filter, v_scene, v_spot, coalesce(v_tags, '{}'), v_linked_group_id, v_linked_group_title
  )
  returning * into v_post;

  return jsonb_build_object(
    'id', v_post.id,
    'university_id', v_post.university_id,
    'author_id', v_post.author_id,
    'author_name', v_name,
    'author_faculty', v_faculty,
    'author_year', v_grade,
    'author_doodle_no', v_doodle,
    'author_avatar_url', v_avatar_url,
    'author_bio', v_bio,
    'category', v_post.category,
    'caption', v_post.caption,
    'photo_url', v_post.photo_url,
    'photo_urls', coalesce(v_post.photo_urls, '{}'::text[]),
    'filter_preset', coalesce(v_post.filter_preset, 'none'),
    'photo_scene', v_post.photo_scene,
    'spot_label', v_post.spot_label,
    'linked_group_id', v_post.linked_group_id,
    'linked_group_title', v_post.linked_group_title,
    'tags', coalesce(v_post.tags, '{}'::text[]),
    'report_count', coalesce(v_post.report_count, 0),
    'created_at', v_post.created_at,
    'comments', '[]'::jsonb
  );
end;
$$;

revoke all on function public.create_campus_feed_post(jsonb) from public, anon;
grant execute on function public.create_campus_feed_post(jsonb) to authenticated, service_role;

create or replace function public.add_campus_feed_comment(p_post_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text;
  v_post_uni text;
  v_name text;
  v_faculty text;
  v_grade text;
  v_meta text;
  v_doodle smallint;
  v_avatar_url text;
  v_clean text := trim(coalesce(p_body, ''));
  v_row public.campus_feed_comments%rowtype;
begin
  if v_user is null then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;
  if char_length(v_clean) < 1 or char_length(v_clean) > 300 then
    raise exception 'FEED_INVALID_COMMENT';
  end if;

  select
    u.university_id,
    coalesce(nullif(u.nickname, ''), '在学生'),
    coalesce(nullif(u.faculty, ''), ''),
    coalesce(nullif(u.grade, ''), ''),
    coalesce(u.doodle_no, 1),
    coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    )
  into v_uni, v_name, v_faculty, v_grade, v_doodle, v_avatar_url
  from public.users u
  left join public.komatomo_profiles kp on kp.user_id = u.id
  where u.id = v_user;

  select university_id into v_post_uni
  from public.campus_feed_posts
  where id = p_post_id;

  if v_post_uni is null then
    raise exception 'FEED_POST_NOT_FOUND';
  end if;

  if not v_is_master and (v_uni is null or v_post_uni <> v_uni) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  v_meta := coalesce(nullif(trim(coalesce(v_faculty, '') || ' ' || coalesce(v_grade, '')), ''), '在学生');

  insert into public.campus_feed_comments (post_id, author_id, author_name, author_meta, body)
  values (p_post_id, v_user, coalesce(v_name, '在学生'), v_meta, v_clean)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'author_id', v_row.author_id,
    'author_name', v_row.author_name,
    'author_meta', v_row.author_meta,
    'author_doodle_no', coalesce(v_doodle, 1),
    'author_avatar_url', v_avatar_url,
    'text', v_row.body,
    'created_at', v_row.created_at
  );
end;
$$;

revoke all on function public.add_campus_feed_comment(uuid, text) from public, anon;
grant execute on function public.add_campus_feed_comment(uuid, text) to authenticated, service_role;

create or replace function public.add_campus_feed_comment_v2(
  p_post_id uuid,
  p_body text,
  p_parent_comment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text;
  v_post_uni text;
  v_name text;
  v_faculty text;
  v_grade text;
  v_meta text;
  v_doodle smallint;
  v_avatar_url text;
  v_clean text := trim(coalesce(p_body, ''));
  v_parent_id uuid := null;
  v_reply_to text := null;
  v_row public.campus_feed_comments%rowtype;
begin
  if v_user is null then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;
  if char_length(v_clean) < 1 or char_length(v_clean) > 300 then
    raise exception 'FEED_INVALID_COMMENT';
  end if;

  select
    u.university_id,
    coalesce(nullif(u.nickname, ''), '在学生'),
    coalesce(nullif(u.faculty, ''), ''),
    coalesce(nullif(u.grade, ''), ''),
    coalesce(u.doodle_no, 1),
    coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    )
  into v_uni, v_name, v_faculty, v_grade, v_doodle, v_avatar_url
  from public.users u
  left join public.komatomo_profiles kp on kp.user_id = u.id
  where u.id = v_user;

  select university_id into v_post_uni
  from public.campus_feed_posts
  where id = p_post_id;

  if v_post_uni is null then
    raise exception 'FEED_POST_NOT_FOUND';
  end if;

  if not v_is_master and (v_uni is null or v_post_uni <> v_uni) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  if p_parent_comment_id is not null then
    select
      coalesce(c.parent_comment_id, c.id),
      coalesce(nullif(pu.nickname, ''), c.author_name, '在学生')
    into v_parent_id, v_reply_to
    from public.campus_feed_comments c
    left join public.users pu on pu.id = c.author_id
    where c.id = p_parent_comment_id
      and c.post_id = p_post_id;
  end if;

  v_meta := coalesce(nullif(trim(coalesce(v_faculty, '') || ' ' || coalesce(v_grade, '')), ''), '在学生');

  insert into public.campus_feed_comments (
    post_id, author_id, author_name, author_meta, parent_comment_id, reply_to_author_name, body
  )
  values (p_post_id, v_user, coalesce(v_name, '在学生'), v_meta, v_parent_id, v_reply_to, v_clean)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'author_id', v_row.author_id,
    'author_name', v_row.author_name,
    'author_meta', v_row.author_meta,
    'author_doodle_no', coalesce(v_doodle, 1),
    'author_avatar_url', v_avatar_url,
    'parent_comment_id', v_row.parent_comment_id,
    'reply_to_author_name', v_row.reply_to_author_name,
    'text', v_row.body,
    'created_at', v_row.created_at
  );
end;
$$;

revoke all on function public.add_campus_feed_comment_v2(uuid, text, uuid) from public, anon;
grant execute on function public.add_campus_feed_comment_v2(uuid, text, uuid) to authenticated, service_role;

create or replace function public.toggle_campus_feed_like(p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text := public.current_user_university();
  v_post_uni text;
  v_liked boolean;
  v_count integer;
begin
  if v_user is null then raise exception 'FEED_AUTH_REQUIRED'; end if;
  select university_id into v_post_uni from public.campus_feed_posts where id = p_post_id;
  if v_post_uni is null then raise exception 'FEED_POST_NOT_FOUND'; end if;
  if not v_is_master and (v_uni is null or v_post_uni <> v_uni) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  if exists (select 1 from public.campus_feed_likes where post_id = p_post_id and user_id = v_user) then
    delete from public.campus_feed_likes where post_id = p_post_id and user_id = v_user;
    v_liked := false;
  else
    insert into public.campus_feed_likes (post_id, user_id) values (p_post_id, v_user) on conflict do nothing;
    v_liked := true;
  end if;

  select count(*)::int into v_count from public.campus_feed_likes where post_id = p_post_id;
  return jsonb_build_object('like_count', v_count, 'liked_by_me', v_liked);
end;
$$;

revoke all on function public.toggle_campus_feed_like(uuid) from public, anon;
grant execute on function public.toggle_campus_feed_like(uuid) to authenticated, service_role;

create or replace function public.toggle_campus_feed_bookmark(p_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_uni text := public.current_user_university();
  v_post_uni text;
begin
  if v_user is null then raise exception 'FEED_AUTH_REQUIRED'; end if;
  select university_id into v_post_uni from public.campus_feed_posts where id = p_post_id;
  if v_post_uni is null then raise exception 'FEED_POST_NOT_FOUND'; end if;
  if not v_is_master and (v_uni is null or v_post_uni <> v_uni) then
    raise exception 'FEED_FORBIDDEN';
  end if;

  if exists (select 1 from public.campus_feed_bookmarks where post_id = p_post_id and user_id = v_user) then
    delete from public.campus_feed_bookmarks where post_id = p_post_id and user_id = v_user;
    return false;
  else
    insert into public.campus_feed_bookmarks (post_id, user_id) values (p_post_id, v_user) on conflict do nothing;
    return true;
  end if;
end;
$$;

revoke all on function public.toggle_campus_feed_bookmark(uuid) from public, anon;
grant execute on function public.toggle_campus_feed_bookmark(uuid) to authenticated, service_role;

create or replace function public.update_campus_feed_post(p_post_id uuid, p_input jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_post public.campus_feed_posts%rowtype;
  v_caption text;
  v_spot text;
begin
  if v_user is null then raise exception 'FEED_AUTH_REQUIRED'; end if;
  select * into v_post from public.campus_feed_posts where id = p_post_id for update;
  if not found then raise exception 'FEED_POST_NOT_FOUND'; end if;
  if v_post.author_id <> v_user and not v_is_master then
    raise exception 'FEED_FORBIDDEN';
  end if;

  v_caption := case
    when p_input ? 'caption' then trim(coalesce(p_input->>'caption', ''))
    else v_post.caption
  end;
  if char_length(v_caption) < 1 or char_length(v_caption) > 500 then
    raise exception 'FEED_INVALID_CAPTION';
  end if;

  v_spot := case
    when p_input ? 'spot_label' then nullif(left(trim(coalesce(p_input->>'spot_label', '')), 40), '')
    else v_post.spot_label
  end;

  update public.campus_feed_posts
  set caption = v_caption,
      spot_label = v_spot
  where id = p_post_id
  returning * into v_post;

  return jsonb_build_object(
    'id', v_post.id,
    'caption', v_post.caption,
    'spot_label', v_post.spot_label
  );
end;
$$;

revoke all on function public.update_campus_feed_post(uuid, jsonb) from public, anon;
grant execute on function public.update_campus_feed_post(uuid, jsonb) to authenticated, service_role;

create or replace function public.delete_campus_feed_post(p_post_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_master boolean := public.is_privileged_member_account();
  v_deleted uuid;
begin
  if v_uid is null then
    raise exception 'FEED_AUTH_REQUIRED';
  end if;
  delete from public.campus_feed_posts
  where id = p_post_id and (author_id = v_uid or v_is_master)
  returning id into v_deleted;
  if v_deleted is null then
    raise exception 'FEED_POST_NOT_FOUND';
  end if;
  return v_deleted;
end;
$$;

revoke all on function public.delete_campus_feed_post(uuid) from public, anon;
grant execute on function public.delete_campus_feed_post(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8. Public profiles, board posts/comments, & message reactions
-- -----------------------------------------------------------------------------
create or replace function public.get_same_university_public_profiles(
  p_user_ids uuid[] default null
)
returns table (
  id uuid,
  university_id text,
  nickname text,
  faculty text,
  grade text,
  doodle_no smallint,
  avatar_type text,
  custom_photo_key text,
  exp_points integer
)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_user_uni text := public.current_user_university();
  v_is_privileged boolean := public.is_privileged_member_account();
begin
  if v_uid is null then
    return;
  end if;

  return query
  select
    u.id,
    u.university_id,
    u.nickname,
    u.faculty,
    u.grade,
    u.doodle_no,
    u.avatar_type,
    coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    ) as custom_photo_key,
    u.exp_points
  from public.users u
  left join public.komatomo_profiles kp on kp.user_id = u.id
  where (
    v_is_privileged
    or u.id = v_uid
    or u.university_id = v_user_uni
  )
    and (p_user_ids is null or u.id = any(p_user_ids));
end;
$$;

revoke all on function public.get_same_university_public_profiles(uuid[]) from public, anon;
grant execute on function public.get_same_university_public_profiles(uuid[]) to authenticated, service_role;

drop function if exists public.get_masked_board_posts(text, uuid, timestamptz, integer);
create or replace function public.get_masked_board_posts(
  p_university_id text,
  p_board_id uuid default null,
  p_before_created_at timestamptz default null,
  p_limit integer default 60
)
returns table (
  id uuid,
  university_id text,
  board_id uuid,
  author_id uuid,
  is_mine boolean,
  is_anonymous boolean,
  author_nickname text,
  author_exp_points integer,
  title text,
  body text,
  images jsonb,
  embed_url text,
  flea_status text,
  flea_spot text,
  flea_lat double precision,
  flea_lng double precision,
  hashtags text[],
  circle_badge text,
  event_schedule jsonb,
  like_count integer,
  comment_count integer,
  report_count integer,
  is_blinded boolean,
  is_official boolean,
  official_badge text,
  hot_pinned boolean,
  hot_pin_until timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_is_privileged boolean := public.is_privileged_member_account();
  v_user_uni text := (select public.current_user_university());
  v_safe_limit integer := greatest(1, least(coalesce(p_limit, 60), 100));
begin
  if v_uid is null then
    return;
  end if;
  if not v_is_privileged and (v_user_uni is null or v_user_uni <> p_university_id) then
    return;
  end if;

  return query
  select
    p.id,
    p.university_id,
    p.board_id,
    case when coalesce(p.is_official, false) or p.is_anonymous or p.author_id is null then null else p.author_id end as author_id,
    case when coalesce(p.is_official, false) then false else coalesce(p.author_id = v_uid, false) end as is_mine,
    case when coalesce(p.is_official, false) then false else coalesce(p.is_anonymous, true) end as is_anonymous,
    case
      when coalesce(p.is_official, false) then 'コマナビ'
      when p.is_anonymous or p.author_id is null then null
      else u.nickname
    end as author_nickname,
    case
      when coalesce(p.is_official, false) or p.is_anonymous or p.author_id is null then null
      else coalesce(u.exp_points, 0)
    end as author_exp_points,
    p.title,
    p.body,
    coalesce(p.images, '[]'::jsonb) as images,
    p.embed_url,
    p.flea_status,
    p.flea_spot,
    p.flea_lat,
    p.flea_lng,
    p.hashtags,
    p.circle_badge,
    p.event_schedule,
    p.like_count,
    p.comment_count,
    p.report_count,
    p.is_blinded,
    coalesce(p.is_official, false) as is_official,
    p.official_badge,
    coalesce(p.hot_pinned, false) as hot_pinned,
    p.hot_pin_until,
    p.created_at
  from public.posts p
  left join public.users u on u.id = p.author_id
  where p.university_id = p_university_id
    and p.is_blinded = false
    and (p_board_id is null or p.board_id = p_board_id)
    and (p_before_created_at is null or p.created_at < p_before_created_at)
    and (
      coalesce(p.is_official, false)
      or p.author_id is null
      or not exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = v_uid
          and ub.blocked_user_id = p.author_id
      )
    )
  order by
    (coalesce(p.hot_pinned, false) and (p.hot_pin_until is null or p.hot_pin_until > now())) desc,
    p.created_at desc
  limit v_safe_limit;
end;
$$;

revoke all on function public.get_masked_board_posts(text, uuid, timestamptz, integer) from public, anon;
grant execute on function public.get_masked_board_posts(text, uuid, timestamptz, integer) to authenticated, service_role;

drop policy if exists "posts_delete_own" on public.posts;
create policy "posts_delete_own"
  on public.posts
  for delete to authenticated
  using (
    author_id = (select auth.uid())
    or public.is_privileged_member_account()
  );

drop policy if exists "posts_update_own" on public.posts;
create policy "posts_update_own"
  on public.posts
  for update to authenticated
  using (
    author_id = (select auth.uid())
    or public.is_privileged_member_account()
  )
  with check (
    (
      author_id = (select auth.uid())
      and university_id = (select public.current_user_university())
    )
    or public.is_privileged_member_account()
  );

drop policy if exists "post_comments_delete_own" on public.post_comments;
create policy "post_comments_delete_own"
  on public.post_comments
  for delete to authenticated
  using (
    author_id = (select auth.uid())
    or public.is_privileged_member_account()
  );

drop policy if exists "message_reactions_member_select" on public.message_reactions;
create policy "message_reactions_member_select"
  on public.message_reactions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.is_privileged_member_account()
    or exists (
      select 1
      from public.chat_members cm
      where cm.room_id::text = message_reactions.thread_id
        and cm.user_id = (select auth.uid())
    )
    or exists (
      select 1
      from public.campus_group_members gm
      where gm.group_id::text = message_reactions.thread_id
        and gm.user_id = (select auth.uid())
        and gm.is_active = true
    )
  );

drop policy if exists "message_reactions_self_insert" on public.message_reactions;
create policy "message_reactions_self_insert"
  on public.message_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      public.is_privileged_member_account()
      or thread_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or exists (
        select 1
        from public.chat_members cm
        where cm.room_id::text = message_reactions.thread_id
          and cm.user_id = (select auth.uid())
      )
      or exists (
        select 1
        from public.campus_group_members gm
        where gm.group_id::text = message_reactions.thread_id
          and gm.user_id = (select auth.uid())
          and gm.is_active = true
      )
    )
  );

commit;
