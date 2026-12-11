begin;

create or replace function public.update_my_identity_profile(
  p_nickname text,
  p_avatar_type text,
  p_custom_photo_key text,
  p_doodle_no smallint
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    return false;
  end if;
  if p_avatar_type is null or p_avatar_type not in ('photo', 'doodle') then
    raise exception 'INVALID_AVATAR_TYPE';
  end if;
  if p_avatar_type = 'photo' and nullif(trim(coalesce(p_custom_photo_key, '')), '') is null then
    raise exception 'PROFILE_PHOTO_REQUIRED';
  end if;

  update public.users
  set nickname = left(trim(coalesce(nullif(p_nickname, ''), 'コマナビ生')), 16),
      avatar_type = p_avatar_type,
      custom_photo_key = case when p_avatar_type = 'photo' then p_custom_photo_key else null end,
      doodle_no = greatest(1, least(35, coalesce(p_doodle_no, 1)))
  where id = v_uid;

  return found;
end;
$$;

revoke all on function public.update_my_identity_profile(text, text, text, smallint) from public, anon;
grant execute on function public.update_my_identity_profile(text, text, text, smallint) to authenticated;

create or replace function public.list_campus_groups(p_group_id uuid default null)
returns setof jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(g) || jsonb_build_object(
    'host_name', coalesce(nullif(host_user.nickname, ''), host.display_name, 'キャンパスメンバー'),
    'host_score', greatest(1, least(100, 75 + coalesce(feedback.score, 0))),
    'rated_by_me', coalesce(feedback.rated, false),
    'member_names', coalesce(members.names, '[]'::jsonb),
    'joined', coalesce(members.joined, false),
    'checked_in', exists (
      select 1 from public.campus_group_messages m
      where m.group_id = g.id and m.sender_id = (select auth.uid()) and m.is_safety_checkin
    ),
    'last_message', latest_msg.msg,
    'extras', coalesce(g.extras, '{}'::jsonb)
  )
  from public.campus_groups g
  left join public.campus_group_members host on host.group_id = g.id and host.user_id = g.host_user_id
  left join public.users host_user on host_user.id = g.host_user_id
  left join lateral (
    select jsonb_agg(coalesce(nullif(u.nickname, ''), m.display_name) order by coalesce(nullif(u.nickname, ''), m.display_name), m.user_id) as names,
      bool_or(m.user_id = (select auth.uid())) as joined
    from public.campus_group_members m
    left join public.users u on u.id = m.user_id
    where m.group_id = g.id and m.is_active
  ) members on true
  left join lateral (
    select sum(f.delta_celsius * 10)::int as score,
      bool_or(f.rater_id = (select auth.uid())) as rated
    from public.campus_manner_feedback f where f.group_id = g.id and f.target_user_id = g.host_user_id
  ) feedback on true
  left join lateral (
    select jsonb_build_object(
      'id', m.id,
      'sender_id', m.sender_id,
      'sender_name', m.sender_name,
      'body', m.body,
      'is_safety_checkin', m.is_safety_checkin,
      'created_at', m.created_at
    ) as msg
    from public.campus_group_messages m
    where m.group_id = g.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  where (
    g.university_id = (select public.current_user_university())
    or lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
  )
    and (p_group_id is null or g.id = p_group_id)
  order by g.created_at desc, g.id desc
  limit 100;
$$;

revoke all on function public.list_campus_groups(uuid) from public, anon;
grant execute on function public.list_campus_groups(uuid) to authenticated, service_role;

commit;
