alter table public.user_blocks add column if not exists blocked_user_id uuid;

create or replace view public.v_komatomo_discovery
with (security_invoker = true)
as
select kp.user_id, kp.university_id, u.nickname, u.faculty, u.grade, u.doodle_no,
       kp.photos, kp.qa_answers, kp.tags,
       case when coalesce((kp.specs->>'showGender')::boolean, false)
            then kp.specs->>'gender' else null end as gender,
       coalesce((select array_agg(slot) from jsonb_array_elements_text(
         case when jsonb_typeof(kp.specs->'freeSlots') = 'array' then kp.specs->'freeSlots' else '[]'::jsonb end
       ) as slots(slot)), '{}'::text[]) as free_slots
from public.komatomo_profiles kp
join public.users u on u.id = kp.user_id
where kp.is_active = true
  and kp.university_id = public.current_user_university()
  and kp.user_id <> auth.uid()
  and jsonb_array_length(kp.photos) >= 1
  and not exists (
    select 1 from public.users me where me.id = auth.uid()
      and (kp.user_id = any(me.blocked_user_ids) or (u.faculty = me.faculty and u.grade = me.grade))
  )
  and not exists (
    select 1 from public.friendships f
    where f.user_a = least(auth.uid(), kp.user_id) and f.user_b = greatest(auth.uid(), kp.user_id)
      and f.status in ('accepted', 'blocked')
  );

revoke all on public.v_komatomo_discovery from public, anon, authenticated;
create unique index if not exists user_blocks_blocker_blocked_user_uidx
  on public.user_blocks (blocker_id, blocked_user_id) where blocked_user_id is not null;

create or replace function public.get_my_blocked_user_ids()
returns uuid[] language sql security definer set search_path = public
as $$
  select coalesce(array_agg(blocked_user_id), '{}'::uuid[])
  from public.user_blocks
  where blocker_id = auth.uid() and blocked_user_id is not null;
$$;

create or replace function public.block_user(p_blocked_user_id uuid, p_university_id text, p_legacy_label text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or p_blocked_user_id is null or p_blocked_user_id = auth.uid() then
    raise exception 'Invalid block request';
  end if;
  insert into public.user_blocks (blocker_id, university_id, blocked_label, blocked_user_id)
  values (auth.uid(), coalesce(p_university_id, ''), coalesce(nullif(trim(p_legacy_label), ''), p_blocked_user_id::text), p_blocked_user_id)
  on conflict (blocker_id, blocked_user_id) where blocked_user_id is not null
  do update set university_id = excluded.university_id,
                blocked_label = coalesce(nullif(excluded.blocked_label, ''), user_blocks.blocked_label);
end;
$$;

create or replace function public.unblock_user(p_blocked_user_id uuid)
returns void language sql security definer set search_path = public
as $$
  delete from public.user_blocks where blocker_id = auth.uid() and blocked_user_id = p_blocked_user_id;
$$;

revoke all on function public.get_my_blocked_user_ids() from public;
revoke all on function public.block_user(uuid, text, text) from public;
revoke all on function public.unblock_user(uuid) from public;
grant execute on function public.get_my_blocked_user_ids() to authenticated;
grant execute on function public.block_user(uuid, text, text) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
