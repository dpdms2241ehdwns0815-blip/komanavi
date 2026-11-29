-- =============================================================================
-- KomaNavi v6 Production Upgrade Migration (Features #2, #3, #6, #13, #14, #16)
-- Target: Supabase (PostgreSQL 15+) — 100% Japanese-Only Production DB
-- =============================================================================

-- -----------------------------------------------------------------------------
-- [#2] 日本語特化ハイブリッド検索 (PGroonga + pgvector)
-- -----------------------------------------------------------------------------
create extension if not exists pgroonga;
create extension if not exists vector;

alter table public.courses
  add column if not exists search_embedding vector(768);

create index if not exists idx_courses_pgroonga_jp
  on public.courses using pgroonga ((title || ' ' || coalesce(professor_name, '') || ' ' || coalesce(eval_breakdown, '') || ' ' || coalesce(raw_syllabus_text, '')));

create index if not exists idx_courses_embedding_hnsw
  on public.courses using hnsw (search_embedding vector_cosine_ops);

create or replace function public.search_courses_hybrid_jp(
  p_university_id text,
  p_query_text text,
  p_query_embedding vector(768) default null,
  p_limit integer default 30
)
returns table (
  course_id uuid,
  course_code text,
  title text,
  professor_name text,
  campus_name text,
  day smallint,
  period smallint,
  hybrid_score double precision
)
language sql stable as $$
  select
    c.id as course_id,
    c.course_code,
    c.title,
    c.professor_name,
    c.campus_name,
    c.day,
    c.period,
    (
      case when p_query_text <> '' and (c.title || ' ' || coalesce(c.professor_name, '') || ' ' || coalesce(c.raw_syllabus_text, '')) &@~ p_query_text
           then 0.6 else 0.0 end
      +
      case when p_query_embedding is not null and c.search_embedding is not null
           then 0.4 * (1.0 - (c.search_embedding <=> p_query_embedding))
           else 0.0 end
    ) as hybrid_score
  from public.courses c
  where c.university_id = p_university_id
    and (
      p_query_text = ''
      or (c.title || ' ' || coalesce(c.professor_name, '') || ' ' || coalesce(c.raw_syllabus_text, '')) &@~ p_query_text
      or (p_query_embedding is not null and c.search_embedding is not null)
    )
  order by hybrid_score desc, c.title asc
  limit p_limit;
$$;

-- -----------------------------------------------------------------------------
-- [#3] 教員名表記ゆれ正規化マスター (professor_aliases)
-- -----------------------------------------------------------------------------
create table if not exists public.professor_aliases (
  id uuid primary key default gen_random_uuid(),
  professor_id uuid not null references public.professors(id) on delete cascade,
  university_id text not null references public.universities(id) on delete cascade,
  raw_name text not null,
  normalized_key text not null,
  unique (university_id, normalized_key)
);

create or replace function public.normalize_professor_name_jp(p_name text)
returns text language sql immutable as $$
  select lower(regexp_replace(coalesce(p_name, ''), '[\s　・,，.．]+', '', 'g'));
$$;

alter table public.courses
  add column if not exists professor_id uuid references public.professors(id) on delete set null;

-- -----------------------------------------------------------------------------
-- [#6] 履修登録ピーク時の同時生成重複防止 (PostgreSQL Advisory Lock + pending状態)
-- -----------------------------------------------------------------------------
alter table public.course_ai_tips
  add column if not exists status text not null default 'ready' check (status in ('pending', 'ready', 'failed')),
  add column if not exists synthesis_source text not null default 'syllabus' check (synthesis_source in ('syllabus', 'batch_warmup', 'rag_reviews')),
  add column if not exists review_count_used integer not null default 0;

create or replace function public.try_claim_ai_tip_generation(p_course_id uuid)
returns text
language plpgsql
security definer
as $$
declare
  v_existing_status text;
  v_lock_key bigint;
begin
  v_lock_key := ('x' || substr(replace(p_course_id::text, '-', ''), 1, 15))::bit(60)::bigint;
  if not pg_try_advisory_xact_lock(v_lock_key) then
    return 'locked';
  end if;

  select status into v_existing_status from public.course_ai_tips where course_id = p_course_id;
  if v_existing_status = 'ready' then
    return 'ready';
  elsif v_existing_status = 'pending' then
    return 'pending';
  end if;

  insert into public.course_ai_tips (course_id, summary_jp, tags, ai_study_tips, status)
  values (p_course_id, '生成中...', array['#生成中','#待機','#KomaNavi','#AI'], '[]'::jsonb, 'pending')
  on conflict (course_id) do update set status = 'pending', last_ai_synced_at = now();

  return 'claimed';
end;
$$;

-- -----------------------------------------------------------------------------
-- [#10] 先修科目・連携講義グラフ (course_edges)
-- -----------------------------------------------------------------------------
create table if not exists public.course_edges (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  source_course_id uuid not null references public.courses(id) on delete cascade,
  target_course_id uuid not null references public.courses(id) on delete cascade,
  edge_type text not null check (edge_type in ('prerequisite', 'recommended_next', 'similar_topic')),
  weight numeric(4,3) not null default 0.500,
  unique (source_course_id, target_course_id, edge_type)
);

-- -----------------------------------------------------------------------------
-- [#13] 抽選倍率・実落単率クラウドソーシング (course_enrollment_stats)
-- -----------------------------------------------------------------------------
create table if not exists public.course_enrollment_stats (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  academic_year text not null default '2026',
  semester text not null,
  lottery_applicants integer default 0,
  lottery_capacity integer default 0,
  lottery_ratio numeric(5,2) generated always as (
    case when lottery_capacity > 0 then round((lottery_applicants::numeric / lottery_capacity), 2) else null end
  ) stored,
  reported_total_grades integer not null default 0,
  reported_fail_count integer not null default 0,
  fail_rate_pct numeric(5,2) generated always as (
    case when reported_total_grades > 0 then round((reported_fail_count::numeric * 100.0 / reported_total_grades), 2) else null end
  ) stored,
  updated_at timestamptz not null default now(),
  unique (course_id, academic_year, semester)
);

-- -----------------------------------------------------------------------------
-- [#14] キャンパス施設・学食混雑度・空き教室検索
-- -----------------------------------------------------------------------------
create table if not exists public.campus_facilities (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  campus_name text not null,
  building_name text not null,
  facility_type text not null check (facility_type in ('lecture_hall', 'cafeteria', 'library', 'study_lounge')),
  lat double precision not null,
  lng double precision not null,
  crowd_level smallint default 1 check (crowd_level between 1 and 5),
  crowd_updated_at timestamptz not null default now()
);

create or replace function public.find_empty_rooms(
  p_university_id text,
  p_campus_name text,
  p_day smallint,
  p_period smallint
)
returns table (room text)
language sql stable as $$
  select distinct c_all.room
  from public.courses c_all
  where c_all.university_id = p_university_id
    and c_all.campus_name = p_campus_name
    and c_all.room is not null
    and c_all.room not in ('未定', '公開シラバス準拠')
    and not exists (
      select 1 from public.courses c_busy
      where c_busy.university_id = p_university_id
        and c_busy.campus_name = p_campus_name
        and c_busy.day = p_day
        and c_busy.period = p_period
        and c_busy.room = c_all.room
    )
  order by c_all.room;
$$;

-- -----------------------------------------------------------------------------
-- [#16] 在学生メール(@*.ac.jp)自動検証 + 毎年4月再認証 + RLSセキュリティ
-- -----------------------------------------------------------------------------
create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  university_id text not null references public.universities(id),
  faculty_name text,
  verified_email text not null unique,
  account_role text not null default 'student' check (account_role in ('student', 'alumni', 'pending_reverify')),
  enrollment_year integer,
  last_verified_at timestamptz not null default now(),
  reverify_due_at timestamptz not null default make_timestamptz(extract(year from now())::int + 1, 4, 1, 0, 0, 0, 'Asia/Tokyo')
);

create or replace function public.verify_student_email_domain()
returns trigger
language plpgsql
as $$
declare
  v_expected_domain text;
begin
  select lower(domain) into v_expected_domain
  from public.universities
  where id = new.university_id;

  if v_expected_domain is null then
    raise exception '指定された大学IDが存在しません: %', new.university_id;
  end if;

  if new.account_role = 'student' and lower(new.verified_email) not like ('%' || v_expected_domain) then
    raise exception '在学生メールアドレスのドメインが一致しません（必要: %）', v_expected_domain;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_verify_student_email_domain on public.student_profiles;
create trigger trg_verify_student_email_domain
  before insert or update on public.student_profiles
  for each row execute function public.verify_student_email_domain();

-- 毎年4月1日に期限切れ在学生を pending_reverify へ自動切替するバッチ用関数
create or replace function public.run_annual_april_reverification()
returns integer
language plpgsql
security definer
as $$
declare
  v_updated integer;
begin
  update public.student_profiles
  set account_role = 'pending_reverify'
  where account_role = 'student'
    and reverify_due_at <= now();
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

-- RLS 有効化 & 最小権限ポリシー
alter table public.universities enable row level security;
alter table public.faculties enable row level security;
alter table public.campuses enable row level security;
alter table public.courses enable row level security;
alter table public.course_ai_tips enable row level security;
alter table public.user_reviews enable row level security;
alter table public.student_profiles enable row level security;

-- 公開マスター・講義・AIキャッシュは全ユーザー閲覧可（書き込みは service_role のみ）
drop policy if exists "public_read_universities" on public.universities;
create policy "public_read_universities" on public.universities for select using (true);

drop policy if exists "public_read_faculties" on public.faculties;
create policy "public_read_faculties" on public.faculties for select using (true);

drop policy if exists "public_read_campuses" on public.campuses;
create policy "public_read_campuses" on public.campuses for select using (true);

drop policy if exists "public_read_courses" on public.courses;
create policy "public_read_courses" on public.courses for select using (true);

drop policy if exists "public_read_ai_tips" on public.course_ai_tips;
create policy "public_read_ai_tips" on public.course_ai_tips for select using (status = 'ready');

drop policy if exists "public_read_reviews" on public.user_reviews;
create policy "public_read_reviews" on public.user_reviews for select using (true);

-- 在学生認証済みユーザーのみレビュー投稿可
drop policy if exists "verified_student_insert_review" on public.user_reviews;
create policy "verified_student_insert_review" on public.user_reviews
  for insert to authenticated
  with check (
    exists (
      select 1 from public.student_profiles sp
      where sp.user_id = auth.uid()
        and sp.account_role = 'student'
    )
  );

-- プロフィールは本人のみ参照・更新可
drop policy if exists "self_read_profile" on public.student_profiles;
create policy "self_read_profile" on public.student_profiles for select to authenticated using (user_id = auth.uid());

drop policy if exists "self_upsert_profile" on public.student_profiles;
create policy "self_upsert_profile" on public.student_profiles for insert to authenticated with check (user_id = auth.uid());
