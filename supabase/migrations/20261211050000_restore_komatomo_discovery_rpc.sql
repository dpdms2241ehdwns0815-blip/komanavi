-- Restore the KomaTomo discovery endpoint for environments where the legacy
-- base schema was not applied. Keep the view private and expose only the
-- authenticated, caller-scoped RPC.
DROP FUNCTION IF EXISTS public.get_komatomo_discovery_profiles();
DROP VIEW IF EXISTS public.v_komatomo_discovery CASCADE;
CREATE OR REPLACE VIEW public.v_komatomo_discovery
WITH (security_invoker = true)
AS
SELECT
  kp.user_id,
  kp.university_id,
  u.nickname,
  u.faculty,
  u.grade,
  u.doodle_no,
  kp.photos,
  kp.qa_answers,
  kp.tags
FROM public.komatomo_profiles kp
JOIN public.users u ON u.id = kp.user_id
WHERE kp.is_active = true
  AND kp.university_id = public.current_user_university()
  AND kp.user_id <> auth.uid()
  AND jsonb_array_length(kp.photos) >= 1
  AND NOT EXISTS (
    SELECT 1
    FROM public.users me
    WHERE me.id = auth.uid()
      AND (
        kp.user_id = ANY(me.blocked_user_ids)
        OR (u.faculty = me.faculty AND u.grade = me.grade)
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.friendships f
    WHERE f.user_a = LEAST(auth.uid(), kp.user_id)
      AND f.user_b = GREATEST(auth.uid(), kp.user_id)
      AND f.status IN ('accepted', 'blocked')
  );

REVOKE ALL ON public.v_komatomo_discovery FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_komatomo_discovery_profiles()
RETURNS SETOF public.v_komatomo_discovery
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT d.*
  FROM public.v_komatomo_discovery d
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND d.user_id <> (SELECT auth.uid())
    AND d.university_id = (SELECT public.current_user_university());
$$;

REVOKE ALL ON FUNCTION public.get_komatomo_discovery_profiles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_komatomo_discovery_profiles() TO authenticated, service_role;
