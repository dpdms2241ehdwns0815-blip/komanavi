-- =============================================================================
-- KomaNavi 2026-12-15: Support permanent group deletion in mutate_campus_group
-- =============================================================================

begin;

create or replace function public.mutate_campus_group(
  p_action text,
  p_group_id uuid,
  p_input jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := (select auth.uid());
  v_is_master boolean := coalesce((select auth.jwt())->'app_metadata'->>'role', '') = 'admin';
  v_uni text := public.current_user_university();
  v_name text;
  v_gender text;
  v_host_gender text;
  v_group public.campus_groups;
  v_delta numeric;
  v_body text;
  v_cover text;
  v_is_member boolean;
  v_is_persistent boolean := false;
  v_is_expired boolean := false;
begin
  if v_user is null or (not v_is_master and v_uni is null) then
    raise exception 'GROUP_AUTH_REQUIRED';
  end if;
  select coalesce(nullif(nickname, ''), 'キャンパスメンバー') into v_name from public.users where id = v_user;
  v_uni := coalesce(v_uni, 'ritsumei');

  if p_action = 'create' then
    if not v_is_master and p_input->>'gender_policy' = 'same_gender' and not exists (
      select 1 from public.komatomo_profiles where user_id = v_user and gender in ('男性', '女性')
    ) then
      raise exception 'GROUP_GENDER_REQUIRED';
    end if;
    v_cover := nullif(trim(coalesce(p_input->>'cover_image_url', '')), '');
    if v_cover is not null and (char_length(v_cover) > 1000 or v_cover !~* '^https?://') then
      raise exception 'GROUP_INVALID_COVER';
    end if;

    v_is_persistent := coalesce(
      case when p_input ? 'is_persistent' then (p_input->>'is_persistent')::boolean else null end,
      case when p_input ? 'isPersistentClub' then (p_input->>'isPersistentClub')::boolean else null end,
      case when p_input ? 'auto_archive_hours' then ((p_input->>'auto_archive_hours')::integer = 0) else null end,
      (p_input->>'category') in ('趣味・サークル', 'スポーツ・運動', '留学・語学', 'プログラミング・制作', 'ゲーム・エンタメ', '音楽・アート')
    );

    insert into public.campus_groups
      (id, university_id, host_user_id, category, title, description, campus_spot, schedule_label,
       gender_policy, min_members, max_members, auto_archive_at, is_persistent, cover_image_url)
    values (
      p_group_id,
      v_uni,
      v_user,
      p_input->>'category',
      trim(p_input->>'title'),
      trim(p_input->>'description'),
      left(p_input->>'campus_spot', 100),
      left(p_input->>'schedule_label', 100),
      p_input->>'gender_policy',
      case when p_input->>'gender_policy' = 'same_gender' then 2 else 3 end,
      (p_input->>'max_members')::int,
      case when v_is_persistent then now() + interval '10 years' else now() + interval '48 hours' end,
      v_is_persistent,
      v_cover
    )
    on conflict (id) do nothing;
  end if;

  select * into v_group from public.campus_groups
  where id = p_group_id and (university_id = v_uni or v_is_master) for update;
  if not found or (p_action = 'create' and v_group.host_user_id <> v_user and not v_is_master) then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  v_is_expired := v_group.is_archived or (
    not coalesce(v_group.is_persistent, false)
    and coalesce((v_group.extras->>'isPersistentClub')::boolean, false) = false
    and v_group.category not in ('趣味・サークル', 'スポーツ・運動', '留学・語学', 'プログラミング・制作', 'ゲーム・エンタメ', '音楽・アート')
    and v_group.auto_archive_at <= now()
  );

  if p_action = 'update_cover' then
    if v_group.host_user_id <> v_user and not v_is_master then raise exception 'GROUP_HOST_ONLY'; end if;
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    v_cover := nullif(trim(coalesce(p_input->>'cover_image_url', '')), '');
    if v_cover is not null and (char_length(v_cover) > 1000 or v_cover !~* '^https?://') then
      raise exception 'GROUP_INVALID_COVER';
    end if;
    update public.campus_groups set cover_image_url = v_cover where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'archive' then
    if v_group.host_user_id <> v_user and not v_is_master then raise exception 'GROUP_HOST_ONLY'; end if;
    update public.campus_groups set is_archived = true where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'delete' then
    if v_group.host_user_id <> v_user and not v_is_master then raise exception 'GROUP_HOST_ONLY'; end if;
    delete from public.campus_groups where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'update_extras' then
    v_is_member := exists (
      select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active
    );
    if not v_is_master and v_group.host_user_id <> v_user and not v_is_member then
      if not (p_input ? 'pendingRequests' and (p_input - 'pendingRequests') = '{}'::jsonb) then
        raise exception 'GROUP_JOIN_REQUIRED';
      end if;
    end if;
    update public.campus_groups
    set extras = coalesce(extras, '{}'::jsonb) || coalesce(p_input, '{}'::jsonb),
        is_persistent = case
          when p_input ? 'isPersistentClub' then coalesce((p_input->>'isPersistentClub')::boolean, false)
          when p_input ? 'is_persistent' then coalesce((p_input->>'is_persistent')::boolean, false)
          else is_persistent
        end,
        auto_archive_at = case
          when (p_input ? 'isPersistentClub' and coalesce((p_input->>'isPersistentClub')::boolean, false))
            or (p_input ? 'is_persistent' and coalesce((p_input->>'is_persistent')::boolean, false))
            then greatest(auto_archive_at, now() + interval '10 years')
          else auto_archive_at
        end
    where id = p_group_id;
    return p_group_id;
  end if;

  if p_action = 'leave' then
    update public.campus_group_members set is_active = false where group_id = p_group_id and user_id = v_user;
    return p_group_id;
  end if;

  if p_action in ('create', 'join') then
    if exists (select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active) then
      return p_group_id;
    end if;
    if not v_is_master then
      if v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
      if v_group.gender_policy = 'same_gender' then
        select gender into v_gender from public.komatomo_profiles where user_id = v_user;
        select gender into v_host_gender from public.komatomo_profiles where user_id = v_group.host_user_id;
        if v_gender is null or v_gender not in ('男性', '女性') then raise exception 'GROUP_GENDER_REQUIRED'; end if;
        if v_gender is distinct from v_host_gender then raise exception 'GROUP_JOIN_FORBIDDEN'; end if;
      end if;
      if v_group.max_members > 0 and (
        select count(*) from public.campus_group_members where group_id = p_group_id and is_active
      ) >= v_group.max_members then raise exception 'GROUP_FULL'; end if;
    end if;
    insert into public.campus_group_members (group_id, user_id, display_name)
    values (p_group_id, v_user, v_name)
    on conflict (group_id, user_id) do update set is_active = true, display_name = excluded.display_name;
    return p_group_id;
  end if;

  if not v_is_master and not exists (
    select 1 from public.campus_group_members where group_id = p_group_id and user_id = v_user and is_active
  ) then
    raise exception 'GROUP_JOIN_REQUIRED';
  end if;

  if p_action = 'rate' then
    if not v_is_master and v_group.host_user_id = v_user then raise exception 'GROUP_SELF_RATING'; end if;
    v_delta := case p_input->>'feedback_code' when 'punctual' then 0.3 when 'friendly' then 0.2
      when 'focused' then 0.4 when 'noshow' then -1.5 end;
    if v_delta is null then raise exception 'GROUP_INVALID_FEEDBACK'; end if;
    insert into public.campus_manner_feedback (group_id, rater_id, target_user_id, feedback_code, delta_celsius)
    values (p_group_id, v_user, v_group.host_user_id, p_input->>'feedback_code', v_delta)
    on conflict (group_id, rater_id, target_user_id) do nothing;
  elsif p_action in ('send', 'check_in') then
    if not v_is_master and v_is_expired then raise exception 'GROUP_ARCHIVED'; end if;
    if p_action = 'check_in' and exists (
      select 1 from public.campus_group_messages where group_id = p_group_id and sender_id = v_user and is_safety_checkin
    ) then return p_group_id; end if;
    v_body := case when p_action = 'check_in' then v_name || 'さんが無事合流チェックインを完了しました。'
      else trim(p_input->>'body') end;
    insert into public.campus_group_messages (id, group_id, sender_id, sender_name, body, is_safety_checkin)
    values ((p_input->>'message_id')::uuid, p_group_id, v_user, v_name, v_body, p_action = 'check_in')
    on conflict (id) do nothing;
  else
    raise exception 'GROUP_INVALID_ACTION';
  end if;
  return p_group_id;
end;
$$;

revoke all on function public.mutate_campus_group(text, uuid, jsonb) from public, anon;
grant execute on function public.mutate_campus_group(text, uuid, jsonb) to authenticated, service_role;

commit;
