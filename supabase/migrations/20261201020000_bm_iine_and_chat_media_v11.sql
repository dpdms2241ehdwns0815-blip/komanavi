-- KomaNavi v11: Consumable Like Packs, Super Iine Ledger, 3-Review +10 Stock Reward & Private Chat Media Storage

-- 1. Student profile like-pack & JST daily reset columns
alter table if exists public.student_profiles
  add column if not exists daily_free_iine_used integer not null default 0,
  add column if not exists daily_free_iine_date date not null default ((now() at time zone 'Asia/Tokyo')::date),
  add column if not exists paid_iine_stock integer not null default 0,
  add column if not exists welcome_pack_purchased boolean not null default false;

-- 2. Ticket ledger table (audit trail + idempotent store_tx_id)
create table if not exists public.iine_ticket_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  delta integer not null,
  reason text not null,
  store_tx_id text unique,
  created_at timestamptz not null default now()
);

alter table public.iine_ticket_ledger enable row level security;

drop policy if exists "Users read own iine ledger" on public.iine_ticket_ledger;
create policy "Users read own iine ledger"
  on public.iine_ticket_ledger
  for select
  to authenticated
  using (auth.uid() = user_id);

-- 3. Atomic Iine consumption RPC (JST midnight reset + 1 for normal, 3 for Super Iine)
create or replace function public.consume_iine_v10(
  p_target_user_id text,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_cost integer := case when coalesce(trim(p_message), '') <> '' then 3 else 1 end;
  v_free_used integer;
  v_free_date date;
  v_paid integer;
  v_free_left integer;
  v_use_free integer;
  v_use_paid integer;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  select daily_free_iine_used, daily_free_iine_date, paid_iine_stock
    into v_free_used, v_free_date, v_paid
    from public.student_profiles
   where id = v_uid
     for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  if v_free_date is distinct from v_today then
    v_free_used := 0;
    v_free_date := v_today;
  end if;

  v_free_left := greatest(0, 10 - coalesce(v_free_used, 0));
  v_paid := greatest(0, coalesce(v_paid, 0));

  if v_free_left + v_paid < v_cost then
    update public.student_profiles
       set daily_free_iine_used = v_free_used,
           daily_free_iine_date = v_free_date
     where id = v_uid;
    return jsonb_build_object(
      'ok', false,
      'need_pack', true,
      'daily_free_iine_used', v_free_used,
      'paid_iine_stock', v_paid
    );
  end if;

  v_use_free := least(v_free_left, v_cost);
  v_use_paid := v_cost - v_use_free;
  v_free_used := v_free_used + v_use_free;
  v_paid := v_paid - v_use_paid;

  update public.student_profiles
     set daily_free_iine_used = v_free_used,
         daily_free_iine_date = v_free_date,
         paid_iine_stock = v_paid
   where id = v_uid;

  if v_use_paid > 0 then
    insert into public.iine_ticket_ledger (user_id, delta, reason)
    values (
      v_uid,
      -v_use_paid,
      case when v_cost = 3 then 'super_iine:' || coalesce(p_target_user_id, '') else 'iine:' || coalesce(p_target_user_id, '') end
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'daily_free_iine_used', v_free_used,
    'paid_iine_stock', v_paid
  );
end;
$$;

-- 4. Idempotent stock grant RPC (RevenueCat webhook / client purchase / review reward)
create or replace function public.grant_paid_iine_stock_v10(
  p_user_id uuid default null,
  p_product_id text default '',
  p_delta integer default 0,
  p_reason text default 'purchase',
  p_store_tx_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := coalesce(p_user_id, auth.uid());
  v_new_stock integer;
begin
  if v_uid is null or p_delta <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_args');
  end if;

  if p_store_tx_id is not null and exists (
    select 1 from public.iine_ticket_ledger where store_tx_id = p_store_tx_id
  ) then
    select paid_iine_stock into v_new_stock from public.student_profiles where user_id = v_uid;
    return jsonb_build_object('ok', true, 'duplicate', true, 'paid_iine_stock', coalesce(v_new_stock, 0));
  end if;

  insert into public.iine_ticket_ledger (user_id, delta, reason, store_tx_id)
  values (v_uid, p_delta, coalesce(nullif(p_reason, ''), 'purchase'), p_store_tx_id);

  update public.student_profiles
     set paid_iine_stock = coalesce(paid_iine_stock, 0) + p_delta,
         welcome_pack_purchased = welcome_pack_purchased or (p_product_id = 'komanavi_iine_welcome_15')
   where user_id = v_uid
   returning paid_iine_stock into v_new_stock;

  return jsonb_build_object('ok', true, 'paid_iine_stock', coalesce(v_new_stock, p_delta));
end;
$$;

-- 5. Update 3-review reward RPCs from Pro 30 days -> +10 permanent paid_iine_stock
create or replace function public.get_my_review_reward_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
  v_claimed boolean := false;
  v_stock integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('review_count', 0, 'review_reward_claimed', false, 'paid_iine_stock', 0);
  end if;

  select count(*)::integer into v_count from public.user_reviews where user_id = v_uid;
  select coalesce(review_reward_claimed, false), coalesce(paid_iine_stock, 0)
    into v_claimed, v_stock
    from public.student_profiles
   where user_id = v_uid;

  return jsonb_build_object(
    'review_count', v_count,
    'review_reward_claimed', v_claimed,
    'paid_iine_stock', v_stock
  );
end;
$$;

drop function if exists public.submit_verified_review_v10(uuid, smallint, smallint, smallint, smallint, text, text, text, text);
create or replace function public.submit_verified_review_v10(
  p_course_id uuid,
  p_overall integer,
  p_easiness integer,
  p_fulfillment integer,
  p_workload integer,
  p_attendance text,
  p_exam_format text,
  p_comment text,
  p_author_label text default '在学生'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_comment, ''));
  v_count integer := 0;
  v_claimed boolean := false;
  v_unlocked boolean := false;
  v_stock integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if char_length(v_clean) < 25 then
    raise exception 'Comment must be at least 25 characters';
  end if;
  if v_clean ~ '(.)\1{5,}' then
    raise exception 'Repeated spam characters are not allowed';
  end if;

  insert into public.user_reviews (
    id, course_id, user_id, overall, easiness, fulfillment,
    workload, attendance, exam_format, comment, author_label
  ) values (
    'ur_' || replace(gen_random_uuid()::text, '-', ''),
    p_course_id, v_uid, least(5, greatest(1, p_overall)), least(5, greatest(1, p_easiness)),
    least(5, greatest(1, p_fulfillment)), least(5, greatest(1, p_workload)),
    coalesce(nullif(trim(p_attendance), ''), '毎回確認'),
    coalesce(nullif(trim(p_exam_format), ''), '筆記・レポート'),
    v_clean, coalesce(nullif(trim(p_author_label), ''), '在学生')
  );

  select count(*)::integer into v_count from public.user_reviews where user_id = v_uid;
  select coalesce(review_reward_claimed, false), coalesce(paid_iine_stock, 0)
    into v_claimed, v_stock
    from public.student_profiles
   where user_id = v_uid
     for update;

  if not v_claimed and v_count >= 3 then
    v_unlocked := true;
    v_claimed := true;
    v_stock := v_stock + 10;

    update public.student_profiles
       set review_reward_claimed = true,
           paid_iine_stock = v_stock
     where user_id = v_uid;

    insert into public.iine_ticket_ledger (user_id, delta, reason)
    values (v_uid, 10, 'review_3_reward');
  end if;

  return jsonb_build_object(
    'review_count', v_count,
    'reward_unlocked', v_unlocked,
    'paid_iine_stock', v_stock
  );
end;
$$;

-- 6. Private Storage Bucket `chat-media` + RLS (10MB max)
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-media', 'chat-media', false, 10485760)
on conflict (id) do update
   set public = false,
       file_size_limit = 10485760;

drop policy if exists "Authenticated upload own chat media" on storage.objects;
create policy "Authenticated upload own chat media"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'chat-media' and (storage.foldername(name))[2] = auth.uid()::text);

drop policy if exists "Authenticated read chat media" on storage.objects;
create policy "Authenticated read chat media"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'chat-media');

-- 7. Rich chat media & reaction columns on dm_messages / koma_messages
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'dm_messages') then
    alter table public.dm_messages
      add column if not exists media_type text not null default 'text',
      add column if not exists media_url text,
      add column if not exists file_name text,
      add column if not exists file_size bigint,
      add column if not exists voice_duration_sec integer,
      add column if not exists view_mode text not null default 'keep',
      add column if not exists max_views integer,
      add column if not exists view_count integer not null default 0,
      add column if not exists reply_to_id uuid,
      add column if not exists reactions jsonb not null default '{}'::jsonb;
  end if;
end $$;

-- 8. Atomic ephemeral media view counter RPC
create or replace function public.consume_chat_media_view_v10(
  p_message_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer;
  v_cur integer;
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'dm_messages') then
    return jsonb_build_object('allowed', true);
  end if;

  select max_views, view_count
    into v_max, v_cur
    from public.dm_messages
   where id = p_message_id
     for update;

  if not found then
    return jsonb_build_object('allowed', true);
  end if;

  if v_max is not null and coalesce(v_cur, 0) >= v_max then
    return jsonb_build_object('allowed', false, 'view_count', v_cur, 'max_views', v_max);
  end if;

  v_cur := coalesce(v_cur, 0) + 1;
  update public.dm_messages
     set view_count = v_cur
   where id = p_message_id;

  return jsonb_build_object('allowed', true, 'view_count', v_cur, 'max_views', v_max);
end;
$$;
