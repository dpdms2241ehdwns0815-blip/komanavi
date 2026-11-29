-- =============================================================================
-- コマナビ (KomaNavi) — Periodic Copyright-Safe AI Syllabus & Tips Crawler
-- Enables pg_cron + pg_net scheduled refresh (daily 03:00 JST / 18:00 UTC)
-- Replace <PROJECT_REF> and <SERVICE_ROLE_OR_CRON_TOKEN> before running.
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'komanavi-daily-syllabus-ai-sync',
  '0 18 * * *',
  $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/crawl-syllabus-tips',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <SERVICE_ROLE_OR_CRON_TOKEN>'
    ),
    body := '{"batchMode": true, "limit": 20}'::jsonb
  );
  $$
);
