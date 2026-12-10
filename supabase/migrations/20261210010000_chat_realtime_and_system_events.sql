-- Enable real-time chat publications, system event persistence, and member/rename RLS parity.

-- 1) Relax legacy circle_badge enum check on chat_rooms so custom CircleBadgeConfig strings (`tone|label`) persist cleanly.
ALTER TABLE public.chat_rooms
  DROP CONSTRAINT IF EXISTS chat_rooms_circle_badge_check;
ALTER TABLE public.chat_rooms
  ALTER COLUMN circle_badge SET DEFAULT 'none';

-- 2) Allow room members to rename circle/group chats, invite same-university members, and leave rooms.
DROP POLICY IF EXISTS "chat_rooms_member_update" ON public.chat_rooms;
CREATE POLICY "chat_rooms_member_update" ON public.chat_rooms
  FOR UPDATE TO authenticated
  USING (public.is_chat_member(id) AND university_id = public.current_user_university())
  WITH CHECK (public.is_chat_member(id) AND university_id = public.current_user_university());

DROP POLICY IF EXISTS "chat_members_invite_same_uni" ON public.chat_members;
CREATE POLICY "chat_members_invite_same_uni" ON public.chat_members
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR (
      public.is_chat_member(room_id)
      AND EXISTS (
        SELECT 1
        FROM public.users u
        JOIN public.chat_rooms r ON r.id = room_id
        WHERE u.id = user_id AND u.university_id = r.university_id
      )
    )
  );

DROP POLICY IF EXISTS "chat_members_self_or_manager_delete" ON public.chat_members;
CREATE POLICY "chat_members_self_or_manager_delete" ON public.chat_members
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.chat_members me
      WHERE me.room_id = room_id
        AND me.user_id = auth.uid()
        AND me.role IN ('owner', 'admin')
    )
  );

-- 3) Ensure all live chat tables are published to Supabase Realtime.
DO $$
DECLARE
  tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'campus_groups',
      'campus_group_members',
      'campus_group_messages',
      'chat_rooms',
      'chat_members',
      'messages',
      'komatomo_threads',
      'komatomo_messages'
    ] LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      EXCEPTION
        WHEN duplicate_object THEN NULL;
        WHEN undefined_object THEN NULL;
      END;
    END LOOP;
  END IF;
END $$;
