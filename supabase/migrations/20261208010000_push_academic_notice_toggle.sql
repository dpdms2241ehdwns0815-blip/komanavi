-- Unified toggle for university academic notice push & local alert banners
ALTER TABLE public.push_tokens
  ADD COLUMN IF NOT EXISTS academic_notice_enabled boolean NOT NULL DEFAULT true;
