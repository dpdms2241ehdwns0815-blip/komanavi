CREATE TABLE public.timetable_ocr_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitter_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  university_id text NOT NULL REFERENCES public.universities(id),
  academic_year integer NOT NULL,
  courses jsonb NOT NULL CHECK (jsonb_typeof(courses) = 'array' AND jsonb_array_length(courses) BETWEEN 1 AND 60),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.timetable_ocr_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.timetable_ocr_submissions FROM anon, authenticated;
GRANT SELECT, UPDATE (status) ON public.timetable_ocr_submissions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.timetable_ocr_submissions TO service_role;

CREATE POLICY timetable_ocr_submissions_own_read ON public.timetable_ocr_submissions
  FOR SELECT TO authenticated USING (submitter_id = (SELECT auth.uid()));

CREATE POLICY timetable_ocr_submissions_master_read ON public.timetable_ocr_submissions
  FOR SELECT TO authenticated
  USING (lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch');

CREATE POLICY timetable_ocr_submissions_master_update ON public.timetable_ocr_submissions
  FOR UPDATE TO authenticated
  USING (lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch')
  WITH CHECK (
    lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
    AND status IN ('pending', 'accepted', 'rejected')
  );

CREATE INDEX timetable_ocr_submissions_review_idx ON public.timetable_ocr_submissions (status, created_at);
CREATE INDEX timetable_ocr_submissions_submitter_idx ON public.timetable_ocr_submissions (submitter_id);
