-- =============================================================================
-- KomaNavi v5 Production Schema (Japanese-Only / Full-Scale Syllabus + On-Demand AI)
-- Target: Supabase (PostgreSQL 15+)
-- Design:
--   1. universities / faculties / campuses / professors: 100% 全学部・全学科マスター
--   2. courses: 公開シラバスから収集する全数講義データ (1大学1万件+対応, 日本語のみ)
--   3. course_ai_tips: 人気科目事前生成 + ユーザー初回閲覧時オンデマンド生成のキャッシュ層
--   4. user_reviews: 実ユーザー投稿および参考レビュー
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. 大学マスター
create table if not exists public.universities (
  id text primary key,                          -- 例: 'utokyo', 'kyoto'
  name text not null unique,                    -- 例: '東京大学'
  short_name text not null,                     -- 例: '東大'
  domain text not null,                         -- 例: '@g.ecc.u-tokyo.ac.jp'
  mono text not null,                           -- 例: '東'
  region text not null check (region in ('北海道・東北', '関東', '中部・北陸', '関西', '中国・四国', '九州・沖縄')),
  tier text not null check (tier in ('top', 'large', 'both')),
  gpa_scale text not null check (gpa_scale in ('5.0', '4.3', '4.0')),
  campus_radius_mode text not null check (campus_radius_mode in ('urban', 'suburban')),
  syllabus_public_url text,                     -- 公式公開シラバス入口URL
  required_total_credits integer not null default 124,
  cap_limit_per_semester integer,               -- NULL許容 (東大教養後期などCAP制なし対応)
  gpa_formula_note text not null,               -- 日本語のみ
  reverify_cycle text not null,                 -- 日本語のみ
  updated_at timestamptz not null default now()
);

-- 2. 全学部・全学科マスター (100%網羅)
create table if not exists public.faculties (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  name text not null,                           -- 例: '法学部', '医学部'
  departments text[] not null default '{}',     -- 所属学科・課程・専修一覧
  credit_rule_note text not null,               -- 卒業要件・進級関門・卒論要否 (日本語のみ)
  unique (university_id, name)
);

-- 3. キャンパスマスター
create table if not exists public.campuses (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  code text not null,                           -- 例: 'UTOKYO_HONGO'
  name text not null,                           -- 例: '本郷キャンパス'
  station text not null,
  road_main text,
  road_sub text,
  river_name text,
  center_lat double precision not null,
  center_lng double precision not null,
  boundary jsonb not null default '[]'::jsonb,  -- [[lat, lng], ...]
  unique (university_id, code),
  unique (university_id, name)
);

-- 4. 教員マスター
create table if not exists public.professors (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  name text not null,
  faculty_name text,
  specialty text,                               -- 日本語のみ
  unique (university_id, name)
);

-- 5. 全数講義マスター (1大学1万件+をクローラーで一括投入する本体テーブル)
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  academic_year text not null default '2026',
  semester text not null check (semester in ('春学期', '秋学期', '通年', 'Sセメスター', 'Aセメスター', '前期', '後期', '集中', 'その他')),
  course_code text not null,
  title text not null,                          -- 日本語正式講義名
  faculty_name text,                            -- 開講学部
  campus_name text,                             -- campuses.name 準拠
  professor_name text,                          -- 担当教員名
  day smallint check (day between 0 and 6),     -- 0=月 .. 5=土, 6=集中/オンデマンド
  period smallint check (period between 0 and 7),
  room text default '公開シラバス準拠',
  credits numeric(3,1) not null default 2.0,
  category text check (category in ('教養', '外国語', '専門必修', '専門選択', '自由')),
  eval_breakdown text,                          -- 成績評価方法 (公開シラバス原文要約・日本語)
  exam_info text,                               -- 試験・レポート形式 (日本語)
  attendance_policy text,                       -- 出席規定 (日本語)
  syllabus_url text,                            -- 個別シラバスURL
  raw_syllabus_text text,                       -- オンデマンドAI生成の入力ソース (検索インデックス外)
  overall_rating numeric(2,1),
  easiness_rating numeric(2,1),
  fulfillment_rating numeric(2,1),
  workload_rating numeric(2,1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, academic_year, course_code)
);

create index if not exists idx_courses_univ_year on public.courses (university_id, academic_year);
create index if not exists idx_courses_title on public.courses using gin (to_tsvector('simple', title));
create index if not exists idx_courses_professor on public.courses (university_id, professor_name);
create index if not exists idx_courses_day_period on public.courses (university_id, day, period);

-- 6. AI試験対策キャッシュテーブル (オンデマンド生成 + Batch事前生成, 日本語のみ)
create table if not exists public.course_ai_tips (
  course_id uuid primary key references public.courses(id) on delete cascade,
  summary_jp text not null,                     -- 日本語のみ (180〜250字)
  tags text[] not null check (array_length(tags, 1) = 4), -- #始まり日本語タグ4個
  ai_study_tips jsonb not null,                 -- ①〜⑧ 8項目配列 (各150〜250字, 日本語のみ)
  sample_review text,                           -- 総評 (日本語のみ)
  model_name text not null default 'gemini-4-neon',
  copyright_safe_notice text not null default '公開シラバス＋AI構造化分析＋独自傾向要約（試験原文・他者文章の転載なし）',
  last_ai_synced_at timestamptz not null default now()
);

-- 7. ユーザーレビューテーブル (日本語のみ)
create table if not exists public.user_reviews (
  id text primary key,
  course_id uuid not null references public.courses(id) on delete cascade,
  author_label text not null,
  is_simulated_sample boolean not null default false,
  overall smallint not null check (overall between 1 and 5),
  easiness smallint not null check (easiness between 1 and 5),
  fulfillment smallint not null check (fulfillment between 1 and 5),
  workload smallint not null check (workload between 1 and 5),
  attendance text,
  exam_format text,
  comment text not null,                        -- 日本語のみ
  created_at timestamptz not null default now()
);

create index if not exists idx_reviews_course on public.user_reviews (course_id);
