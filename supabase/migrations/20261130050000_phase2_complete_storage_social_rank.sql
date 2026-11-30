-- =============================================================================
-- KomaNavi Phase 2 Complete Migration:
--   1) Storage Buckets (komatomo-photos, koma-photos, avatars, post-images) + RLS
--   2) KomaTomo Live Chat & 1-Time Photo Persistence
--   3) Board Author Blocks, Flea Market Status, 60-Min Notes Write/Read
--   4) Server-Side Campus Rank / EXP Persistence
-- =============================================================================

-- 1. Storage Buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('komatomo-photos', 'komatomo-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('koma-photos',     'koma-photos',     true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars',         'avatars',         true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('post-images',     'post-images',     true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'komanavi_public_media_read'
  ) then
    create policy komanavi_public_media_read
      on storage.objects for select
      using (bucket_id in ('komatomo-photos', 'koma-photos', 'avatars', 'post-images'));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'komanavi_auth_media_insert'
  ) then
    create policy komanavi_auth_media_insert
      on storage.objects for insert to authenticated
      with check (
        bucket_id in ('komatomo-photos', 'koma-photos', 'avatars', 'post-images')
        and (storage.foldername(name))[1] = auth.uid()::text
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'komanavi_auth_media_update'
  ) then
    create policy komanavi_auth_media_update
      on storage.objects for update to authenticated
      using (
        bucket_id in ('komatomo-photos', 'koma-photos', 'avatars', 'post-images')
        and (storage.foldername(name))[1] = auth.uid()::text
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'komanavi_auth_media_delete'
  ) then
    create policy komanavi_auth_media_delete
      on storage.objects for delete to authenticated
      using (
        bucket_id in ('komatomo-photos', 'koma-photos', 'avatars', 'post-images')
        and (storage.foldername(name))[1] = auth.uid()::text
      );
  end if;
end $$;

-- 2. KomaTomo Live Chat & 1-Time Photo Persistence
create table if not exists public.komatomo_threads (
  id uuid primary key default gen_random_uuid(),
  university_id text not null,
  user_a uuid not null,
  user_b uuid not null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_a, user_b)
);

create index if not exists idx_komatomo_threads_users
  on public.komatomo_threads (university_id, user_a, user_b);

create table if not exists public.komatomo_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.komatomo_threads(id) on delete cascade,
  sender_id uuid not null,
  msg_type text not null default 'text' check (msg_type in ('text', 'onetime')),
  body text,
  scene text,
  photo_url text,
  is_opened boolean not null default false,
  opened_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_komatomo_messages_thread
  on public.komatomo_messages (thread_id, created_at asc);

alter table public.komatomo_threads enable row level security;
alter table public.komatomo_messages enable row level security;

-- 3. Board Author Blocks & Flea Market Status
create table if not exists public.user_blocks (
  blocker_id uuid not null,
  university_id text not null,
  blocked_label text not null,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_label)
);

alter table public.user_blocks enable row level security;

alter table public.posts add column if not exists flea_status text default '募集中';
alter table public.posts add column if not exists flea_spot text;

-- 4. 60-Min Status Notes & Read Receipts (ensure columns exist)
create table if not exists public.status_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  university_id text not null,
  body text not null,
  expires_at timestamptz not null default (now() + interval '60 minutes'),
  created_at timestamptz not null default now()
);

create table if not exists public.status_note_reads (
  note_id uuid not null references public.status_notes(id) on delete cascade,
  reader_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (note_id, reader_id)
);

-- 5. Server-Side Campus Rank / EXP Persistence
create table if not exists public.user_rank_stats (
  user_id uuid primary key,
  university_id text not null,
  exp_points integer not null default 0,
  peer_drift_pts integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.user_rank_stats enable row level security;

create or replace function public.sync_user_rank_exp(
  p_user_id uuid,
  p_university_id text,
  p_exp_points integer
)
returns void
language plpgsql
security definer
as $$
begin
  insert into public.user_rank_stats (user_id, university_id, exp_points, updated_at)
  values (p_user_id, p_university_id, greatest(0, p_exp_points), now())
  on conflict (user_id) do update
  set university_id = excluded.university_id,
      exp_points = greatest(0, excluded.exp_points),
      updated_at = now();

  update public.users
  set exp_points = greatest(0, p_exp_points)
  where id = p_user_id;
end;
$$;

-- Enable Realtime for KomaTomo messages
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.komatomo_messages;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
