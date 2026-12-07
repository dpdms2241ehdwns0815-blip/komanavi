-- =============================================================================
-- KomaNavi 2026-12-07: Persist Remaining Client-Local Social & Study Data
--   1) koma_talk_request_statuses (KomaTomo incoming request accept/decline)
--   2) ai_tutor_notebooks (Course week summaries / predicted questions progress)
--   3) message_reactions (Per-user reaction state across DM & KomaTomo threads)
-- =============================================================================

-- 1) KomaTomo Incoming Request Decisions
CREATE TABLE IF NOT EXISTS public.koma_talk_request_statuses (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  peer_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('accepted', 'declined')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, peer_id)
);

ALTER TABLE public.koma_talk_request_statuses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "koma_req_statuses_self_all" ON public.koma_talk_request_statuses;
CREATE POLICY "koma_req_statuses_self_all" ON public.koma_talk_request_statuses
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 2) AI Tutor Notebooks (Course Study Records & Progress)
CREATE TABLE IF NOT EXISTS public.ai_tutor_notebooks (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_key TEXT NOT NULL,
  records JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_key)
);

ALTER TABLE public.ai_tutor_notebooks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_tutor_notebooks_self_all" ON public.ai_tutor_notebooks;
CREATE POLICY "ai_tutor_notebooks_self_all" ON public.ai_tutor_notebooks
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 3) Chat Message Reactions (per-user per-thread)
CREATE TABLE IF NOT EXISTS public.message_reactions (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, thread_id, message_id)
);

ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "message_reactions_self_all" ON public.message_reactions;
CREATE POLICY "message_reactions_self_all" ON public.message_reactions
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

GRANT ALL PRIVILEGES ON TABLE
  public.koma_talk_request_statuses,
  public.ai_tutor_notebooks,
  public.message_reactions
  TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.koma_talk_request_statuses,
  public.ai_tutor_notebooks,
  public.message_reactions
  TO authenticated;
