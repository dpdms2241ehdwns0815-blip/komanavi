-- Persist group participation and serialize operations that depend on capacity.
ALTER TABLE public.campus_groups DROP CONSTRAINT IF EXISTS campus_groups_max_members_check;
ALTER TABLE public.campus_groups ADD CONSTRAINT campus_groups_max_members_check
  CHECK (max_members = 0 OR max_members >= 2);
ALTER TABLE public.campus_groups DROP CONSTRAINT campus_groups_mixed_min_3;
ALTER TABLE public.campus_groups ADD CONSTRAINT campus_groups_mixed_min_3
  CHECK (gender_policy <> 'mixed_3plus' OR (min_members >= 3 AND (max_members = 0 OR max_members >= 3)));

CREATE TABLE public.campus_group_members (
  group_id uuid NOT NULL REFERENCES public.campus_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (group_id, user_id)
);
ALTER TABLE public.campus_group_members ENABLE ROW LEVEL SECURITY;

INSERT INTO public.campus_group_members (group_id, user_id, display_name)
SELECT g.id, g.host_user_id, COALESCE(NULLIF(u.nickname, ''), 'キャンパスメンバー')
FROM public.campus_groups g LEFT JOIN public.users u ON u.id = g.host_user_id;

ALTER TABLE public.campus_group_messages
  ADD COLUMN sender_name text NOT NULL DEFAULT 'キャンパスメンバー';

REVOKE INSERT ON public.campus_groups, public.campus_group_messages, public.campus_manner_feedback FROM authenticated;

CREATE FUNCTION public.list_campus_groups(p_group_id uuid DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT to_jsonb(g) || jsonb_build_object(
    'host_name', COALESCE(host.display_name, 'キャンパスメンバー'),
    'host_score', greatest(1, least(100, 75 + COALESCE(feedback.score, 0))),
    'rated_by_me', COALESCE(feedback.rated, false),
    'member_names', COALESCE(members.names, '[]'::jsonb),
    'joined', COALESCE(members.joined, false),
    'checked_in', EXISTS (
      SELECT 1 FROM public.campus_group_messages m
      WHERE m.group_id = g.id AND m.sender_id = (SELECT auth.uid()) AND m.is_safety_checkin
    )
  )
  FROM public.campus_groups g
  LEFT JOIN public.campus_group_members host ON host.group_id = g.id AND host.user_id = g.host_user_id
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(m.display_name ORDER BY m.display_name, m.user_id) AS names,
      bool_or(m.user_id = (SELECT auth.uid())) AS joined
    FROM public.campus_group_members m WHERE m.group_id = g.id AND m.is_active
  ) members ON true
  LEFT JOIN LATERAL (
    SELECT sum(f.delta_celsius * 10)::int AS score,
      bool_or(f.rater_id = (SELECT auth.uid())) AS rated
    FROM public.campus_manner_feedback f WHERE f.group_id = g.id AND f.target_user_id = g.host_user_id
  ) feedback ON true
  WHERE g.university_id = (SELECT public.current_user_university())
    AND (p_group_id IS NULL OR g.id = p_group_id)
  ORDER BY g.created_at DESC, g.id DESC LIMIT 100;
$$;

CREATE FUNCTION public.mutate_campus_group(p_action text, p_group_id uuid, p_input jsonb DEFAULT '{}'::jsonb)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_uni text := public.current_user_university();
  v_name text;
  v_gender text;
  v_host_gender text;
  v_group public.campus_groups;
  v_delta numeric;
  v_body text;
BEGIN
  IF v_user IS NULL OR v_uni IS NULL THEN RAISE EXCEPTION 'GROUP_AUTH_REQUIRED'; END IF;
  SELECT COALESCE(NULLIF(nickname, ''), 'キャンパスメンバー') INTO v_name FROM public.users WHERE id = v_user;

  IF p_action = 'create' THEN
    IF p_input->>'gender_policy' = 'same_gender' AND NOT EXISTS (
      SELECT 1 FROM public.komatomo_profiles WHERE user_id = v_user AND gender IN ('男性', '女性')
    ) THEN RAISE EXCEPTION 'GROUP_GENDER_REQUIRED'; END IF;
    INSERT INTO public.campus_groups
      (id, university_id, host_user_id, category, title, description, campus_spot, schedule_label,
       gender_policy, min_members, max_members, auto_archive_at)
    VALUES (p_group_id, v_uni, v_user, p_input->>'category', trim(p_input->>'title'), trim(p_input->>'description'),
      left(p_input->>'campus_spot', 100), left(p_input->>'schedule_label', 100), p_input->>'gender_policy',
      CASE WHEN p_input->>'gender_policy' = 'same_gender' THEN 2 ELSE 3 END,
      (p_input->>'max_members')::int, now() + interval '48 hours')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  SELECT * INTO v_group FROM public.campus_groups
  WHERE id = p_group_id AND university_id = v_uni FOR UPDATE;
  IF NOT FOUND OR (p_action = 'create' AND v_group.host_user_id <> v_user) THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND';
  END IF;

  IF p_action = 'leave' THEN
    UPDATE public.campus_group_members SET is_active = false WHERE group_id = p_group_id AND user_id = v_user;
    RETURN p_group_id;
  END IF;

  IF p_action IN ('create', 'join') THEN
    IF EXISTS (SELECT 1 FROM public.campus_group_members WHERE group_id = p_group_id AND user_id = v_user AND is_active) THEN
      RETURN p_group_id;
    END IF;
    IF v_group.is_archived OR v_group.auto_archive_at <= now() THEN RAISE EXCEPTION 'GROUP_ARCHIVED'; END IF;
    IF v_group.gender_policy = 'same_gender' THEN
      SELECT gender INTO v_gender FROM public.komatomo_profiles WHERE user_id = v_user;
      SELECT gender INTO v_host_gender FROM public.komatomo_profiles WHERE user_id = v_group.host_user_id;
      IF v_gender IS NULL OR v_gender NOT IN ('男性', '女性') THEN RAISE EXCEPTION 'GROUP_GENDER_REQUIRED'; END IF;
      IF v_gender IS DISTINCT FROM v_host_gender THEN RAISE EXCEPTION 'GROUP_JOIN_FORBIDDEN'; END IF;
    END IF;
    IF v_group.max_members > 0 AND (
      SELECT count(*) FROM public.campus_group_members WHERE group_id = p_group_id AND is_active
    ) >= v_group.max_members THEN RAISE EXCEPTION 'GROUP_FULL'; END IF;
    INSERT INTO public.campus_group_members (group_id, user_id, display_name)
    VALUES (p_group_id, v_user, v_name)
    ON CONFLICT (group_id, user_id) DO UPDATE SET is_active = true, display_name = excluded.display_name;
    RETURN p_group_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.campus_group_members WHERE group_id = p_group_id AND user_id = v_user AND is_active) THEN
    RAISE EXCEPTION 'GROUP_JOIN_REQUIRED';
  END IF;

  IF p_action = 'rate' THEN
    IF v_group.host_user_id = v_user THEN RAISE EXCEPTION 'GROUP_SELF_RATING'; END IF;
    v_delta := CASE p_input->>'feedback_code' WHEN 'punctual' THEN 0.3 WHEN 'friendly' THEN 0.2
      WHEN 'focused' THEN 0.4 WHEN 'noshow' THEN -1.5 END;
    IF v_delta IS NULL THEN RAISE EXCEPTION 'GROUP_INVALID_FEEDBACK'; END IF;
    INSERT INTO public.campus_manner_feedback (group_id, rater_id, target_user_id, feedback_code, delta_celsius)
    VALUES (p_group_id, v_user, v_group.host_user_id, p_input->>'feedback_code', v_delta)
    ON CONFLICT (group_id, rater_id, target_user_id) DO NOTHING;
  ELSIF p_action IN ('send', 'check_in') THEN
    IF v_group.is_archived OR v_group.auto_archive_at <= now() THEN RAISE EXCEPTION 'GROUP_ARCHIVED'; END IF;
    IF p_action = 'check_in' AND EXISTS (
      SELECT 1 FROM public.campus_group_messages WHERE group_id = p_group_id AND sender_id = v_user AND is_safety_checkin
    ) THEN RETURN p_group_id; END IF;
    v_body := CASE WHEN p_action = 'check_in' THEN v_name || 'さんが無事合流チェックインを完了しました。'
      ELSE trim(p_input->>'body') END;
    INSERT INTO public.campus_group_messages (id, group_id, sender_id, sender_name, body, is_safety_checkin)
    VALUES ((p_input->>'message_id')::uuid, p_group_id, v_user, v_name, v_body, p_action = 'check_in')
    ON CONFLICT (id) DO NOTHING;
  ELSE
    RAISE EXCEPTION 'GROUP_INVALID_ACTION';
  END IF;
  RETURN p_group_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_campus_groups(uuid), public.mutate_campus_group(text, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_campus_groups(uuid), public.mutate_campus_group(text, uuid, jsonb) TO authenticated;
