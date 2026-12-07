-- =============================================================================
-- KomaNavi 2026-12-07: Master Email Full Access (All Universities / Moderation)
-- + Campus Groups Extras Server Sync (Schedules, Polls, Board, Join Requests)
-- + Aligned Icebreaker Request Constraints
-- =============================================================================

-- 1) Campus Groups: store synchronized collaborative extras (schedules, polls, board, requests, settings)
ALTER TABLE public.campus_groups
  ADD COLUMN IF NOT EXISTS extras JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.list_campus_groups(p_group_id uuid DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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
    ),
    'last_message', latest_msg.msg,
    'extras', COALESCE(g.extras, '{}'::jsonb)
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
  LEFT JOIN LATERAL (
    SELECT jsonb_build_object(
      'id', m.id,
      'sender_id', m.sender_id,
      'sender_name', m.sender_name,
      'body', m.body,
      'is_safety_checkin', m.is_safety_checkin,
      'created_at', m.created_at
    ) AS msg
    FROM public.campus_group_messages m
    WHERE m.group_id = g.id
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 1
  ) latest_msg ON true
  WHERE (
    g.university_id = (SELECT public.current_user_university())
    OR lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
  )
    AND (p_group_id IS NULL OR g.id = p_group_id)
  ORDER BY g.created_at DESC, g.id DESC
  LIMIT 100;
$$;

CREATE OR REPLACE FUNCTION public.mutate_campus_group(
  p_action text,
  p_group_id uuid,
  p_input jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_is_master boolean := lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch';
  v_uni text := public.current_user_university();
  v_name text;
  v_gender text;
  v_host_gender text;
  v_group public.campus_groups;
  v_delta numeric;
  v_body text;
  v_cover text;
  v_is_member boolean;
BEGIN
  IF v_user IS NULL OR (NOT v_is_master AND v_uni IS NULL) THEN
    RAISE EXCEPTION 'GROUP_AUTH_REQUIRED';
  END IF;
  SELECT COALESCE(NULLIF(nickname, ''), 'キャンパスメンバー') INTO v_name FROM public.users WHERE id = v_user;
  v_uni := COALESCE(v_uni, 'ritsumei');

  IF p_action = 'create' THEN
    IF NOT v_is_master AND p_input->>'gender_policy' = 'same_gender' AND NOT EXISTS (
      SELECT 1 FROM public.komatomo_profiles WHERE user_id = v_user AND gender IN ('男性', '女性')
    ) THEN
      RAISE EXCEPTION 'GROUP_GENDER_REQUIRED';
    END IF;
    v_cover := NULLIF(trim(COALESCE(p_input->>'cover_image_url', '')), '');
    IF v_cover IS NOT NULL AND (char_length(v_cover) > 1000 OR v_cover !~* '^https?://') THEN
      RAISE EXCEPTION 'GROUP_INVALID_COVER';
    END IF;
    INSERT INTO public.campus_groups
      (id, university_id, host_user_id, category, title, description, campus_spot, schedule_label,
       gender_policy, min_members, max_members, auto_archive_at, cover_image_url)
    VALUES (
      p_group_id,
      v_uni,
      v_user,
      p_input->>'category',
      trim(p_input->>'title'),
      trim(p_input->>'description'),
      left(p_input->>'campus_spot', 100),
      left(p_input->>'schedule_label', 100),
      p_input->>'gender_policy',
      CASE WHEN p_input->>'gender_policy' = 'same_gender' THEN 2 ELSE 3 END,
      (p_input->>'max_members')::int,
      now() + interval '48 hours',
      v_cover
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  SELECT * INTO v_group FROM public.campus_groups
  WHERE id = p_group_id AND (university_id = v_uni OR v_is_master) FOR UPDATE;
  IF NOT FOUND OR (p_action = 'create' AND v_group.host_user_id <> v_user AND NOT v_is_master) THEN
    RAISE EXCEPTION 'GROUP_NOT_FOUND';
  END IF;

  IF p_action = 'update_cover' THEN
    IF v_group.host_user_id <> v_user AND NOT v_is_master THEN RAISE EXCEPTION 'GROUP_HOST_ONLY'; END IF;
    IF NOT v_is_master AND (v_group.is_archived OR v_group.auto_archive_at <= now()) THEN RAISE EXCEPTION 'GROUP_ARCHIVED'; END IF;
    v_cover := NULLIF(trim(COALESCE(p_input->>'cover_image_url', '')), '');
    IF v_cover IS NOT NULL AND (char_length(v_cover) > 1000 OR v_cover !~* '^https?://') THEN
      RAISE EXCEPTION 'GROUP_INVALID_COVER';
    END IF;
    UPDATE public.campus_groups SET cover_image_url = v_cover WHERE id = p_group_id;
    RETURN p_group_id;
  END IF;

  IF p_action = 'archive' THEN
    IF v_group.host_user_id <> v_user AND NOT v_is_master THEN RAISE EXCEPTION 'GROUP_HOST_ONLY'; END IF;
    UPDATE public.campus_groups SET is_archived = true WHERE id = p_group_id;
    RETURN p_group_id;
  END IF;

  IF p_action = 'update_extras' THEN
    v_is_member := EXISTS (
      SELECT 1 FROM public.campus_group_members WHERE group_id = p_group_id AND user_id = v_user AND is_active
    );
    -- Allow members, host, master, or same-university join-request submission (pendingRequests only)
    IF NOT v_is_master AND v_group.host_user_id <> v_user AND NOT v_is_member THEN
      IF NOT (p_input ? 'pendingRequests' AND (p_input - 'pendingRequests') = '{}'::jsonb) THEN
        RAISE EXCEPTION 'GROUP_JOIN_REQUIRED';
      END IF;
    END IF;
    UPDATE public.campus_groups
    SET extras = COALESCE(extras, '{}'::jsonb) || COALESCE(p_input, '{}'::jsonb)
    WHERE id = p_group_id;
    RETURN p_group_id;
  END IF;

  IF p_action = 'leave' THEN
    UPDATE public.campus_group_members SET is_active = false WHERE group_id = p_group_id AND user_id = v_user;
    RETURN p_group_id;
  END IF;

  IF p_action IN ('create', 'join') THEN
    IF EXISTS (SELECT 1 FROM public.campus_group_members WHERE group_id = p_group_id AND user_id = v_user AND is_active) THEN
      RETURN p_group_id;
    END IF;
    IF NOT v_is_master THEN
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
    END IF;
    INSERT INTO public.campus_group_members (group_id, user_id, display_name)
    VALUES (p_group_id, v_user, v_name)
    ON CONFLICT (group_id, user_id) DO UPDATE SET is_active = true, display_name = excluded.display_name;
    RETURN p_group_id;
  END IF;

  IF NOT v_is_master AND NOT EXISTS (
    SELECT 1 FROM public.campus_group_members WHERE group_id = p_group_id AND user_id = v_user AND is_active
  ) THEN
    RAISE EXCEPTION 'GROUP_JOIN_REQUIRED';
  END IF;

  IF p_action = 'rate' THEN
    IF NOT v_is_master AND v_group.host_user_id = v_user THEN RAISE EXCEPTION 'GROUP_SELF_RATING'; END IF;
    v_delta := CASE p_input->>'feedback_code' WHEN 'punctual' THEN 0.3 WHEN 'friendly' THEN 0.2
      WHEN 'focused' THEN 0.4 WHEN 'noshow' THEN -1.5 END;
    IF v_delta IS NULL THEN RAISE EXCEPTION 'GROUP_INVALID_FEEDBACK'; END IF;
    INSERT INTO public.campus_manner_feedback (group_id, rater_id, target_user_id, feedback_code, delta_celsius)
    VALUES (p_group_id, v_user, v_group.host_user_id, p_input->>'feedback_code', v_delta)
    ON CONFLICT (group_id, rater_id, target_user_id) DO NOTHING;
  ELSIF p_action IN ('send', 'check_in') THEN
    IF NOT v_is_master AND (v_group.is_archived OR v_group.auto_archive_at <= now()) THEN RAISE EXCEPTION 'GROUP_ARCHIVED'; END IF;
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

-- 2) Campus Feed RPCs: allow Master email full cross-university & moderation access
CREATE OR REPLACE FUNCTION public.list_campus_feed_posts(p_limit INT DEFAULT 60)
RETURNS SETOF jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', p.id,
    'university_id', p.university_id,
    'author_id', p.author_id,
    'author_name', COALESCE(NULLIF(u.nickname, ''), '在学生'),
    'author_faculty', COALESCE(NULLIF(u.faculty, ''), '在学生'),
    'author_year', COALESCE(u.grade, ''),
    'author_doodle_no', COALESCE(u.doodle_no, 1),
    'author_avatar_url', NULL::text,
    'author_bio', ''::text,
    'category', p.category,
    'caption', p.caption,
    'photo_url', p.photo_url,
    'photo_urls', COALESCE(p.photo_urls, '{}'::text[]),
    'filter_preset', COALESCE(p.filter_preset, 'none'),
    'photo_scene', p.photo_scene,
    'spot_label', p.spot_label,
    'linked_group_id', p.linked_group_id,
    'linked_group_title', COALESCE(g.title, p.linked_group_title),
    'tags', COALESCE(p.tags, '{}'::text[]),
    'report_count', COALESCE(p.report_count, 0),
    'created_at', p.created_at,
    'comments', COALESCE(comments.list, '[]'::jsonb)
  )
  FROM public.campus_feed_posts p
  LEFT JOIN public.users u ON u.id = p.author_id
  LEFT JOIN public.komatomo_profiles kp ON kp.user_id = p.author_id
  LEFT JOIN public.campus_groups g ON g.id = p.linked_group_id AND g.university_id = p.university_id
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'author_name', c.author_name,
        'author_meta', c.author_meta,
        'text', c.body,
        'created_at', c.created_at
      )
      ORDER BY c.created_at ASC, c.id ASC
    ) AS list
    FROM public.campus_feed_comments c
    WHERE c.post_id = p.id
  ) comments ON true
  WHERE (
    p.university_id = (SELECT public.current_user_university())
    OR lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
  )
    AND p.is_blinded = false
    AND COALESCE(p.report_count, 0) < 3
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT greatest(1, least(100, COALESCE(p_limit, 60)));
$$;

CREATE OR REPLACE FUNCTION public.create_campus_feed_post(p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_master boolean := lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch';
  v_uni text := public.current_user_university();
  v_category text;
  v_caption text;
  v_photo_url text;
  v_photo_urls text[];
  v_filter text;
  v_scene text;
  v_spot text;
  v_tags text[];
  v_linked_group_id uuid;
  v_linked_group_title text;
  v_post_id uuid;
  v_row jsonb;
BEGIN
  IF v_uid IS NULL OR (NOT v_is_master AND v_uni IS NULL) THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  v_uni := COALESCE(v_uni, 'ritsumei');

  v_category := COALESCE(NULLIF(trim(p_input->>'category'), ''), '日常・スナップ');
  v_caption := trim(COALESCE(p_input->>'caption', ''));
  IF char_length(v_caption) < 1 OR char_length(v_caption) > 500 THEN
    RAISE EXCEPTION 'FEED_INVALID_CAPTION';
  END IF;

  v_filter := COALESCE(NULLIF(trim(p_input->>'filter_preset'), ''), 'none');
  IF v_filter NOT IN ('none', 'mono', 'film', 'vivid') THEN
    v_filter := 'none';
  END IF;

  v_scene := NULLIF(trim(COALESCE(p_input->>'photo_scene', '')), '');
  v_spot := NULLIF(left(trim(COALESCE(p_input->>'spot_label', '')), 40), '');

  SELECT COALESCE(array_agg(x), '{}'::text[])
  INTO v_photo_urls
  FROM jsonb_array_elements_text(COALESCE(p_input->'photo_urls', '[]'::jsonb)) AS t(x)
  WHERE x ~* '^https?://' AND char_length(x) <= 1000;

  v_photo_url := NULLIF(trim(COALESCE(p_input->>'photo_url', '')), '');
  IF v_photo_url IS NOT NULL AND (v_photo_url !~* '^https?://' OR char_length(v_photo_url) > 1000) THEN
    v_photo_url := NULL;
  END IF;
  IF v_photo_url IS NULL AND cardinality(v_photo_urls) > 0 THEN
    v_photo_url := v_photo_urls[1];
  END IF;

  SELECT COALESCE(array_agg(left(trim(x), 30)), '{}'::text[])
  INTO v_tags
  FROM jsonb_array_elements_text(COALESCE(p_input->'tags', '[]'::jsonb)) AS t(x)
  WHERE char_length(trim(x)) >= 1;

  IF NULLIF(trim(COALESCE(p_input->>'linked_group_id', '')), '') IS NOT NULL THEN
    BEGIN
      v_linked_group_id := (p_input->>'linked_group_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'FEED_INVALID_LINKED_GROUP';
    END;
    SELECT g.title INTO v_linked_group_title
    FROM public.campus_groups g
    WHERE g.id = v_linked_group_id AND (g.university_id = v_uni OR v_is_master);
    IF v_linked_group_title IS NULL THEN
      RAISE EXCEPTION 'FEED_INVALID_LINKED_GROUP';
    END IF;
  END IF;

  INSERT INTO public.campus_feed_posts (
    university_id, author_id, category, caption, photo_url, photo_urls,
    filter_preset, photo_scene, spot_label, tags, linked_group_id, linked_group_title
  )
  VALUES (
    v_uni, v_uid, v_category, v_caption, v_photo_url, COALESCE(v_photo_urls, '{}'::text[]),
    v_filter, v_scene, v_spot, COALESCE(v_tags, '{}'::text[]), v_linked_group_id, v_linked_group_title
  )
  RETURNING id INTO v_post_id;

  SELECT jsonb_build_object(
    'id', p.id,
    'university_id', p.university_id,
    'author_id', p.author_id,
    'author_name', COALESCE(NULLIF(u.nickname, ''), '在学生'),
    'author_faculty', COALESCE(NULLIF(u.faculty, ''), '在学生'),
    'author_year', COALESCE(u.grade, ''),
    'author_doodle_no', COALESCE(u.doodle_no, 1),
    'author_avatar_url', NULL::text,
    'author_bio', ''::text,
    'category', p.category,
    'caption', p.caption,
    'photo_url', p.photo_url,
    'photo_urls', COALESCE(p.photo_urls, '{}'::text[]),
    'filter_preset', COALESCE(p.filter_preset, 'none'),
    'photo_scene', p.photo_scene,
    'spot_label', p.spot_label,
    'linked_group_id', p.linked_group_id,
    'linked_group_title', COALESCE(g.title, p.linked_group_title),
    'tags', COALESCE(p.tags, '{}'::text[]),
    'report_count', 0,
    'created_at', p.created_at,
    'comments', '[]'::jsonb
  )
  INTO v_row
  FROM public.campus_feed_posts p
  LEFT JOIN public.users u ON u.id = p.author_id
  LEFT JOIN public.komatomo_profiles kp ON kp.user_id = p.author_id
  LEFT JOIN public.campus_groups g ON g.id = p.linked_group_id
  WHERE p.id = v_post_id;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_campus_feed_comment(p_post_id uuid, p_body text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_master boolean := lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch';
  v_uni text := public.current_user_university();
  v_body text := trim(COALESCE(p_body, ''));
  v_name text;
  v_faculty text;
  v_grade text;
  v_meta text;
  v_comment_id uuid;
  v_created_at timestamptz;
BEGIN
  IF v_uid IS NULL OR (NOT v_is_master AND v_uni IS NULL) THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 300 THEN
    RAISE EXCEPTION 'FEED_INVALID_COMMENT';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campus_feed_posts p
    WHERE p.id = p_post_id
      AND (p.university_id = v_uni OR v_is_master)
      AND p.is_blinded = false
  ) THEN
    RAISE EXCEPTION 'FEED_POST_NOT_FOUND';
  END IF;

  SELECT
    COALESCE(NULLIF(nickname, ''), '在学生'),
    COALESCE(NULLIF(faculty, ''), '在学生'),
    COALESCE(grade, '')
  INTO v_name, v_faculty, v_grade
  FROM public.users
  WHERE id = v_uid;

  v_meta := left(COALESCE(v_faculty, '在学生'), 4) || left(COALESCE(v_grade, ''), 2);

  INSERT INTO public.campus_feed_comments (post_id, author_id, author_name, author_meta, body)
  VALUES (p_post_id, v_uid, COALESCE(v_name, '在学生'), v_meta, v_body)
  RETURNING id, created_at INTO v_comment_id, v_created_at;

  RETURN jsonb_build_object(
    'id', v_comment_id,
    'author_name', COALESCE(v_name, '在学生'),
    'author_meta', v_meta,
    'text', v_body,
    'created_at', v_created_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_campus_feed_post(p_post_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_master boolean := lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch';
  v_deleted uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  DELETE FROM public.campus_feed_posts
  WHERE id = p_post_id AND (author_id = v_uid OR v_is_master)
  RETURNING id INTO v_deleted;
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'FEED_POST_NOT_FOUND';
  END IF;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.report_campus_feed_post(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_master boolean := lower(coalesce((SELECT auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch';
  v_uni text := public.current_user_university();
  v_count int;
  v_blinded boolean;
BEGIN
  IF v_uid IS NULL OR (NOT v_is_master AND v_uni IS NULL) THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campus_feed_posts p
    WHERE p.id = p_post_id AND (p.university_id = v_uni OR v_is_master)
  ) THEN
    RAISE EXCEPTION 'FEED_POST_NOT_FOUND';
  END IF;

  INSERT INTO public.campus_feed_reports (post_id, reporter_id)
  VALUES (p_post_id, v_uid)
  ON CONFLICT DO NOTHING;

  SELECT count(*)::int INTO v_count
  FROM public.campus_feed_reports
  WHERE post_id = p_post_id;

  v_blinded := v_count >= 3;
  UPDATE public.campus_feed_posts
  SET report_count = v_count,
      is_blinded = (is_blinded OR v_blinded)
  WHERE id = p_post_id;

  RETURN jsonb_build_object('report_count', v_count, 'is_blinded', v_blinded);
END;
$$;

-- 3) Align campus_icebreaker_requests constraints with client tags & 4..180 char intro
ALTER TABLE public.campus_icebreaker_requests
  DROP CONSTRAINT IF EXISTS campus_icebreaker_requests_purpose_tag_check;

ALTER TABLE public.campus_icebreaker_requests
  ADD CONSTRAINT campus_icebreaker_requests_purpose_tag_check CHECK (
    purpose_tag IN (
      '学食・ランチ',
      '空きコマカフェ',
      '試験・レポート',
      '就活・ES相談',
      '趣味・サークル',
      '🍚 学食・ランチ',
      '☕ 空きコマカフェ',
      '📚 試験・レポート',
      '💼 就活・ES相談',
      '🎯 趣味・サークル'
    )
  );

ALTER TABLE public.campus_icebreaker_requests
  DROP CONSTRAINT IF EXISTS campus_icebreaker_requests_intro_message_check;

ALTER TABLE public.campus_icebreaker_requests
  ADD CONSTRAINT campus_icebreaker_requests_intro_message_check CHECK (char_length(intro_message) BETWEEN 4 AND 180);
