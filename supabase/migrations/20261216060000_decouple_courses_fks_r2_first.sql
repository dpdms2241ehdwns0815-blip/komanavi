-- =============================================================================
-- KomaNavi R2-First Catalog Transition:
-- 1. Decouple all 9 foreign keys referencing public.courses so course reviews,
--    AI tips cache, timetable items, and university notices work seamlessly
--    with deterministic R2 catalog UUIDs even when public.courses is empty.
-- 2. Harden refresh_course_review_aggregates() / trg_course_reviews_aggregate_fn()
--    so INSERT/UPDATE/DELETE on public.course_reviews is a safe no-op when no
--    parent row exists in public.courses.
-- =============================================================================

-- 1. Explicitly drop all 9 known FK constraints referencing public.courses
ALTER TABLE IF EXISTS public.timetable_items
  DROP CONSTRAINT IF EXISTS timetable_items_course_id_fkey;

ALTER TABLE IF EXISTS public.course_reviews
  DROP CONSTRAINT IF EXISTS course_reviews_course_id_fkey;

ALTER TABLE IF EXISTS public.course_ai_insights
  DROP CONSTRAINT IF EXISTS course_ai_insights_course_id_fkey;

ALTER TABLE IF EXISTS public.university_notices
  DROP CONSTRAINT IF EXISTS university_notices_course_id_fkey;

ALTER TABLE IF EXISTS public.course_ai_tips
  DROP CONSTRAINT IF EXISTS course_ai_tips_course_id_fkey;

ALTER TABLE IF EXISTS public.user_reviews
  DROP CONSTRAINT IF EXISTS user_reviews_course_id_fkey;

ALTER TABLE IF EXISTS public.course_edges
  DROP CONSTRAINT IF EXISTS course_edges_source_course_id_fkey;

ALTER TABLE IF EXISTS public.course_edges
  DROP CONSTRAINT IF EXISTS course_edges_target_course_id_fkey;

ALTER TABLE IF EXISTS public.course_enrollment_stats
  DROP CONSTRAINT IF EXISTS course_enrollment_stats_course_id_fkey;

-- Defensive sweep: drop any remaining FK referencing public.courses regardless of name
DO $$
DECLARE
  r RECORD;
BEGIN
  IF to_regclass('public.courses') IS NOT NULL THEN
    FOR r IN
      SELECT con.conname, con.conrelid::regclass AS child_table
      FROM pg_constraint con
      WHERE con.confrelid = 'public.courses'::regclass
        AND con.contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.child_table, r.conname);
    END LOOP;
  END IF;
END $$;

-- 2. Harden course_reviews -> courses aggregate trigger for empty public.courses (R2-first)
CREATE OR REPLACE FUNCTION public.refresh_course_review_aggregates(p_course_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_course_id IS NULL THEN
    RETURN;
  END IF;

  -- In R2-first mode public.courses may have no row for this course_id; exit cleanly.
  IF NOT EXISTS (SELECT 1 FROM public.courses WHERE id = p_course_id) THEN
    RETURN;
  END IF;

  UPDATE public.courses c
  SET
    review_count = coalesce(agg.cnt, 0),
    avg_overall = coalesce(agg.avg_ov, 0.00),
    avg_easiness = coalesce(agg.avg_ea, 0.00)
  FROM (
    SELECT
      count(*)::integer AS cnt,
      round(avg(overall_rating)::numeric, 2) AS avg_ov,
      round(avg(easiness_rating)::numeric, 2) AS avg_ea
    FROM public.course_reviews
    WHERE course_id = p_course_id
  ) agg
  WHERE c.id = p_course_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_course_reviews_aggregate_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF tg_op = 'DELETE' THEN
    PERFORM public.refresh_course_review_aggregates(old.course_id);
    RETURN old;
  ELSIF tg_op = 'UPDATE' THEN
    IF old.course_id IS DISTINCT FROM new.course_id THEN
      PERFORM public.refresh_course_review_aggregates(old.course_id);
    END IF;
    PERFORM public.refresh_course_review_aggregates(new.course_id);
    RETURN new;
  ELSE
    PERFORM public.refresh_course_review_aggregates(new.course_id);
    RETURN new;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_course_review_aggregates ON public.course_reviews;
CREATE TRIGGER trg_sync_course_review_aggregates
  AFTER INSERT OR UPDATE OR DELETE ON public.course_reviews
  FOR EACH ROW EXECUTE FUNCTION public.trg_course_reviews_aggregate_fn();
