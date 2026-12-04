-- =============================================================================
-- KomaNavi Phase A5 Migration: Amazon SES Bounce Suppression + 3+ Campus Groups,
-- Instagram-Style Campus Feed, 1-Shot Icebreaker Requests & Manner Feedback
-- =============================================================================
-- NOTE: Non-destructive & fully idempotent (`IF NOT EXISTS`). Do NOT push directly.

-- 1) Amazon SES Hard Bounce & Complaint Suppression List (service_role only)
CREATE TABLE IF NOT EXISTS public.email_suppressions (
  email_sha256 TEXT PRIMARY KEY,
  reason TEXT NOT NULL CHECK (reason IN ('hard_bounce', 'complaint')),
  sub_type TEXT NOT NULL DEFAULT 'General',
  diagnostic_code TEXT,
  ses_message_id TEXT,
  suppressed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;

-- No public/authenticated read or write policies: strictly accessed via service_role Edge Functions/Workers.

-- 2) Daangn-Style 3+ Campus Groups & Open Chat (DB-enforced 3+ mixed-gender invariant)
CREATE TABLE IF NOT EXISTS public.campus_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id TEXT NOT NULL,
  host_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('勉強・試験', '就活・ゼミ', 'ごはん・カフェ', '趣味・サークル', '空きコマ')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 4 AND 48),
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 8 AND 260),
  campus_spot TEXT NOT NULL DEFAULT 'キャンパス内',
  schedule_label TEXT NOT NULL DEFAULT '日程相談',
  gender_policy TEXT NOT NULL CHECK (gender_policy IN ('mixed_3plus', 'same_gender')),
  min_members INT NOT NULL DEFAULT 3,
  max_members INT NOT NULL DEFAULT 6 CHECK (max_members BETWEEN 2 AND 20),
  auto_archive_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT campus_groups_mixed_min_3 CHECK (
    gender_policy <> 'mixed_3plus' OR (min_members >= 3 AND max_members >= 3)
  )
);

CREATE INDEX IF NOT EXISTS idx_campus_groups_uni_active
  ON public.campus_groups (university_id, is_archived, created_at DESC);

ALTER TABLE public.campus_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_groups_select_same_uni" ON public.campus_groups;
CREATE POLICY "campus_groups_select_same_uni" ON public.campus_groups
  FOR SELECT TO authenticated
  USING (university_id = public.current_user_university());

DROP POLICY IF EXISTS "campus_groups_insert_self_uni" ON public.campus_groups;
CREATE POLICY "campus_groups_insert_self_uni" ON public.campus_groups
  FOR INSERT TO authenticated
  WITH CHECK (
    host_user_id = (SELECT auth.uid())
    AND university_id = public.current_user_university()
  );

-- 3) Campus Group Open Chat Messages
CREATE TABLE IF NOT EXISTS public.campus_group_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.campus_groups(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  is_safety_checkin BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campus_group_messages_group_time
  ON public.campus_group_messages (group_id, created_at ASC);

ALTER TABLE public.campus_group_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_group_messages_select_same_uni" ON public.campus_group_messages;
CREATE POLICY "campus_group_messages_select_same_uni" ON public.campus_group_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campus_groups g
      WHERE g.id = group_id AND g.university_id = public.current_user_university()
    )
  );

DROP POLICY IF EXISTS "campus_group_messages_insert_open" ON public.campus_group_messages;
CREATE POLICY "campus_group_messages_insert_open" ON public.campus_group_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.campus_groups g
      WHERE g.id = group_id
        AND g.university_id = public.current_user_university()
        AND g.is_archived = false
        AND g.auto_archive_at > now()
    )
  );

-- 4) Instagram-Style Campus Feed Posts
CREATE TABLE IF NOT EXISTS public.campus_feed_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id TEXT NOT NULL,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('日常・写真', '勉強・ゼミ', '就活・資格', 'サークル・広報', '今すぐ募集（3名〜）')),
  caption TEXT NOT NULL CHECK (char_length(caption) BETWEEN 4 AND 400),
  photo_url TEXT,
  spot_label TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  is_blinded BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campus_feed_posts_uni_time
  ON public.campus_feed_posts (university_id, created_at DESC)
  WHERE is_blinded = false;

ALTER TABLE public.campus_feed_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_feed_posts_select_same_uni" ON public.campus_feed_posts;
CREATE POLICY "campus_feed_posts_select_same_uni" ON public.campus_feed_posts
  FOR SELECT TO authenticated
  USING (university_id = public.current_user_university() AND is_blinded = false);

DROP POLICY IF EXISTS "campus_feed_posts_insert_self" ON public.campus_feed_posts;
CREATE POLICY "campus_feed_posts_insert_self" ON public.campus_feed_posts
  FOR INSERT TO authenticated
  WITH CHECK (author_id = (SELECT auth.uid()) AND university_id = public.current_user_university());

-- 5) Purpose-Tagged 1-Shot Icebreaker Requests (DB-enforced 1 pending per pair)
CREATE TABLE IF NOT EXISTS public.campus_icebreaker_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id TEXT NOT NULL,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purpose_tag TEXT NOT NULL CHECK (purpose_tag IN ('🍚 学食・ランチ', '☕ 空きコマカフェ', '📚 試験・レポート', '💼 就活・ES相談', '🎯 趣味・サークル')),
  intro_message TEXT NOT NULL CHECK (char_length(intro_message) BETWEEN 6 AND 180),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT campus_icebreaker_not_self CHECK (sender_id <> recipient_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_campus_icebreaker_one_pending
  ON public.campus_icebreaker_requests (sender_id, recipient_id)
  WHERE status = 'pending';

ALTER TABLE public.campus_icebreaker_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_icebreaker_select_participant" ON public.campus_icebreaker_requests;
CREATE POLICY "campus_icebreaker_select_participant" ON public.campus_icebreaker_requests
  FOR SELECT TO authenticated
  USING (sender_id = (SELECT auth.uid()) OR recipient_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "campus_icebreaker_insert_sender" ON public.campus_icebreaker_requests;
CREATE POLICY "campus_icebreaker_insert_sender" ON public.campus_icebreaker_requests
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = (SELECT auth.uid()) AND university_id = public.current_user_university());

DROP POLICY IF EXISTS "campus_icebreaker_update_recipient" ON public.campus_icebreaker_requests;
CREATE POLICY "campus_icebreaker_update_recipient" ON public.campus_icebreaker_requests
  FOR UPDATE TO authenticated
  USING (recipient_id = (SELECT auth.uid()))
  WITH CHECK (recipient_id = (SELECT auth.uid()));

-- 6) Anonymous 1-Tap Campus Manner Temperature Feedback (36.5°C+ System)
CREATE TABLE IF NOT EXISTS public.campus_manner_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.campus_groups(id) ON DELETE CASCADE,
  rater_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feedback_code TEXT NOT NULL CHECK (feedback_code IN ('punctual', 'friendly', 'focused', 'noshow')),
  delta_celsius NUMERIC(3,1) NOT NULL CHECK (delta_celsius BETWEEN -2.0 AND 1.0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_id, rater_id, target_user_id)
);

ALTER TABLE public.campus_manner_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campus_manner_feedback_insert_rater" ON public.campus_manner_feedback;
CREATE POLICY "campus_manner_feedback_insert_rater" ON public.campus_manner_feedback
  FOR INSERT TO authenticated
  WITH CHECK (rater_id = (SELECT auth.uid()) AND rater_id <> target_user_id);
