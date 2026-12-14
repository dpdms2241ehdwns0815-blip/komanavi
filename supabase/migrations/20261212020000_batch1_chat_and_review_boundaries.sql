BEGIN;

-- Membership writes use narrow definer RPCs; ordinary users can only update read time.
DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'chat_members' AND cmd IN ('ALL', 'INSERT', 'UPDATE', 'DELETE')
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.chat_members', p.policyname); END LOOP;
END $$;
REVOKE INSERT, UPDATE, DELETE ON public.chat_members FROM PUBLIC, anon, authenticated;
GRANT UPDATE (last_read_at), DELETE ON public.chat_members TO authenticated;
CREATE POLICY chat_members_read_time ON public.chat_members FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY chat_members_leave ON public.chat_members FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE TABLE IF NOT EXISTS public.chat_invitations (
  room_id uuid NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invited_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);
ALTER TABLE public.chat_invitations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_invitations_recipient ON public.chat_invitations;
CREATE POLICY chat_invitations_recipient ON public.chat_invitations FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
GRANT SELECT ON public.chat_invitations TO authenticated;
DROP POLICY IF EXISTS chat_invitations_decline ON public.chat_invitations;
CREATE POLICY chat_invitations_decline ON public.chat_invitations FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
GRANT DELETE ON public.chat_invitations TO authenticated;

CREATE OR REPLACE FUNCTION public.list_my_chat_invitations()
RETURNS TABLE(room_id uuid, title text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.room_id, r.title, i.created_at FROM public.chat_invitations i
    JOIN public.chat_rooms r ON r.id = i.room_id
    WHERE i.user_id = auth.uid() AND r.university_id = public.current_user_university()
    ORDER BY i.created_at DESC LIMIT 100;
$$;
REVOKE ALL ON FUNCTION public.list_my_chat_invitations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_chat_invitations() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_chat_room_secure(p_room_id uuid, p_university_id text, p_room_type text, p_title text, p_circle_badge text DEFAULT 'none')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR p_university_id IS DISTINCT FROM public.current_user_university()
    OR p_room_type NOT IN ('dm', 'circle') THEN RAISE EXCEPTION 'CHAT_CREATE_FORBIDDEN'; END IF;
  INSERT INTO public.chat_rooms(id, university_id, room_type, title, circle_badge)
    VALUES(p_room_id, p_university_id, p_room_type, left(p_title, 48), p_circle_badge);
  INSERT INTO public.chat_members(room_id, user_id, role) VALUES(p_room_id, v_uid, 'owner');
  RETURN p_room_id;
END $$;

CREATE OR REPLACE FUNCTION public.invite_chat_members_secure(p_room_id uuid, p_user_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uni text;
BEGIN
  SELECT r.university_id INTO v_uni FROM public.chat_rooms r
    JOIN public.chat_members m ON m.room_id = r.id
    WHERE r.id = p_room_id AND m.user_id = auth.uid() AND m.role IN ('owner', 'admin');
  IF v_uni IS NULL OR v_uni IS DISTINCT FROM public.current_user_university() THEN RAISE EXCEPTION 'CHAT_INVITE_FORBIDDEN'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_user_ids) AS ids(id)
    LEFT JOIN public.users u ON u.id = ids.id WHERE u.university_id IS DISTINCT FROM v_uni)
    THEN RAISE EXCEPTION 'CHAT_INVITE_UNIVERSITY_MISMATCH'; END IF;
  INSERT INTO public.chat_invitations(room_id, user_id, invited_by)
    SELECT p_room_id, u.id, auth.uid() FROM public.users u
    WHERE u.id = ANY(p_user_ids) AND u.id <> auth.uid()
      AND NOT EXISTS (SELECT 1 FROM public.chat_members m WHERE m.room_id = p_room_id AND m.user_id = u.id)
    ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.accept_chat_invitation(p_room_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'CHAT_JOIN_FORBIDDEN'; END IF;
  PERFORM 1 FROM public.chat_invitations i JOIN public.chat_rooms r ON r.id = i.room_id
    WHERE i.room_id = p_room_id AND i.user_id = v_uid
      AND r.university_id = public.current_user_university() FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'CHAT_INVITATION_REQUIRED'; END IF;
  INSERT INTO public.chat_members(room_id, user_id, role) VALUES(p_room_id, v_uid, 'member') ON CONFLICT DO NOTHING;
  DELETE FROM public.chat_invitations WHERE room_id = p_room_id AND user_id = v_uid;
END $$;

REVOKE ALL ON FUNCTION public.create_chat_room_secure(uuid,text,text,text,text), public.invite_chat_members_secure(uuid,uuid[]), public.accept_chat_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_chat_room_secure(uuid,text,text,text,text), public.invite_chat_members_secure(uuid,uuid[]), public.accept_chat_invitation(uuid) TO authenticated;

-- Direct base-table reads expose only one's own reviews, including Realtime.
DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'course_reviews' AND cmd IN ('ALL', 'SELECT')
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON public.course_reviews', p.policyname); END LOOP;
END $$;
DROP POLICY IF EXISTS course_reviews_own_read ON public.course_reviews;
CREATE POLICY course_reviews_own_read ON public.course_reviews FOR SELECT TO authenticated USING (author_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS course_reviews_own_delete ON public.course_reviews;
CREATE POLICY course_reviews_own_delete ON public.course_reviews FOR DELETE TO authenticated USING (author_id = (SELECT auth.uid()));
CREATE OR REPLACE FUNCTION public.list_public_course_reviews(p_course_ids uuid[])
RETURNS TABLE(id uuid, course_id uuid, overall_rating smallint, easiness_rating smallint,
  fulfillment_rating smallint, workload_rating smallint, attendance_policy text,
  exam_format text, key_topics text, comment text, created_at timestamptz, is_mine boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.id, r.course_id, r.overall_rating, r.easiness_rating, r.fulfillment_rating,
    r.workload_rating, r.attendance_policy, r.exam_format, r.key_topics, r.comment, r.created_at,
    r.author_id = auth.uid() FROM public.course_reviews r
    WHERE auth.uid() IS NOT NULL AND r.course_id = ANY(p_course_ids)
      AND r.university_id = public.current_user_university()
    ORDER BY r.created_at DESC LIMIT 100;
$$;
REVOKE ALL ON FUNCTION public.list_public_course_reviews(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_public_course_reviews(uuid[]) TO authenticated;

-- Persist the declared contract so confirm can compare it with R2, independently of the client.
ALTER TABLE public.media_assets ADD COLUMN IF NOT EXISTS content_type text;
ALTER TABLE public.media_assets ADD COLUMN IF NOT EXISTS thumb_content_type text;
ALTER TABLE public.media_assets ADD COLUMN IF NOT EXISTS thumb_bytes integer;

COMMIT;
