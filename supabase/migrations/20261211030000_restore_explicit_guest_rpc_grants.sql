-- Restore only the anonymous RPC access that is part of the guest and
-- pre-registration flows after the SECURITY DEFINER privilege audit.

begin;

grant execute on function public.get_guest_board_list(text, text, integer, integer)
  to anon, authenticated, service_role;

grant execute on function public.get_guest_post_detail(uuid, text, text)
  to anon, authenticated, service_role;

grant execute on function public.check_deletion_cooldown_v1(text)
  to anon, authenticated, service_role;

-- Authenticated RLS predicates and self-scoped review RPCs need explicit
-- authenticated execution after PUBLIC is revoked.
grant execute on function public.current_user_university()
  to authenticated;

grant execute on function public.is_chat_member(uuid)
  to authenticated;

grant execute on function public.get_my_review_reward_status()
  to authenticated;

grant execute on function public.submit_verified_review_v10(uuid, integer, integer, integer, integer, text, text, text, text)
  to authenticated;

commit;
