begin;

alter table public.campus_groups enable row level security;
alter table public.campus_group_members enable row level security;
alter table public.campus_group_messages enable row level security;

-- Policy subqueries run with the caller's privileges.
grant select on table public.campus_group_members to authenticated;

drop policy if exists "campus_group_members_select_own_active" on public.campus_group_members;
create policy "campus_group_members_select_own_active"
  on public.campus_group_members
  for select to authenticated
  using (user_id = (select auth.uid()) and is_active);

drop policy if exists "campus_group_messages_select_same_uni" on public.campus_group_messages;
drop policy if exists "campus_group_messages_select_member_only" on public.campus_group_messages;
create policy "campus_group_messages_select_member_only"
  on public.campus_group_messages
  for select to authenticated
  using (
    exists (
      select 1
      from public.campus_group_members gm
      where gm.group_id = campus_group_messages.group_id
        and gm.user_id = (select auth.uid())
        and gm.is_active
    )
  );

-- The existing INSERT revoke keeps app writes on mutate_campus_group.
drop policy if exists "campus_group_messages_insert_open" on public.campus_group_messages;
drop policy if exists "campus_group_messages_insert_member_only" on public.campus_group_messages;
create policy "campus_group_messages_insert_member_only"
  on public.campus_group_messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1
      from public.campus_group_members gm
      where gm.group_id = campus_group_messages.group_id
        and gm.user_id = (select auth.uid())
        and gm.is_active
    )
    and exists (
      select 1
      from public.campus_groups g
      where g.id = campus_group_messages.group_id
        and g.university_id = (select public.current_user_university())
        and not g.is_archived
        and g.auto_archive_at > now()
    )
  );

-- The existing admin update policy applies separately. PostgreSQL also uses
-- this USING expression to check the updated row.
drop policy if exists "campus_groups_manager_update" on public.campus_groups;
create policy "campus_groups_manager_update"
  on public.campus_groups
  for update to authenticated
  using (
    university_id = (select public.current_user_university())
    and (
      host_user_id = (select auth.uid())
      or (
        exists (
          select 1
          from public.campus_group_members gm
          where gm.group_id = campus_groups.id
            and gm.user_id = (select auth.uid())
            and gm.is_active
        )
        and exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(campus_groups.extras->'members') = 'array'
              then campus_groups.extras->'members'
              else '[]'::jsonb
            end
          ) as em(entry)
          where em.entry->>'id' = (select auth.uid())::text
            and em.entry->>'role' in ('manager', 'sub_manager')
        )
      )
    )
  );

-- Direct manager updates share the authenticated table grant with admins.
create or replace function public.guard_campus_group_manager_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
    and coalesce((select auth.jwt())->'app_metadata'->>'role', '') <> 'admin'
    and (new.id, new.university_id, new.host_user_id, new.created_at,
         new.report_count, new.is_blinded, new.blinded_at)
      is distinct from
        (old.id, old.university_id, old.host_user_id, old.created_at,
         old.report_count, old.is_blinded, old.blinded_at)
  then
    raise exception 'Only admins can change campus group identity or moderation fields'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_campus_group_manager_update on public.campus_groups;
create trigger guard_campus_group_manager_update
  before update on public.campus_groups
  for each row execute function public.guard_campus_group_manager_update();

commit;
