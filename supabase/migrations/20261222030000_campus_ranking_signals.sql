-- Keep legacy join dates unknown. Record new joins and reactivations for the rolling activity window.
alter table public.campus_group_members add column if not exists joined_at timestamptz;
alter table public.campus_group_members alter column joined_at set default now();

create or replace function public.set_campus_group_rejoin_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not old.is_active and new.is_active then
    new.joined_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists campus_group_rejoin_time on public.campus_group_members;
create trigger campus_group_rejoin_time
before update of is_active on public.campus_group_members
for each row execute function public.set_campus_group_rejoin_time();

-- Reuse the existing university and moderation scope. Expose aggregate counts only.
create or replace function public.list_campus_groups(p_group_id uuid default null)
returns setof jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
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
    'same_gender_eligible', coalesce(viewer.gender in ('男性', '女性') and viewer.gender = host_kp.gender, false),
    'recent_joins_24h', members.recent_joins,
    'recent_messages_24h', activity.recent_messages,
    'last_activity_at', greatest(g.created_at, members.last_join, latest_msg.created_at),
    'member_names', coalesce(members.names, '[]'::jsonb),
    'member_profiles', coalesce(members.profiles, '[]'::jsonb),
    'joined', coalesce(members.joined, false),
    'checked_in', exists (
      select 1 from public.campus_group_messages m
      where m.group_id = g.id and m.sender_id = (select auth.uid()) and m.is_safety_checkin
    ),
    'last_message', case
      when coalesce(members.joined, false)
        or public.is_privileged_member_account()
      then latest_msg.msg
      else null
    end,
    'extras', coalesce(g.extras, '{}'::jsonb) - 'joinedOverride' - 'deletedOverride' - 'myClubProfile'
  )
  from public.campus_groups g
  left join public.campus_group_members host on host.group_id = g.id and host.user_id = g.host_user_id
  left join public.users host_user on host_user.id = g.host_user_id
  left join public.komatomo_profiles host_kp on host_kp.user_id = g.host_user_id
  left join public.komatomo_profiles viewer on viewer.user_id = (select auth.uid())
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
      bool_or(m.user_id = (select auth.uid())) as joined,
      count(*) filter (where m.user_id <> g.host_user_id and m.joined_at >= now() - interval '24 hours')::int as recent_joins,
      max(m.joined_at) as last_join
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
    ) as msg, m.created_at
    from public.campus_group_messages m
    left join public.users su on su.id = m.sender_id
    left join public.komatomo_profiles skp on skp.user_id = m.sender_id
    where m.group_id = g.id
    order by m.created_at desc, m.id desc
    limit 1
  ) latest_msg on true
  left join lateral (
    select count(*)::int as recent_messages
    from public.campus_group_messages m
    where m.group_id = g.id
      and m.created_at >= now() - interval '24 hours'
      and not m.is_safety_checkin
  ) activity on true
  where (
    g.university_id = (select public.current_user_university())
    or public.is_privileged_member_account()
  )
    and coalesce((g.extras->>'deletedOverride')::boolean, false) = false
    and (
      not g.is_blinded
      or public.is_privileged_member_account()
    )
    and (p_group_id is null or g.id = p_group_id)
  order by g.created_at desc, g.id desc
  limit 100;
$$;

revoke all on function public.list_campus_groups(uuid) from public, anon;
grant execute on function public.list_campus_groups(uuid) to authenticated, service_role;

create or replace function public.list_campus_feed_posts(p_limit int default 60)
returns setof jsonb
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'university_id', p.university_id,
    'author_id', p.author_id,
    'author_name', coalesce(nullif(u.nickname, ''), '在学生'),
    'author_faculty', coalesce(nullif(u.faculty, ''), '在学生'),
    'author_year', coalesce(u.grade, ''),
    'author_doodle_no', coalesce(u.doodle_no, 1),
    'author_avatar_url', coalesce(
      nullif(u.custom_photo_key, ''),
      case
        when jsonb_typeof(kp.photos) = 'array' then nullif(kp.photos->0->>'customUrl', '')
        else null
      end
    ),
    'author_bio', coalesce(
      case when jsonb_typeof(kp.specs) = 'object' then nullif(kp.specs->>'bio', '') else null end,
      ''
    ),
    'category', p.category,
    'caption', p.caption,
    'photo_url', p.photo_url,
    'photo_urls', coalesce(p.photo_urls, '{}'::text[]),
    'filter_preset', coalesce(p.filter_preset, 'none'),
    'photo_scene', p.photo_scene,
    'spot_label', p.spot_label,
    'linked_group_id', p.linked_group_id,
    'linked_group_title', coalesce(g.title, p.linked_group_title),
    'tags', coalesce(p.tags, '{}'::text[]),
    'report_count', coalesce(p.report_count, 0),
    'like_count', (select count(*)::int from public.campus_feed_likes l where l.post_id = p.id),
    'liked_by_me', exists (
      select 1 from public.campus_feed_likes l where l.post_id = p.id and l.user_id = (select auth.uid())
    ),
    'bookmark_count', (select count(*)::int from public.campus_feed_bookmarks b where b.post_id = p.id),
    'bookmarked_by_me', exists (
      select 1 from public.campus_feed_bookmarks b where b.post_id = p.id and b.user_id = (select auth.uid())
    ),
    'created_at', p.created_at,
    'comments', coalesce(comments.list, '[]'::jsonb)
  )
  from public.campus_feed_posts p
  left join public.users u on u.id = p.author_id
  left join public.komatomo_profiles kp on kp.user_id = p.author_id
  left join public.campus_groups g on g.id = p.linked_group_id and g.university_id = p.university_id
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'author_id', c.author_id,
        'author_name', coalesce(nullif(cu.nickname, ''), c.author_name, '在学生'),
        'author_meta', c.author_meta,
        'author_doodle_no', coalesce(cu.doodle_no, 1),
        'author_avatar_url', coalesce(
          nullif(cu.custom_photo_key, ''),
          case
            when jsonb_typeof(ckp.photos) = 'array' then nullif(ckp.photos->0->>'customUrl', '')
            else null
          end
        ),
        'parent_comment_id', c.parent_comment_id,
        'reply_to_author_name', c.reply_to_author_name,
        'text', c.body,
        'created_at', c.created_at
      )
      order by c.created_at asc, c.id asc
    ) as list
    from public.campus_feed_comments c
    left join public.users cu on cu.id = c.author_id
    left join public.komatomo_profiles ckp on ckp.user_id = c.author_id
    where c.post_id = p.id
  ) comments on true
  where (
    p.university_id = (select public.current_user_university())
    or public.is_privileged_member_account()
  )
    and coalesce(p.is_blinded, false) = false
    and coalesce(p.report_count, 0) < 3
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = (select auth.uid()) and ub.blocked_user_id = p.author_id)
         or (ub.blocker_id = p.author_id and ub.blocked_user_id = (select auth.uid()))
    )
  order by p.created_at desc, p.id desc
  limit greatest(1, least(100, coalesce(p_limit, 60)));
$$;

revoke all on function public.list_campus_feed_posts(int) from public, anon;
grant execute on function public.list_campus_feed_posts(int) to authenticated, service_role;

-- Return board-level activity without returning the identities of anonymous participants.
create or replace function public.get_official_board_activity(p_university_id text)
returns table (board_name text, active_users integer)
language sql
stable
security definer
set search_path = ''
as $$
  with eligible_boards as (
    select b.id, b.name
    from public.boards b
    where (select auth.uid()) is not null
      and b.university_id = p_university_id
      and (p_university_id = (select public.current_user_university()) or (select public.is_privileged_member_account()))
      and b.is_official and not coalesce(b.is_minor, false)
  ), participants as (
    select b.id, p.author_id
    from eligible_boards b
    join public.posts p on p.board_id = b.id
    where p.created_at >= now() - interval '7 days'
      and not coalesce(p.is_official, false) and not coalesce(p.is_blinded, false) and coalesce(p.report_count, 0) < 3
    union all
    select b.id, c.author_id
    from eligible_boards b
    join public.posts p on p.board_id = b.id
    join public.post_comments c on c.post_id = p.id
    where c.created_at >= now() - interval '7 days'
      and not coalesce(p.is_official, false) and not coalesce(p.is_blinded, false) and coalesce(p.report_count, 0) < 3
  )
  select b.name::text, count(distinct p.author_id)::int
  from eligible_boards b
  left join participants p on p.id = b.id
  group by b.id, b.name;
$$;

revoke all on function public.get_official_board_activity(text) from public, anon;
grant execute on function public.get_official_board_activity(text) to authenticated;
