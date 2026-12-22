begin;

-- Allow senders to unsend (delete) their own messages in Campus Group OpenChat rooms
grant delete on table public.campus_group_messages to authenticated;

drop policy if exists "campus_group_messages_delete_own" on public.campus_group_messages;
create policy "campus_group_messages_delete_own"
  on public.campus_group_messages
  for delete to authenticated
  using (
    sender_id = (select auth.uid())
    and exists (
      select 1
      from public.campus_group_members gm
      where gm.group_id = campus_group_messages.group_id
        and gm.user_id = (select auth.uid())
        and gm.is_active
    )
  );

-- Ensure Realtime DELETE events include filter columns (room_id / thread_id / group_id) and id
do $$
begin
  if to_regclass('public.messages') is not null then
    alter table public.messages replica identity full;
  end if;
  if to_regclass('public.komatomo_messages') is not null then
    alter table public.komatomo_messages replica identity full;
  end if;
  if to_regclass('public.campus_group_messages') is not null then
    alter table public.campus_group_messages replica identity full;
  end if;
end $$;

commit;
