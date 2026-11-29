-- =============================================================================
-- KomaNavi Phase 3 Migration: Live Campus Location Pings, Push Tokens & IAP
-- =============================================================================

-- 1. Live Campus Location Pings (Geofenced within 500m / 1km / 1.5km)
create table if not exists public.location_pings (
  user_id text primary key,
  university_id text not null,
  campus_name text not null,
  nickname text not null default '学生',
  doodle_idx integer not null default 0,
  lat double precision not null,
  lng double precision not null,
  radius_meters integer not null default 500,
  status_text text,
  is_sharing boolean not null default true,
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  updated_at timestamptz not null default now()
);

create index if not exists idx_location_pings_uni_campus
  on public.location_pings (university_id, campus_name, is_sharing);

-- 2. Native OS Push Notification Tokens (iOS APNs / Android FCM)
create table if not exists public.push_tokens (
  user_id text not null,
  platform text not null check (platform in ('ios', 'android')),
  token text not null,
  university_id text not null,
  asiato_enabled boolean not null default false,
  first_period_enabled boolean not null default false,
  dm_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, platform)
);

-- 3. In-App Purchase Receipts (KomaTomo Like Packs via App Store / Google Play)
create table if not exists public.iap_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  platform text not null check (platform in ('ios', 'android')),
  product_id text not null,
  transaction_id text not null unique,
  likes_granted integer not null default 0,
  verified_at timestamptz not null default now()
);

-- 4. Enable Realtime for live map pings
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.location_pings; exception when duplicate_object then null; end;
  end if;
end
$$;
