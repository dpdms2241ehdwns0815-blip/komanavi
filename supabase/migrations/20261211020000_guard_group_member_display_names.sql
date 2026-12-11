-- Keep group creation and chat writes resilient when a signed-in account has no
-- public.users profile row yet (the RPC then has no nickname to select).
CREATE OR REPLACE FUNCTION public.normalize_campus_group_sender_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'campus_group_members' THEN
    NEW.display_name := COALESCE(NULLIF(btrim(NEW.display_name), ''), 'キャンパスメンバー');
  ELSIF TG_TABLE_NAME = 'campus_group_messages' THEN
    NEW.sender_name := COALESCE(NULLIF(btrim(NEW.sender_name), ''), 'キャンパスメンバー');
    IF NEW.body IS NULL OR btrim(NEW.body) = '' THEN
      NEW.body := CASE
        WHEN NEW.is_safety_checkin THEN NEW.sender_name || 'さんが無事合流チェックインを完了しました。'
        ELSE 'メッセージを送信しました。'
      END;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_campus_group_member_display_name ON public.campus_group_members;
CREATE TRIGGER normalize_campus_group_member_display_name
BEFORE INSERT OR UPDATE OF display_name ON public.campus_group_members
FOR EACH ROW EXECUTE FUNCTION public.normalize_campus_group_sender_fields();

DROP TRIGGER IF EXISTS normalize_campus_group_message_sender_name ON public.campus_group_messages;
CREATE TRIGGER normalize_campus_group_message_sender_name
BEFORE INSERT OR UPDATE OF sender_name ON public.campus_group_messages
FOR EACH ROW EXECUTE FUNCTION public.normalize_campus_group_sender_fields();
