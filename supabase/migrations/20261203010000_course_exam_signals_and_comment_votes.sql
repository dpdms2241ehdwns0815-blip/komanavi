-- =============================================================================
-- KomaNavi Collective Exam Signals (My AI Tutor Flywheel) + Post Comment Votes
-- Raw PDFs / audio / photos are NEVER stored; only de-identified exam signals.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.course_exam_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id text NOT NULL,
  course_code text NOT NULL,
  academic_year int NOT NULL DEFAULT 2026,
  week_num int NOT NULL DEFAULT 1 CHECK (week_num BETWEEN 1 AND 15),
  contributor_hash text NOT NULL,
  emphasized_topics text[] NOT NULL DEFAULT '{}',
  carry_in_rule text,
  exam_format_signal text,
  scope_change_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_exam_signals_lookup
  ON public.course_exam_signals (university_id, course_code, academic_year);

ALTER TABLE public.course_exam_signals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone authenticated can read course exam signals" ON public.course_exam_signals;
CREATE POLICY "Anyone authenticated can read course exam signals"
  ON public.course_exam_signals FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated students can insert anonymous exam signals" ON public.course_exam_signals;
CREATE POLICY "Authenticated students can insert anonymous exam signals"
  ON public.course_exam_signals FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

-- Comment upvote / downvote counters on post_comments (if table exists)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'post_comments'
  ) THEN
    ALTER TABLE public.post_comments
      ADD COLUMN IF NOT EXISTS upvotes int NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS downvotes int NOT NULL DEFAULT 0;
  END IF;
END $$;
