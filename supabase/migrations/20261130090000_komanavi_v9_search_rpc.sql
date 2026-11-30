-- =============================================================================
-- KomaNavi v9.0 — Ultra-Fast Japanese Course Search & Rakutan(楽単) Filter RPC
--   Single-call Postgres function for the KomaNavi app (`supabase.rpc(...)`):
--     - Filters by university, year, semester, day, period, campus, category
--     - Filters by v10 structured_tags: no_final_exam, online_only, min_rakutan_score
--     - Free-text keyword match across title, professor_name, faculty_name, room
--     - Sorts by rakutan_score DESC or overall_rating DESC in ~30ms!
-- =============================================================================

create index if not exists idx_courses_rakutan_score
  on courses (((structured_tags->>'rakutan_score')::int) desc nulls last);

create or replace function search_courses_v9(
  p_university_id text,
  p_year text default '2026',
  p_keyword text default null,
  p_semester text default null,
  p_day smallint default null,
  p_period smallint default null,
  p_campus text default null,
  p_category text default null,
  p_no_final_exam boolean default false,
  p_online_only boolean default false,
  p_min_rakutan int default 0,
  p_sort_by text default 'rakutan', -- 'rakutan' | 'rating' | 'title'
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  course_code text,
  title text,
  faculty_name text,
  campus_name text,
  professor_name text,
  semester text,
  day smallint,
  period smallint,
  room text,
  credits numeric,
  category text,
  eval_breakdown text,
  syllabus_url text,
  structured_tags jsonb,
  rakutan_score int,
  has_ai_tips boolean
)
language sql
stable
as $$
  select
    c.id,
    c.course_code,
    c.title,
    c.faculty_name,
    c.campus_name,
    c.professor_name,
    c.semester,
    c.day,
    c.period,
    c.room,
    c.credits,
    c.category,
    c.eval_breakdown,
    c.syllabus_url,
    c.structured_tags,
    coalesce((c.structured_tags->>'rakutan_score')::int, 50) as rakutan_score,
    exists(select 1 from course_ai_tips t where t.course_id = c.id and t.status = 'ready') as has_ai_tips
  from courses c
  where c.university_id = p_university_id
    and c.academic_year = p_year
    and (p_semester is null or c.semester = p_semester)
    and (p_day is null or c.day = p_day)
    and (p_period is null or c.period = p_period)
    and (p_campus is null or c.campus_name ilike '%' || p_campus || '%')
    and (p_category is null or c.category = p_category)
    and (not p_no_final_exam or coalesce((c.structured_tags->>'has_final_exam')::boolean, true) = false)
    and (not p_online_only or c.structured_tags->>'delivery_mode' = 'オンライン')
    and coalesce((c.structured_tags->>'rakutan_score')::int, 50) >= p_min_rakutan
    and (
      p_keyword is null
      or p_keyword = ''
      or c.title ilike '%' || p_keyword || '%'
      or coalesce(c.professor_name, '') ilike '%' || p_keyword || '%'
      or coalesce(c.faculty_name, '') ilike '%' || p_keyword || '%'
      or coalesce(c.room, '') ilike '%' || p_keyword || '%'
    )
  order by
    case when p_sort_by = 'rakutan' then coalesce((c.structured_tags->>'rakutan_score')::int, 50) end desc nulls last,
    case when p_sort_by = 'rating' then coalesce(c.overall_rating, 0) end desc,
    c.title asc
  limit least(greatest(p_limit, 1), 200)
  offset greatest(p_offset, 0);
$$;
