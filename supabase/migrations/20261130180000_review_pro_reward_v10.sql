-- =============================================================================
-- KomaNavi v10.1 — Verified Student Review 3-Count Pro 30-Day Auto Reward
-- =============================================================================

alter table public.student_profiles
  add column if not exists pro_expires_at timestamptz,
  add column if not exists review_reward_claimed boolean not null default false;

alter table public.user_reviews
  add column if not exists user_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'uq_user_reviews_course_user'
      and conrelid = 'public.user_reviews'::regclass
  ) then
    alter table public.user_reviews
      add constraint uq_user_reviews_course_user unique (course_id, user_id);
  end if;
end $$;

alter table public.user_reviews enable row level security;

drop policy if exists "user_reviews_public_read" on public.user_reviews;
create policy "user_reviews_public_read"
  on public.user_reviews for select
  using (true);

drop policy if exists "user_reviews_verified_student_insert" on public.user_reviews;
create policy "user_reviews_verified_student_insert"
  on public.user_reviews for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.student_profiles sp
      where sp.user_id = auth.uid()
        and sp.account_role = 'student'
    )
  );

create or replace function public.submit_verified_review_v10(
  p_course_id uuid,
  p_overall smallint,
  p_easiness smallint,
  p_fulfillment smallint,
  p_workload smallint,
  p_attendance text,
  p_exam_format text,
  p_comment text,
  p_author_label text default '匿名在学生'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_claimed boolean;
  v_pro_expires timestamptz;
  v_clean_comment text := trim(coalesce(p_comment, ''));
  v_review_count integer := 0;
  v_reward_unlocked boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select sp.account_role, sp.review_reward_claimed, sp.pro_expires_at
    into v_role, v_claimed, v_pro_expires
  from public.student_profiles sp
  where sp.user_id = v_uid;

  if v_role is distinct from 'student' then
    raise exception 'Verified student account required';
  end if;

  if char_length(v_clean_comment) < 25 then
    raise exception 'コメントは25文字以上で入力してください';
  end if;

  if v_clean_comment ~ '(.)\1{5,}' then
    raise exception '同一文字の連続入力は登録できません';
  end if;

  insert into public.user_reviews (
    id,
    course_id,
    user_id,
    author_label,
    is_simulated_sample,
    overall,
    easiness,
    fulfillment,
    workload,
    attendance,
    exam_format,
    comment
  )
  values (
    'ur_' || replace(gen_random_uuid()::text, '-', ''),
    p_course_id,
    v_uid,
    coalesce(nullif(trim(p_author_label), ''), '匿名在学生'),
    false,
    least(5, greatest(1, p_overall)),
    least(5, greatest(1, p_easiness)),
    least(5, greatest(1, p_fulfillment)),
    least(5, greatest(1, p_workload)),
    coalesce(nullif(trim(p_attendance), ''), '毎回確認'),
    coalesce(nullif(trim(p_exam_format), ''), '筆記・レポート'),
    v_clean_comment
  );

  select count(*)::integer
    into v_review_count
  from public.user_reviews ur
  where ur.user_id = v_uid
    and coalesce(ur.is_simulated_sample, false) = false;

  if v_review_count >= 3 and coalesce(v_claimed, false) = false then
    v_pro_expires := greatest(coalesce(v_pro_expires, now()), now()) + interval '30 days';
    update public.student_profiles
       set pro_expires_at = v_pro_expires,
           review_reward_claimed = true
     where user_id = v_uid;
    v_reward_unlocked := true;
  end if;

  return jsonb_build_object(
    'ok', true,
    'reward_unlocked', v_reward_unlocked,
    'review_count', v_review_count,
    'pro_expires_at', v_pro_expires
  );
end;
$$;

create or replace function public.get_my_review_reward_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_claimed boolean := false;
  v_pro_expires timestamptz := null;
  v_review_count integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('review_count', 0, 'review_reward_claimed', false, 'pro_expires_at', null);
  end if;

  select sp.review_reward_claimed, sp.pro_expires_at
    into v_claimed, v_pro_expires
  from public.student_profiles sp
  where sp.user_id = v_uid;

  select count(*)::integer
    into v_review_count
  from public.user_reviews ur
  where ur.user_id = v_uid
    and coalesce(ur.is_simulated_sample, false) = false;

  return jsonb_build_object(
    'review_count', v_review_count,
    'review_reward_claimed', coalesce(v_claimed, false),
    'pro_expires_at', v_pro_expires
  );
end;
$$;
