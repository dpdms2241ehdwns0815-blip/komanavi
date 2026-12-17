-- Permanently remove soft-deleted "ザー野球部" (7ad6fe47-85b0-4554-acd5-27cb74f3d8c8)
-- and ensure list_campus_groups never returns groups flagged with deletedOverride = true.

begin;

delete from public.message_reactions
where thread_id = '7ad6fe47-85b0-4554-acd5-27cb74f3d8c8'
   or thread_id in (
     select g.id::text
     from public.campus_groups g
     where coalesce((g.extras->>'deletedOverride')::boolean, false) = true
   );

delete from public.campus_groups
where id = '7ad6fe47-85b0-4554-acd5-27cb74f3d8c8'
   or coalesce((extras->>'deletedOverride')::boolean, false) = true;

create or replace function public.list_campus_groups(p_group_id uuid default null)
returns setof jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(g) || jsonb_build_object(
    'host_name', coalesce(nullif(host_user.nickname, ''), host.display_name, 'キャンパスメンバー'),
    'host_doodle_no', coalesce(host_user.doodle_no, 1),
    'host_avatar_url', coalesce(
      nullif(host_user.custom_photo_key, ''),
      case
        when jsonb_typeof(host_kp.photos) = 'array' then nullif(host_kp.photos->0->>'customUrl', '')
        else null
      end
    ),
    'host_score', greatest(1, least(100, 75 + coalesce(feedback.score, 0))),
    'rated_by_me', coalesce(feedback.rated, false),
    'member_names', coalesce(members.names, '[]'::jsonb),
    'member_profiles', coalesce(members.profiles, '[]'::jsonb),
    'joined', coalesce(members.joined, false),
    'checked_in', exists (
      select 1 from public.campus_group_messages m
      where m.group_id = g.id and m.sender_id = (select auth.uid()) and m.is_safety_checkin
    ),
    'last_message', case
      when coalesce(members.joined, false)
        or lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
        or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
      then latest_msg.msg
      else null
    end,
    'extras', coalesce(g.extras, '{}'::jsonb) - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
  )
  from public.campus_groups g
  left join public.campus_group_members host on host.group_id = g.id and host.user_id = g.host_user_id
  left join public.users host_user on host_user.id = g.host_user_id
  left join public.komatomo_profiles host_kp on host_kp.user_id = g.host_user_id
  left join lateral (
    select
      jsonb_agg(
        coalesce(nullif(u.nickname, ''), m.display_name)
        order by (m.user_id = g.host_user_id) desc, coalesce(nullif(u.nickname, ''), m.display_name), m.user_id
      ) as names,
      jsonb_agg(
        jsonb_build_object(
          'id', m.user_id,
          'name', coalesce(nullif(u.nickname, ''), m.display_name, 'メンバー'),
          'faculty', coalesce(nullif(u.faculty, ''), ''),
          'grade', coalesce(nullif(u.grade, ''), ''),
          'doodle_no', coalesce(u.doodle_no, 1),
          'avatar_url', coalesce(
            nullif(u.custom_photo_key, ''),
            case
              when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
              else null
            end
          ),
          'role', case
            when m.user_id = g.host_user_id then 'manager'
            else coalesce(
              (
                select em->>'role'
                from jsonb_array_elements(
                  case when jsonb_typeof(g.extras->'members') = 'array' then g.extras->'members' else '[]'::jsonb end
                ) em
                where (
                  em->>'id' = m.user_id::text
                  or nullif(trim(coalesce(em->>'name', '')), '') = coalesce(nullif(u.nickname, ''), m.display_name)
                )
                  and em->>'role' in ('manager', 'sub_manager', 'member')
                limit 1
              ),
              'member'
            )
          end
        )
        order by (m.user_id = g.host_user_id) desc, coalesce(nullif(u.nickname, ''), m.display_name), m.user_id
      ) as profiles,
      bool_or(m.user_id = (select auth.uid())) as joined
    from public.campus_group_members m
    left join public.users u on u.id = m.user_id
    left join public.komatomo_profiles kp on kp.user_id = m.user_id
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
      'sender_name', coalesce(nullif(su.nickname, ''), m.sender_name, 'メンバー'),
      'sender_doodle_no', coalesce(su.doodle_no, 1),
      'sender_avatar_url', coalesce(
        nullif(su.custom_photo_key, ''),
        case
          when jsonb_typeof(skp.photos) = 'array' then nullif(skp.photos->0->>'customUrl', '')
          else null
        end
      ),
      'body', m.body,
      'is_safety_checkin', m.is_safety_checkin,
      'created_at', m.created_at
    ) as msg
    from public.campus_group_messages m
    left join public.users su on su.id = m.sender_id
    left join public.komatomo_profiles skp on skp.user_id = m.sender_id
    where m.group_id = g.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  where (
    g.university_id = (select public.current_user_university())
    or lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
    or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
  )
    and coalesce((g.extras->>'deletedOverride')::boolean, false) = false
    and (
      not g.is_blinded
      or lower(coalesce((select auth.jwt())->>'email', '')) = 'wootama0@protonmail.ch'
      or coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin'
    )
    and (p_group_id is null or g.id = p_group_id)
  order by g.created_at desc, g.id desc
  limit 100;
$$;

revoke all on function public.list_campus_groups(uuid) from public, anon;
grant execute on function public.list_campus_groups(uuid) to authenticated, service_role;

commit;
