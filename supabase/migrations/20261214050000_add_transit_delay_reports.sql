-- Student 1-Tap Transit Delay Reports (60-minute window aggregation + 15-minute per-user/line cooldown)
-- Replaces third-party HTML scraping with community-verified commute delay reporting.

CREATE TABLE IF NOT EXISTS public.transit_delay_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id text NOT NULL,
  line_key text NOT NULL,
  line_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('delayed', 'resumed')),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transit_delay_reports_uni_line_created
  ON public.transit_delay_reports (university_id, line_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transit_delay_reports_reporter_line_created
  ON public.transit_delay_reports (reporter_id, line_key, created_at DESC);

ALTER TABLE public.transit_delay_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transit_delay_reports_select_recent ON public.transit_delay_reports;
CREATE POLICY transit_delay_reports_select_recent
  ON public.transit_delay_reports
  FOR SELECT
  TO anon, authenticated
  USING (created_at >= now() - interval '60 minutes');

DROP POLICY IF EXISTS transit_delay_reports_insert_self ON public.transit_delay_reports;
CREATE POLICY transit_delay_reports_insert_self
  ON public.transit_delay_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

CREATE OR REPLACE FUNCTION public.get_transit_delay_summary(
  p_university_id text,
  p_window_minutes int DEFAULT 60
)
RETURNS TABLE (
  line_key text,
  line_name text,
  delayed_count int,
  resumed_count int,
  latest_status text,
  latest_reported_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH bounded AS (
    SELECT
      r.line_key,
      r.line_name,
      r.status,
      r.created_at,
      row_number() OVER (PARTITION BY r.line_key ORDER BY r.created_at DESC) AS rn
    FROM public.transit_delay_reports r
    WHERE r.university_id = btrim(coalesce(p_university_id, ''))
      AND r.created_at >= now() - make_interval(mins => greatest(5, least(coalesce(p_window_minutes, 60), 180)))
  )
  SELECT
    b.line_key,
    max(CASE WHEN b.rn = 1 THEN b.line_name END) AS line_name,
    count(*) FILTER (WHERE b.status = 'delayed')::int AS delayed_count,
    count(*) FILTER (WHERE b.status = 'resumed')::int AS resumed_count,
    max(CASE WHEN b.rn = 1 THEN b.status END) AS latest_status,
    max(b.created_at) AS latest_reported_at
  FROM bounded b
  GROUP BY b.line_key
  ORDER BY max(b.created_at) DESC;
$$;

REVOKE ALL ON FUNCTION public.get_transit_delay_summary(text, int) FROM public;
GRANT EXECUTE ON FUNCTION public.get_transit_delay_summary(text, int) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_transit_delay_report(
  p_university_id text,
  p_line_key text,
  p_line_name text,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_uni text := btrim(coalesce(p_university_id, ''));
  v_key text := btrim(coalesce(p_line_key, ''));
  v_name text := left(btrim(coalesce(p_line_name, '')), 64);
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_last_at timestamptz;
  v_remaining_min int;
  v_new_id uuid;
  v_created_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED', 'error', '在学生認証が必要です');
  END IF;

  IF v_uni = '' OR v_key = '' OR v_name = '' OR v_status NOT IN ('delayed', 'resumed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'error', '路線情報が正しくありません');
  END IF;

  SELECT r.created_at
    INTO v_last_at
  FROM public.transit_delay_reports r
  WHERE r.reporter_id = v_uid
    AND r.line_key = v_key
    AND r.created_at >= now() - interval '15 minutes'
  ORDER BY r.created_at DESC
  LIMIT 1;

  IF v_last_at IS NOT NULL THEN
    v_remaining_min := greatest(1, ceil(extract(epoch FROM ((v_last_at + interval '15 minutes') - now())) / 60.0)::int);
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'COOLDOWN_ACTIVE',
      'retry_after_minutes', v_remaining_min,
      'error', format('同じ路線はあと%s分後に報告できます', v_remaining_min)
    );
  END IF;

  INSERT INTO public.transit_delay_reports (university_id, line_key, line_name, status, reporter_id)
  VALUES (v_uni, v_key, v_name, v_status, v_uid)
  RETURNING id, created_at INTO v_new_id, v_created_at;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_new_id,
    'line_key', v_key,
    'line_name', v_name,
    'status', v_status,
    'created_at', v_created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_transit_delay_report(text, text, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_transit_delay_report(text, text, text, text) TO authenticated;
