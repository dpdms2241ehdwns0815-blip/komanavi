-- 30-Day Account Deletion Cooldown & Recovery Table
-- Stores ONLY irreversible SHA-256 hash of university email (APPI compliant; no raw email stored)
-- Blocks abusive delete-and-rejoin cycles for 30 days while allowing explicit account recovery.

create table if not exists public.deleted_account_cooldowns (
  email_hash text primary key,
  deleted_at timestamptz not null default now(),
  recoverable_until timestamptz not null default (now() + interval '30 days'),
  recovered_at timestamptz
);

create index if not exists idx_deleted_cooldown_until
  on public.deleted_account_cooldowns (recoverable_until);

alter table public.deleted_account_cooldowns enable row level security;

-- Cleanup helper: removes expired 30-day cooldown rows automatically
create or replace function public.purge_expired_account_cooldowns()
returns void
language sql
security definer
as $$
  delete from public.deleted_account_cooldowns
  where recoverable_until < now();
$$;
