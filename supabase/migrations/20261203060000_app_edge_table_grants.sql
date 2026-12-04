-- =============================================================================
-- KomaNavi 20261203 Table Privileges (Non-destructive GRANTs)
-- Ensures Workers (service_role) and signed-in app users (authenticated)
-- hold explicit table grants on tables introduced in 20261203* migrations,
-- while enforcing RLS and keeping email_suppressions service_role-only.
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

grant all privileges on table
  public.course_exam_signals,
  public.media_assets,
  public.security_audit_logs,
  public.email_suppressions,
  public.campus_groups,
  public.campus_group_messages,
  public.campus_feed_posts,
  public.campus_icebreaker_requests,
  public.campus_manner_feedback
  to service_role;

grant select, insert, update, delete on table
  public.course_exam_signals,
  public.media_assets,
  public.campus_groups,
  public.campus_group_messages,
  public.campus_feed_posts,
  public.campus_icebreaker_requests,
  public.campus_manner_feedback
  to authenticated;

grant select on table
  public.security_audit_logs
  to authenticated;

revoke all on table public.email_suppressions from public, anon, authenticated;
