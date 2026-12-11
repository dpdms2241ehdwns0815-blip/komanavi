-- Keep administrator RPCs callable by authenticated admin sessions while
-- removing the default PUBLIC/anon execution grant and locking name resolution.

begin;

alter function public.admin_clear_deletion_cooldown_v1(text)
  set search_path = public, pg_temp;
revoke all on function public.admin_clear_deletion_cooldown_v1(text) from public, anon;
grant execute on function public.admin_clear_deletion_cooldown_v1(text) to authenticated, service_role;

alter function public.admin_finalize_koma_id_v10(uuid, text)
  set search_path = public, pg_temp;
revoke all on function public.admin_finalize_koma_id_v10(uuid, text) from public, anon;
grant execute on function public.admin_finalize_koma_id_v10(uuid, text) to authenticated, service_role;

alter function public.admin_finalize_koma_id_v10(uuid, text, text)
  set search_path = public, pg_temp;
revoke all on function public.admin_finalize_koma_id_v10(uuid, text, text) from public, anon;
grant execute on function public.admin_finalize_koma_id_v10(uuid, text, text) to authenticated, service_role;

commit;
