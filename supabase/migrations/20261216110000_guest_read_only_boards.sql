-- =============================================================================
-- KomaNavi 2026-12-16: Enforce Guest Read-Only Official Boards (Option 1)
--   1. `is_guest_public_board`: restricts guest board list & post detail reads
--      strictly to general official non-minor boards (excludes `フリマ・譲ります`).
--   2. `is_guest_writable_board`: returns `false` so unauthenticated guests are
--      strictly read-only and cannot write posts or comments to any university.
-- =============================================================================

begin;

create or replace function public.is_guest_public_board(
  p_board_name text,
  p_is_minor boolean default false
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select
    not coalesce(p_is_minor, false)
    and coalesce(btrim(p_board_name), '') <> ''
    and btrim(p_board_name) !~ '(フリマ|譲ります|譲渡)';
$$;

revoke all on function public.is_guest_public_board(text, boolean) from public;
grant execute on function public.is_guest_public_board(text, boolean) to anon, authenticated, service_role;

create or replace function public.is_guest_writable_board(
  p_board_name text,
  p_is_minor boolean default false
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select false;
$$;

revoke all on function public.is_guest_writable_board(text, boolean) from public;
grant execute on function public.is_guest_writable_board(text, boolean) to anon, authenticated, service_role;

commit;
