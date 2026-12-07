-- Raise App Default Gemini API per-user daily quota from 5 to 10 calls/day
-- Shared across timetable-ocr-import, parse-timetable, and course-ai-tips.

create or replace function public.consume_ai_daily_quota(
  p_user_key text,
  p_feature text default 'general',
  p_daily_limit integer default 10
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_today date := (timezone('Asia/Tokyo', now()))::date;
  v_current integer := 0;
begin
  insert into public.ai_daily_usage (user_key, usage_date, call_count, last_feature, updated_at)
  values (p_user_key, v_today, 0, p_feature, now())
  on conflict (user_key, usage_date) do nothing;

  select call_count into v_current
  from public.ai_daily_usage
  where user_key = p_user_key and usage_date = v_today
  for update;

  if v_current >= p_daily_limit then
    return jsonb_build_object(
      'allowed', false,
      'used', v_current,
      'remaining', 0,
      'limit', p_daily_limit
    );
  end if;

  update public.ai_daily_usage
  set call_count = call_count + 1,
      last_feature = p_feature,
      updated_at = now()
  where user_key = p_user_key and usage_date = v_today;

  return jsonb_build_object(
    'allowed', true,
    'used', v_current + 1,
    'remaining', greatest(0, p_daily_limit - (v_current + 1)),
    'limit', p_daily_limit
  );
end;
$$;

revoke all on function public.consume_ai_daily_quota(text, text, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_daily_quota(text, text, integer) to service_role;
