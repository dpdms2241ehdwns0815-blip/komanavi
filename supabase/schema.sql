-- =============================================================================
-- コマナビ (KomaNavi) — Ver.4 Supabase Multi-Tenancy Database Schema & RLS
-- Target Launch: Ritsumeikan University (立命館大学) -> Kansai -> Nationwide JP
-- Privacy Principle: Zero-Coordinate Architecture (No lat/lng stored in DB)
-- =============================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;

-- -----------------------------------------------------------------------------
-- 1. UNIVERSITIES (Multi-Tenancy Partition Root)
-- -----------------------------------------------------------------------------
create table if not exists public.universities (
  id text primary key,                          -- e.g. 'ritsumei', 'utokyo', 'waseda'
  name text not null,                           -- e.g. '立命館大学'
  monogram text not null,                       -- e.g. 'R'
  email_domains text[] not null,                -- e.g. ARRAY['ed.ritsumei.ac.jp']
  region text not null default '関西',
  scale_tier text not null default 'both' check (scale_tier in ('top', 'large', 'both')),
  gpa_scale text not null default '4.0' check (gpa_scale in ('5.0', '4.3', '4.0')),
  campuses jsonb not null default '[]'::jsonb,  -- [{code, name, lat, lng, boundary, radius_m:1000}]
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.universities add column if not exists region text not null default '関西';
alter table public.universities add column if not exists scale_tier text not null default 'both';
alter table public.universities add column if not exists gpa_scale text not null default '4.0';

insert into public.universities (id, name, monogram, email_domains, campuses) values
  (
    'ritsumei',
    '立命館大学',
    'R',
    array['ed.ritsumei.ac.jp'],
    '[
      {"code":"kinugasa","name":"衣笠","lat":35.0324,"lng":135.7243,"radius_m":1000},
      {"code":"bkc","name":"BKC","lat":34.9822,"lng":135.9635,"radius_m":1000},
      {"code":"oic","name":"OIC","lat":34.8101,"lng":135.5612,"radius_m":1000}
    ]'::jsonb
  ),
  ('doshisha', '同志社大学', 'D', array['mail.doshisha.ac.jp'], '[]'::jsonb),
  ('kwangaku', '関西学院大学', 'K', array['kwansei.ac.jp'], '[]'::jsonb),
  ('kansai',   '関西大学',   'K', array['kansai-u.ac.jp'], '[]'::jsonb)
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 2. USERS, 15-LEVEL RANK & 35 DOODLE AVATAR PROFILE
-- -----------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  university_id text not null references public.universities(id),
  email_hash text not null unique,              -- SHA-256 of normalized university email (1 email = 1 account)
  nickname text not null check (char_length(nickname) between 1 and 12),
  faculty text not null,
  grade text not null check (grade in ('1回生', '2回生', '3回生', '4回生', '1年生', '2年生', '3年生', '4年生', '院生')),
  verified_academic_year integer not null default 2027,
  last_reverified_at timestamptz not null default now(),
  avatar_type text not null default 'doodle' check (avatar_type in ('doodle', 'photo')),
  doodle_no smallint not null default 1 check (doodle_no between 1 and 35),
  custom_photo_key text,                        -- Cloudflare R2 object key (300x300 WebP)
  exp_points integer not null default 0 check (exp_points >= 0),
  ad_free_until timestamptz,                    -- Contributor / Lv.12+ automatic ad-free window
  location_sharing_enabled boolean not null default false,
  push_enabled boolean not null default true,
  ghost_hidden_user_ids uuid[] not null default '{}',
  blocked_user_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_users_university on public.users(university_id);

-- 15-Level Manabi Rank Lookup (Lv.1 園児 ~ Lv.15 総長)
create or replace function public.get_manabi_rank(p_exp integer)
returns table(lv integer, label text)
language sql immutable as $$
  select r.lv, r.label
  from (values
    (1,  '園児',   0),
    (2,  '小学生', 60),
    (3,  '中学生', 130),
    (4,  '高校生', 210),
    (5,  '浪人生', 300),
    (6,  '新入生', 400),
    (7,  '2回生',  510),
    (8,  '3回生',  630),
    (9,  '4回生',  760),
    (10, '留年',   900),
    (11, '院生',   1050),
    (12, '博士',   1220),
    (13, '助教',   1400),
    (14, '教授',   1600),
    (15, '総長',   1850)
  ) as r(lv, label, min_exp)
  where r.min_exp <= greatest(coalesce(p_exp, 0), 0)
  order by r.lv desc
  limit 1;
$$;

-- Helper: current authenticated user's university_id
create or replace function public.current_user_university()
returns text
language sql stable security definer set search_path = public as $$
  select university_id from public.users where id = auth.uid();
$$;

-- -----------------------------------------------------------------------------
-- 3. COMMUNITY: 10 OFFICIAL BOARDS + MINOR BOARDS (Ⓜ) + 30-REPORT AUTO-BLIND
-- -----------------------------------------------------------------------------
create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  slug text not null,
  name text not null,
  is_official boolean not null default false,
  is_minor boolean not null default true,
  sort_order smallint not null default 100,
  manager_user_id uuid references public.users(id) on delete set null,
  sub_manager_ids uuid[] not null default '{}',
  hot_threshold smallint not null default 10,
  created_at timestamptz not null default now(),
  unique (university_id, slug)
);

create index if not exists idx_boards_uni on public.boards(university_id, is_official, sort_order);

-- Seed the 10 Finalized Official Boards for all supported universities
insert into public.boards (university_id, slug, name, is_official, is_minor, sort_order)
select u.id, b.slug, b.name, true, false, b.sort_order
from public.universities u
cross join (values
  ('nandemo',    '何でも板',         1),
  ('shinsei',    '新入生板',         2),
  ('rishuu',     '履修・過去問',     3),
  ('circle',     'サークル・部活',   4),
  ('furima',     'フリマ・譲ります', 5),
  ('ryugakusei', '留学生板',         6),
  ('shukatsu',   '就活・院試',       7),
  ('baito',      'バイト・生活',     8),
  ('otoshimono', '落とし物・情報',   9),
  ('unei',       '運営・要望',       10)
) as b(slug, name, sort_order)
on conflict (university_id, slug) do nothing;

create table if not exists public.board_favorites (
  user_id uuid not null references public.users(id) on delete cascade,
  board_id uuid not null references public.boards(id) on delete cascade,
  last_visited_at timestamptz not null default now(),
  is_favorite boolean not null default false,
  primary key (user_id, board_id)
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  board_id uuid not null references public.boards(id) on delete cascade,
  author_id uuid not null references public.users(id) on delete cascade,
  is_anonymous boolean not null default true,
  anon_map jsonb not null default '{}'::jsonb, -- Maps user_id -> '匿名1', '匿名2' per thread
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 5000),
  hashtags text[] not null default '{}',
  circle_badge text not null default 'none' check (circle_badge in ('none', 'official', 'unofficial')),
  event_schedule jsonb,                         -- Optional 新歓スケジュール payload
  like_count integer not null default 0,
  comment_count integer not null default 0,
  report_count integer not null default 0,
  is_blinded boolean not null default false,
  blinded_at timestamptz,
  appeal_status text not null default 'none' check (appeal_status in ('none', 'pending', 'restored', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists idx_posts_board_created on public.posts(university_id, board_id, created_at desc);
create index if not exists idx_posts_hot on public.posts(university_id, is_blinded, like_count desc, created_at desc);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.users(id) on delete cascade,
  is_anonymous boolean not null default true,
  anon_label text not null default '匿名',
  body text not null check (char_length(body) between 1 and 1500),
  created_at timestamptz not null default now()
);

create index if not exists idx_post_comments_post on public.post_comments(post_id, created_at asc);

-- 30-Report Auto-Blinding Table with Anti-Brigading Guards
create table if not exists public.post_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  reporter_id uuid not null references public.users(id) on delete cascade,
  ip_hash text not null,
  reason text not null default 'spam_or_cult',
  counted boolean not null default true,
  created_at timestamptz not null default now(),
  unique (post_id, reporter_id)
);

create or replace function public.handle_post_report_insert()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_reporter_created timestamptz;
  v_reporter_uni text;
  v_post_uni text;
  v_dup_ip boolean;
  v_total integer;
begin
  select created_at, university_id into v_reporter_created, v_reporter_uni
  from public.users where id = new.reporter_id;

  select university_id into v_post_uni
  from public.posts where id = new.post_id;

  -- Reject cross-university reports
  if v_reporter_uni is distinct from v_post_uni then
    raise exception 'Cross-university report rejected';
  end if;

  -- Exclude accounts younger than 24h or duplicate IP-hash reports on the same post
  select exists(
    select 1 from public.post_reports
    where post_id = new.post_id and ip_hash = new.ip_hash and id <> new.id and counted = true
  ) into v_dup_ip;

  if (now() - v_reporter_created) < interval '24 hours' or v_dup_ip then
    update public.post_reports set counted = false where id = new.id;
    return new;
  end if;

  select count(*) into v_total
  from public.post_reports
  where post_id = new.post_id and counted = true;

  update public.posts
  set
    report_count = v_total,
    is_blinded = case when v_total >= 30 then true else is_blinded end,
    blinded_at = case when v_total >= 30 and blinded_at is null then now() else blinded_at end
  where id = new.post_id;

  return new;
end;
$$;

drop trigger if exists trg_post_report_insert on public.post_reports;
create trigger trg_post_report_insert
after insert on public.post_reports
for each row execute function public.handle_post_report_insert();

-- -----------------------------------------------------------------------------
-- 4. ACADEMIC: SYLLABUS COURSES, TIMETABLE PLANS A~D, FREE REVIEWS & NOTICES
-- -----------------------------------------------------------------------------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  semester text not null,                       -- e.g. '2027-spring'
  course_code text not null,
  title text not null,
  professor text not null,
  campus_code text not null,
  room text not null default '未定',
  day_of_week smallint not null check (day_of_week between 0 and 5),
  period smallint not null check (period between 1 and 6),
  credits numeric(3,1) not null default 2.0,
  eval_breakdown jsonb not null default '{}'::jsonb,
  ai_summary_ko text,
  ai_summary_en text,
  ai_summary_zh text,
  ai_tags text[] not null default '{}',         -- e.g. ARRAY['#出席重視','#レポート100%']
  exam_info text,
  unique (university_id, semester, course_code)
);

create index if not exists idx_courses_slot on public.courses(university_id, semester, campus_code, day_of_week, period);

create table if not exists public.timetable_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  university_id text not null references public.universities(id),
  semester text not null default '2027-spring',
  plan_code char(1) not null check (plan_code in ('A', 'B', 'C', 'D')),
  is_primary boolean not null default false,
  unique (user_id, semester, plan_code)
);

create table if not exists public.timetable_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.timetable_plans(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  day_of_week smallint not null check (day_of_week between 0 and 5),
  period smallint not null check (period between 1 and 6),
  custom_title text not null,
  custom_room text not null default '未定',
  custom_prof text not null default '担当教員',
  credits numeric(3,1) not null default 2.0,
  color_idx smallint not null default 0 check (color_idx between 0 and 7), -- 8 Muted Editorial Colors
  target_grade text not null default 'A+' check (target_grade in ('A+', 'S', 'A', 'B', 'C', 'D', 'F', 'P')),
  category text not null default '専門選択',
  pass_fail boolean not null default false,
  absences smallint not null default 0 check (absences between 0 and 15),
  unique (plan_id, day_of_week, period)
);

alter table public.timetable_items add column if not exists category text not null default '専門選択';
alter table public.timetable_items add column if not exists pass_fail boolean not null default false;
alter table public.timetable_items add column if not exists color_locked boolean not null default false;

-- University Official Organizations & Certified Circles Portal (Direct Onboarding Ready)
create table if not exists public.university_official_accounts (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  admin_user_id uuid references auth.users(id) on delete set null,
  organization_name text not null,
  department_role text not null default '教務課・公式広報',
  badge_tier text not null default 'official_verified' check (badge_tier in ('official_verified', 'club_certified')),
  official_email text not null,
  custom_logo_url text,
  rss_feed_url text,
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'revoked')),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_uni_official_uni on public.university_official_accounts(university_id, verification_status);

-- Copyright / Trademark / Privacy Notice-and-Takedown Log
create table if not exists public.content_takedown_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_user_id uuid references auth.users(id) on delete set null,
  university_id text references public.universities(id) on delete set null,
  category text not null,
  target_ref text not null,
  detail text not null,
  contact_email text,
  status text not null default 'pending' check (status in ('pending', 'reviewing', 'removed', 'corrected', 'rejected')),
  created_at timestamptz not null default now()
);

-- Hashed 6-digit university email OTP table (used by send-university-otp Edge Function)
create table if not exists public.email_verification_codes (
  id uuid primary key default gen_random_uuid(),
  email_hash text not null,
  university_name text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_email_otp_hash on public.email_verification_codes(email_hash, created_at desc);

-- Publicly shared user-created Konomi Cards (always shared across users on creation)
create table if not exists public.public_konomi_cards (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (char_length(label) between 2 and 24),
  creator_user_id uuid references auth.users(id) on delete set null,
  usage_count integer not null default 1,
  created_at timestamptz not null default now()
);

-- University expansion waitlist / user request queue for non-Top30 universities
create table if not exists public.university_update_requests (
  id uuid primary key default gen_random_uuid(),
  requested_name text not null,
  requester_email text,
  created_at timestamptz not null default now()
);

create table if not exists public.user_graduation_targets (
  user_id uuid primary key references public.users(id) on delete cascade,
  gpa_scale text not null default '5.0' check (gpa_scale in ('5.0', '4.3', '4.0')),
  required_total integer not null default 124,
  cap_limit integer not null default 22,
  target_gpa numeric(3,2) not null default 4.00,
  prior_gpa numeric(3,2) not null default 3.80,
  earned_by_category jsonb not null default '{"教養":0,"外国語":0,"専門必修":0,"専門選択":0,"自由":0}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Structured Copyright-Safe Course Evaluations & Kakomon Notes (100% Free Read)
create table if not exists public.course_reviews (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  course_id uuid not null references public.courses(id) on delete cascade,
  author_id uuid not null references public.users(id) on delete cascade,
  overall_rating smallint not null default 5 check (overall_rating between 1 and 5),
  easiness_rating smallint not null default 4 check (easiness_rating between 1 and 5),
  attendance_policy text not null default '確認あり',
  exam_format text not null,                    -- e.g. '筆記（六法持込可）'
  key_topics text not null,                     -- Structured outline only (no scanned PDFs)
  comment text not null check (char_length(comment) between 1 and 2000),
  created_at timestamptz not null default now()
);

alter table public.course_reviews add column if not exists overall_rating smallint not null default 5;
alter table public.course_reviews add column if not exists easiness_rating smallint not null default 4;
alter table public.course_reviews add column if not exists fulfillment_rating smallint not null default 4;
alter table public.course_reviews add column if not exists workload_rating smallint not null default 4;
alter table public.course_reviews add column if not exists attendance_policy text not null default '確認あり';

-- Copyright-Safe Google Search + AI Summarized Course & Exam Tips
create table if not exists public.course_ai_insights (
  course_id uuid primary key references public.courses(id) on delete cascade,
  university_id text not null references public.universities(id),
  study_tips jsonb not null default '[]'::jsonb,
  source_domains text[] not null default '{}',
  copyright_safe_verified boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.university_notices (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  course_id uuid references public.courses(id) on delete cascade,
  category text not null check (category in ('transit', 'university', 'course', 'circle')),
  is_important boolean not null default false,
  title text not null,
  body text not null,
  published_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 5. FRIENDSHIPS & MESSENGER (DM / CIRCLES / MARKET) — ZERO-COORDINATE RULE
-- -----------------------------------------------------------------------------
create table if not exists public.friendships (
  user_a uuid not null references public.users(id) on delete cascade,
  user_b uuid not null references public.users(id) on delete cascade,
  university_id text not null references public.universities(id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  source text not null default 'qr' check (source in ('qr', 'komatomo', 'manual')),
  created_at timestamptz not null default now(),
  check (user_a < user_b),
  primary key (user_a, user_b)
);

create table if not exists public.chat_rooms (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  room_type text not null check (room_type in ('dm', 'circle', 'notice', 'market', 'komatomo')),
  title text,
  circle_badge text not null default 'none' check (circle_badge in ('none', 'official', 'unofficial')),
  created_at timestamptz not null default now()
);

create table if not exists public.chat_members (
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  last_read_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  sender_id uuid not null references public.users(id) on delete cascade,
  msg_type text not null default 'text' check (msg_type in ('text', 'image', 'onetime_photo')),
  body text,
  media_key text,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_room_created on public.messages(room_id, created_at desc);

-- 60-Minute Status Notes & Unread Sparkling Ring Read Tracking
create table if not exists public.status_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  university_id text not null references public.universities(id),
  body text not null check (char_length(body) between 1 and 24),
  expires_at timestamptz not null default (now() + interval '60 minutes'),
  created_at timestamptz not null default now()
);

create table if not exists public.status_note_reads (
  note_id uuid not null references public.status_notes(id) on delete cascade,
  reader_id uuid not null references public.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (note_id, reader_id)
);

-- -----------------------------------------------------------------------------
-- 6. ISOLATED コマ友 (MACHIAPP SPECS, KONOMI CARDS, FOOTPRINTS & 1-TIME PHOTO)
-- -----------------------------------------------------------------------------
create table if not exists public.komatomo_profiles (
  user_id uuid primary key references public.users(id) on delete cascade,
  university_id text not null references public.universities(id),
  is_active boolean not null default false,
  photos jsonb not null default '[]'::jsonb,     -- 1..5 lifestyle photo objects [{r2_key, caption}]
  qa_answers jsonb not null default '[]'::jsonb, -- [{q, a}]
  tags text[] not null default '{}',
  konomi_cards text[] not null default '{}',     -- MachiApp community tags
  specs jsonb not null default '{}'::jsonb,      -- height, birthplace, mbti, alcohol, smoking, bio, etc.
  updated_at timestamptz not null default now(),
  check (jsonb_array_length(photos) between 0 and 5)
);

alter table public.komatomo_profiles add column if not exists konomi_cards text[] not null default '{}';
alter table public.komatomo_profiles add column if not exists specs jsonb not null default '{}'::jsonb;

create table if not exists public.komatomo_likes (
  from_user_id uuid not null references public.users(id) on delete cascade,
  to_user_id uuid not null references public.users(id) on delete cascade,
  like_message text,                             -- Optional メッセージ付きいいね
  created_at timestamptz not null default now(),
  primary key (from_user_id, to_user_id)
);

alter table public.komatomo_likes add column if not exists like_message text;

create table if not exists public.komatomo_footprints (
  visitor_id uuid not null references public.users(id) on delete cascade,
  target_id uuid not null references public.users(id) on delete cascade,
  visited_at timestamptz not null default now(),
  primary key (visitor_id, target_id)
);

create table if not exists public.komatomo_ephemeral_photos (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  r2_object_key text not null,
  opened_at timestamptz,
  purged_at timestamptz,
  created_at timestamptz not null default now()
);

-- Discovery View enforcing 身バレ防止 (Excludes Self, Blocked, Existing Friends, and Same Faculty+Grade)
create or replace view public.v_komatomo_discovery as
select
  kp.user_id,
  kp.university_id,
  u.nickname,
  u.faculty,
  u.grade,
  u.doodle_no,
  kp.photos,
  kp.qa_answers,
  kp.tags
from public.komatomo_profiles kp
join public.users u on u.id = kp.user_id
where kp.is_active = true
  and kp.university_id = public.current_user_university()
  and kp.user_id <> auth.uid()
  and jsonb_array_length(kp.photos) >= 1
  and not exists (
    select 1 from public.users me
    where me.id = auth.uid()
      and (
        kp.user_id = any(me.blocked_user_ids)
        or (u.faculty = me.faculty and u.grade = me.grade)
      )
  )
  and not exists (
    select 1 from public.friendships f
    where f.user_a = least(auth.uid(), kp.user_id)
      and f.user_b = greatest(auth.uid(), kp.user_id)
      and f.status in ('accepted', 'blocked')
  );

-- -----------------------------------------------------------------------------
-- 7. LOCAL MERCHANT CAMPAIGNS (STRIPE SELF-SERVE ADS)
-- -----------------------------------------------------------------------------
create table if not exists public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  campus_code text,
  advertiser_name text not null,
  headline text not null,
  target_url text not null,
  placement text not null check (placement in ('feed_native', 'timetable_banner')),
  stripe_session_id text unique,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default false
);

-- Post / Like / Comment / Review Triggers (Counters & EXP)
create or replace function public.handle_post_insert_exp()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.users set exp_points = exp_points + 20 where id = new.author_id;
  return new;
end;
$$;

drop trigger if exists trg_post_insert_exp on public.posts;
create trigger trg_post_insert_exp
after insert on public.posts
for each row execute function public.handle_post_insert_exp();

create or replace function public.handle_post_like_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
    update public.users set exp_points = exp_points + 2 where id = new.user_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.posts set like_count = greatest(0, like_count - 1) where id = old.post_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_post_like_change on public.post_likes;
create trigger trg_post_like_change
after insert or delete on public.post_likes
for each row execute function public.handle_post_like_change();

create or replace function public.handle_post_comment_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set comment_count = comment_count + 1 where id = new.post_id;
    update public.users set exp_points = exp_points + 5 where id = new.author_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.posts set comment_count = greatest(0, comment_count - 1) where id = old.post_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_post_comment_change on public.post_comments;
create trigger trg_post_comment_change
after insert or delete on public.post_comments
for each row execute function public.handle_post_comment_change();

-- Onboarding Profile Upsert RPC (hashes verified email server-side & ensures Plan A~D)
create or replace function public.upsert_my_profile(
  p_university_id text,
  p_nickname text,
  p_faculty text,
  p_grade text,
  p_doodle_no smallint default 1,
  p_location_sharing boolean default true,
  p_push_enabled boolean default true
)
returns public.users
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_hash text;
  v_doodle smallint := least(greatest(coalesce(p_doodle_no, 1), 1), 35);
  v_row public.users;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', v_uid::text)));
  v_hash := encode(digest(v_email, 'sha256'), 'hex');

  insert into public.users (
    id, university_id, email_hash, nickname, faculty, grade,
    doodle_no, location_sharing_enabled, push_enabled
  ) values (
    v_uid, p_university_id, v_hash, left(trim(p_nickname), 12),
    p_faculty, p_grade, v_doodle, p_location_sharing, p_push_enabled
  )
  on conflict (id) do update set
    university_id = excluded.university_id,
    nickname = excluded.nickname,
    faculty = excluded.faculty,
    grade = excluded.grade,
    doodle_no = excluded.doodle_no,
    location_sharing_enabled = excluded.location_sharing_enabled,
    push_enabled = excluded.push_enabled,
    updated_at = now()
  returning * into v_row;

  insert into public.timetable_plans (user_id, university_id, semester, plan_code, is_primary)
  values
    (v_uid, p_university_id, '2027-spring', 'A', true),
    (v_uid, p_university_id, '2027-spring', 'B', false),
    (v_uid, p_university_id, '2027-spring', 'C', false),
    (v_uid, p_university_id, '2027-spring', 'D', false)
  on conflict (user_id, semester, plan_code) do nothing;

  return v_row;
end;
$$;

-- Helper avoiding recursive RLS evaluation on chat_members
create or replace function public.is_chat_member(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.chat_members
    where room_id = p_room_id and user_id = auth.uid()
  );
$$;

-- -----------------------------------------------------------------------------
-- 8. ROW-LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
alter table public.universities enable row level security;
alter table public.users enable row level security;
alter table public.boards enable row level security;
alter table public.board_favorites enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reports enable row level security;
alter table public.courses enable row level security;
alter table public.timetable_plans enable row level security;
alter table public.timetable_items enable row level security;
alter table public.course_reviews enable row level security;
alter table public.university_notices enable row level security;
alter table public.friendships enable row level security;
alter table public.chat_rooms enable row level security;
alter table public.chat_members enable row level security;
alter table public.messages enable row level security;
alter table public.komatomo_profiles enable row level security;
alter table public.komatomo_likes enable row level security;
alter table public.komatomo_ephemeral_photos enable row level security;
alter table public.ad_campaigns enable row level security;

drop policy if exists "universities_public_read" on public.universities;
create policy "universities_public_read" on public.universities
  for select using (is_active = true);

drop policy if exists "users_same_uni_read" on public.users;
create policy "users_same_uni_read" on public.users
  for select using (university_id = public.current_user_university() or id = auth.uid());

drop policy if exists "users_self_insert" on public.users;
create policy "users_self_insert" on public.users
  for insert with check (id = auth.uid());

drop policy if exists "users_self_update" on public.users;
create policy "users_self_update" on public.users
  for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "users_self_delete" on public.users;
create policy "users_self_delete" on public.users
  for delete using (id = auth.uid());

drop policy if exists "boards_same_uni_read" on public.boards;
create policy "boards_same_uni_read" on public.boards
  for select using (university_id = public.current_user_university());

drop policy if exists "boards_same_uni_create_minor" on public.boards;
create policy "boards_same_uni_create_minor" on public.boards
  for insert with check (
    university_id = public.current_user_university()
    and is_official = false
    and manager_user_id = auth.uid()
  );

drop policy if exists "board_favorites_self" on public.board_favorites;
create policy "board_favorites_self" on public.board_favorites
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "posts_same_uni_read" on public.posts;
create policy "posts_same_uni_read" on public.posts
  for select using (
    university_id = public.current_user_university()
    and is_blinded = false
  );

drop policy if exists "posts_same_uni_insert" on public.posts;
create policy "posts_same_uni_insert" on public.posts
  for insert with check (
    university_id = public.current_user_university()
    and author_id = auth.uid()
  );

drop policy if exists "post_likes_same_uni" on public.post_likes;
create policy "post_likes_same_uni" on public.post_likes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "post_comments_same_uni_read" on public.post_comments;
create policy "post_comments_same_uni_read" on public.post_comments
  for select using (
    exists (
      select 1 from public.posts p
      where p.id = post_id and p.university_id = public.current_user_university() and p.is_blinded = false
    )
  );

drop policy if exists "post_comments_insert" on public.post_comments;
create policy "post_comments_insert" on public.post_comments
  for insert with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.university_id = public.current_user_university() and p.is_blinded = false
    )
  );

drop policy if exists "post_reports_self_read" on public.post_reports;
create policy "post_reports_self_read" on public.post_reports
  for select using (reporter_id = auth.uid());

drop policy if exists "post_reports_insert_own" on public.post_reports;
create policy "post_reports_insert_own" on public.post_reports
  for insert with check (reporter_id = auth.uid());

drop policy if exists "courses_same_uni_read" on public.courses;
create policy "courses_same_uni_read" on public.courses
  for select using (university_id = public.current_user_university());

drop policy if exists "timetable_plans_self" on public.timetable_plans;
create policy "timetable_plans_self" on public.timetable_plans
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "timetable_items_self" on public.timetable_items;
create policy "timetable_items_self" on public.timetable_items
  for all using (
    exists (select 1 from public.timetable_plans tp where tp.id = plan_id and tp.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.timetable_plans tp where tp.id = plan_id and tp.user_id = auth.uid())
  );

drop policy if exists "course_reviews_same_uni_read" on public.course_reviews;
create policy "course_reviews_same_uni_read" on public.course_reviews
  for select using (university_id = public.current_user_university());

drop policy if exists "course_reviews_insert_own" on public.course_reviews;
create policy "course_reviews_insert_own" on public.course_reviews
  for insert with check (university_id = public.current_user_university() and author_id = auth.uid());

drop policy if exists "notices_same_uni_read" on public.university_notices;
create policy "notices_same_uni_read" on public.university_notices
  for select using (university_id = public.current_user_university());

drop policy if exists "friendships_participant" on public.friendships;
create policy "friendships_participant" on public.friendships
  for all using (auth.uid() in (user_a, user_b)) with check (auth.uid() in (user_a, user_b));

drop policy if exists "chat_rooms_member_read" on public.chat_rooms;
create policy "chat_rooms_member_read" on public.chat_rooms
  for select using (public.is_chat_member(id));

drop policy if exists "chat_rooms_same_uni_insert" on public.chat_rooms;
create policy "chat_rooms_same_uni_insert" on public.chat_rooms
  for insert with check (university_id = public.current_user_university());

drop policy if exists "chat_members_self" on public.chat_members;
create policy "chat_members_self" on public.chat_members
  for select using (user_id = auth.uid() or public.is_chat_member(room_id));

drop policy if exists "chat_members_self_insert" on public.chat_members;
create policy "chat_members_self_insert" on public.chat_members
  for insert with check (user_id = auth.uid());

drop policy if exists "chat_members_self_update" on public.chat_members;
create policy "chat_members_self_update" on public.chat_members
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "messages_member_rw" on public.messages;
create policy "messages_member_rw" on public.messages
  for all using (public.is_chat_member(room_id))
  with check (sender_id = auth.uid() and public.is_chat_member(room_id));

drop policy if exists "komatomo_profile_self" on public.komatomo_profiles;
create policy "komatomo_profile_self" on public.komatomo_profiles
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "komatomo_likes_self" on public.komatomo_likes;
create policy "komatomo_likes_self" on public.komatomo_likes
  for all using (from_user_id = auth.uid()) with check (from_user_id = auth.uid());

drop policy if exists "ad_campaigns_active_read" on public.ad_campaigns;
create policy "ad_campaigns_active_read" on public.ad_campaigns
  for select using (
    is_active = true and university_id = public.current_user_university()
    and now() between starts_at and ends_at
  );

alter table public.user_graduation_targets enable row level security;
alter table public.course_ai_insights enable row level security;
alter table public.status_notes enable row level security;
alter table public.status_note_reads enable row level security;
alter table public.komatomo_footprints enable row level security;
alter table public.university_official_accounts enable row level security;
alter table public.content_takedown_reports enable row level security;
alter table public.email_verification_codes enable row level security;
alter table public.public_konomi_cards enable row level security;
alter table public.university_update_requests enable row level security;

drop policy if exists "public_konomi_cards_read_all" on public.public_konomi_cards;
create policy "public_konomi_cards_read_all" on public.public_konomi_cards
  for select using (true);

drop policy if exists "public_konomi_cards_insert_auth" on public.public_konomi_cards;
create policy "public_konomi_cards_insert_auth" on public.public_konomi_cards
  for insert with check (auth.uid() is not null);

drop policy if exists "uni_requests_insert" on public.university_update_requests;
create policy "uni_requests_insert" on public.university_update_requests
  for insert with check (true);

drop policy if exists "uni_official_same_uni_read" on public.university_official_accounts;
create policy "uni_official_same_uni_read" on public.university_official_accounts
  for select using (verification_status = 'verified' and university_id = public.current_user_university());

drop policy if exists "uni_official_admin_manage" on public.university_official_accounts;
create policy "uni_official_admin_manage" on public.university_official_accounts
  for all using (admin_user_id = auth.uid()) with check (admin_user_id = auth.uid());

drop policy if exists "takedown_insert_any_auth" on public.content_takedown_reports;
create policy "takedown_insert_any_auth" on public.content_takedown_reports
  for insert with check (reporter_user_id = auth.uid() or reporter_user_id is null);

drop policy if exists "takedown_self_read" on public.content_takedown_reports;
create policy "takedown_self_read" on public.content_takedown_reports
  for select using (reporter_user_id = auth.uid());

drop policy if exists "graduation_targets_self" on public.user_graduation_targets;
create policy "graduation_targets_self" on public.user_graduation_targets
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "course_ai_insights_uni_read" on public.course_ai_insights;
create policy "course_ai_insights_uni_read" on public.course_ai_insights
  for select using (university_id = public.current_user_university());

drop policy if exists "status_notes_uni_read" on public.status_notes;
create policy "status_notes_uni_read" on public.status_notes
  for select using (university_id = public.current_user_university() and expires_at > now());

drop policy if exists "status_notes_self_write" on public.status_notes;
create policy "status_notes_self_write" on public.status_notes
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "status_note_reads_self" on public.status_note_reads;
create policy "status_note_reads_self" on public.status_note_reads
  for all using (reader_id = auth.uid()) with check (reader_id = auth.uid());

drop policy if exists "komatomo_footprints_rw" on public.komatomo_footprints;
create policy "komatomo_footprints_rw" on public.komatomo_footprints
  for all using (auth.uid() in (visitor_id, target_id)) with check (visitor_id = auth.uid());

grant select on public.v_komatomo_discovery to authenticated;

-- Enable Supabase Realtime on live tables safely
do $$
declare
  tbl text;
begin
  foreach tbl in array array['posts', 'post_comments', 'messages', 'university_notices', 'status_notes', 'course_reviews', 'course_ai_insights'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
