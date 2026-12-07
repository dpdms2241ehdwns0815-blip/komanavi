-- =============================================================================
-- KomaNavi 2026-12-07: Connect Campus Feed Posts, Comments, Reports &
-- Linked Campus Group Chats (`linked_group_id`) to Supabase
-- =============================================================================

-- 1) Extend public.campus_feed_posts columns & constraints cleanly
ALTER TABLE public.campus_feed_posts
  DROP CONSTRAINT IF EXISTS campus_feed_posts_category_check;

ALTER TABLE public.campus_feed_posts
  ADD CONSTRAINT campus_feed_posts_category_check CHECK (
    category IN (
      '日常・スナップ',
      'カフェ・学食',
      '勉強・ゼミ',
      '就活・資格',
      'サークル・趣味',
      '日常・写真',
      'サークル・広報',
      '今すぐ募集（3名〜）'
    )
  );

ALTER TABLE public.campus_feed_posts
  DROP CONSTRAINT IF EXISTS campus_feed_posts_caption_check;

ALTER TABLE public.campus_feed_posts
  ADD CONSTRAINT campus_feed_posts_caption_check CHECK (char_length(caption) BETWEEN 1 AND 500);

ALTER TABLE public.campus_feed_posts
  ADD COLUMN IF NOT EXISTS photo_urls TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS filter_preset TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS photo_scene TEXT,
  ADD COLUMN IF NOT EXISTS linked_group_id UUID REFERENCES public.campus_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_group_title TEXT,
  ADD COLUMN IF NOT EXISTS report_count INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_campus_feed_posts_linked_group
  ON public.campus_feed_posts (linked_group_id)
  WHERE linked_group_id IS NOT NULL;

DROP POLICY IF EXISTS "campus_feed_posts_delete_self" ON public.campus_feed_posts;
CREATE POLICY "campus_feed_posts_delete_self" ON public.campus_feed_posts
  FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()));

-- 2) Campus Feed Comments table
CREATE TABLE IF NOT EXISTS public.campus_feed_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.campus_feed_posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  author_meta TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campus_feed_comments_post_time
  ON public.campus_feed_comments (post_id, created_at ASC);

ALTER TABLE public.campus_feed_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_feed_comments_select_same_uni" ON public.campus_feed_comments;
CREATE POLICY "campus_feed_comments_select_same_uni" ON public.campus_feed_comments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campus_feed_posts p
      WHERE p.id = post_id
        AND p.university_id = (SELECT public.current_user_university())
        AND p.is_blinded = false
    )
  );

DROP POLICY IF EXISTS "campus_feed_comments_insert_self" ON public.campus_feed_comments;
CREATE POLICY "campus_feed_comments_insert_self" ON public.campus_feed_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.campus_feed_posts p
      WHERE p.id = post_id
        AND p.university_id = (SELECT public.current_user_university())
        AND p.is_blinded = false
    )
  );

DROP POLICY IF EXISTS "campus_feed_comments_delete_self" ON public.campus_feed_comments;
CREATE POLICY "campus_feed_comments_delete_self" ON public.campus_feed_comments
  FOR DELETE TO authenticated
  USING (author_id = (SELECT auth.uid()));

-- 3) Campus Feed Post Reports (deduped per user; >=3 blinds post)
CREATE TABLE IF NOT EXISTS public.campus_feed_reports (
  post_id UUID NOT NULL REFERENCES public.campus_feed_posts(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, reporter_id)
);

ALTER TABLE public.campus_feed_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_feed_reports_select_self" ON public.campus_feed_reports;
CREATE POLICY "campus_feed_reports_select_self" ON public.campus_feed_reports
  FOR SELECT TO authenticated
  USING (reporter_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "campus_feed_reports_insert_self" ON public.campus_feed_reports;
CREATE POLICY "campus_feed_reports_insert_self" ON public.campus_feed_reports
  FOR INSERT TO authenticated
  WITH CHECK (reporter_id = (SELECT auth.uid()));

-- 4) RPC: list_campus_feed_posts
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
  WHERE p.university_id = (SELECT public.current_user_university())
    AND p.is_blinded = false
    AND COALESCE(p.report_count, 0) < 3
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT greatest(1, least(100, COALESCE(p_limit, 60)));
$$;

-- 5) RPC: create_campus_feed_post
CREATE OR REPLACE FUNCTION public.create_campus_feed_post(p_input jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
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
  IF v_uid IS NULL OR v_uni IS NULL THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;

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
    WHERE g.id = v_linked_group_id AND g.university_id = v_uni;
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

-- 6) RPC: add_campus_feed_comment
CREATE OR REPLACE FUNCTION public.add_campus_feed_comment(p_post_id uuid, p_body text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uni text := public.current_user_university();
  v_body text := trim(COALESCE(p_body, ''));
  v_name text;
  v_faculty text;
  v_grade text;
  v_meta text;
  v_comment_id uuid;
  v_created_at timestamptz;
BEGIN
  IF v_uid IS NULL OR v_uni IS NULL THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 300 THEN
    RAISE EXCEPTION 'FEED_INVALID_COMMENT';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campus_feed_posts p
    WHERE p.id = p_post_id AND p.university_id = v_uni AND p.is_blinded = false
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

-- 7) RPC: delete_campus_feed_post
CREATE OR REPLACE FUNCTION public.delete_campus_feed_post(p_post_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_deleted uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  DELETE FROM public.campus_feed_posts
  WHERE id = p_post_id AND author_id = v_uid
  RETURNING id INTO v_deleted;
  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'FEED_POST_NOT_FOUND';
  END IF;
  RETURN v_deleted;
END;
$$;

-- 8) RPC: report_campus_feed_post
CREATE OR REPLACE FUNCTION public.report_campus_feed_post(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_uni text := public.current_user_university();
  v_count int;
  v_blinded boolean;
BEGIN
  IF v_uid IS NULL OR v_uni IS NULL THEN
    RAISE EXCEPTION 'FEED_AUTH_REQUIRED';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campus_feed_posts p
    WHERE p.id = p_post_id AND p.university_id = v_uni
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

GRANT ALL PRIVILEGES ON TABLE
  public.campus_feed_comments,
  public.campus_feed_reports
  TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.campus_feed_comments
  TO authenticated;

GRANT SELECT, INSERT ON TABLE
  public.campus_feed_reports
  TO authenticated;

REVOKE ALL ON FUNCTION
  public.list_campus_feed_posts(INT),
  public.create_campus_feed_post(jsonb),
  public.add_campus_feed_comment(uuid, text),
  public.delete_campus_feed_post(uuid),
  public.report_campus_feed_post(uuid)
  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.list_campus_feed_posts(INT),
  public.create_campus_feed_post(jsonb),
  public.add_campus_feed_comment(uuid, text),
  public.delete_campus_feed_post(uuid),
  public.report_campus_feed_post(uuid)
  TO authenticated;

DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['campus_feed_posts', 'campus_feed_comments'] LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END;
    END LOOP;
  END IF;
END $$;
