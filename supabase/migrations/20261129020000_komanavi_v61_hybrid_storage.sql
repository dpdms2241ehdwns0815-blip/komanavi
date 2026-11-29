-- =============================================================================
-- KomaNavi v6.1 — 3-Tier Hybrid Storage + Incremental Sync Migration
--   Layer 1 (Postgres DB): Lightweight metadata + structured filter tags only
--                          (raw_syllabus_text kept NULL to save ~70% DB space)
--   Layer 2 (Supabase Storage): 100% full raw syllabus text in chunked .json.gz
--   Layer 3 (course_ai_tips): On-demand Gemini 4 Neon AI tips cache
-- =============================================================================

-- 1. Add hybrid storage pointer, incremental diff hash, and structured filter tags
alter table public.courses
  add column if not exists syllabus_storage_path text,
  add column if not exists syllabus_hash text,
  add column if not exists structured_tags jsonb not null default '{}'::jsonb;

comment on column public.courses.syllabus_storage_path is
  'Supabase Storage path in syllabus-raw bucket (e.g. 2026/ritsumeikan/bundle_001.json.gz)';
comment on column public.courses.syllabus_hash is
  'SHA-256 hash of course metadata/syllabus summary for incremental weekly sync';
comment on column public.courses.structured_tags is
  'Extracted Japanese filter tags: exam_ratio, report_ratio, has_final_exam, delivery_mode, attendance_required';

-- 2. Indexes for fast incremental lookup and "꿀강(楽単)" filter queries
create index if not exists idx_courses_incremental_hash
  on public.courses (university_id, academic_year, course_code, syllabus_hash);

create index if not exists idx_courses_structured_tags
  on public.courses using gin (structured_tags);

-- 3. Create private Supabase Storage bucket for 100%-full gzipped syllabus bundles
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'syllabus-raw',
  'syllabus-raw',
  false,
  52428800, -- 50 MB max per bundle file
  array['application/gzip', 'application/octet-stream', 'application/json']
)
on conflict (id) do nothing;
