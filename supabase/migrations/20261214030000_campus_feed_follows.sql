-- Campus follow feature: user_follows table, block cleanup trigger, RLS, and SECURITY DEFINER RPCs.

create table if not exists public.user_follows (
  follower_id uuid not null references public.users(id) on delete cascade,
  following_id uuid not null references public.users(id) on delete cascade,
  university_id text not null,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  constraint user_follows_no_self_follow check (follower_id <> following_id)
);

create index if not exists user_follows_following_created_idx
  on public.user_follows (following_id, created_at desc);

create index if not exists user_follows_follower_created_idx
  on public.user_follows (follower_id, created_at desc);

alter table public.user_follows enable row level security;

drop policy if exists user_follows_select_own on public.user_follows;
create policy user_follows_select_own
  on public.user_follows
  for select
  to authenticated
  using (
    follower_id = (select auth.uid())
    or following_id = (select auth.uid())
  );

-- Clean up bidirectional follow rows immediately when a block is inserted.
create or replace function public.cleanup_user_follows_on_block()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.blocker_id is not null and new.blocked_user_id is not null then
    delete from public.user_follows
    where (follower_id = new.blocker_id and following_id = new.blocked_user_id)
       or (follower_id = new.blocked_user_id and following_id = new.blocker_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_cleanup_user_follows_on_block on public.user_blocks;
create trigger trg_cleanup_user_follows_on_block
  after insert on public.user_blocks
  for each row
  execute function public.cleanup_user_follows_on_block();

create or replace function public.toggle_campus_follow(p_target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_my_uni text;
  v_target_uni text;
  v_is_blocked boolean;
  v_exists boolean;
  v_following boolean;
  v_follower_count int;
  v_following_count int;
begin
  if v_me is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_target_user_id is null or p_target_user_id = v_me then
    raise exception 'SELF_FOLLOW_FORBIDDEN';
  end if;

  select university_id into v_my_uni
  from public.users
  where id = v_me;

  select university_id into v_target_uni
  from public.users
  where id = p_target_user_id;

  if v_my_uni is null or v_target_uni is null or v_my_uni <> v_target_uni then
    raise exception 'UNIVERSITY_MISMATCH';
  end if;

  select exists (
    select 1
    from public.user_blocks ub
    where (ub.blocker_id = v_me and ub.blocked_user_id = p_target_user_id)
       or (ub.blocker_id = p_target_user_id and ub.blocked_user_id = v_me)
  ) into v_is_blocked;

  if v_is_blocked then
    raise exception 'BLOCKED_USER';
  end if;

  select exists (
    select 1
    from public.user_follows
    where follower_id = v_me and following_id = p_target_user_id
  ) into v_exists;

  if v_exists then
    delete from public.user_follows
    where follower_id = v_me and following_id = p_target_user_id;
    v_following := false;
  else
    insert into public.user_follows (follower_id, following_id, university_id)
    values (v_me, p_target_user_id, v_my_uni)
    on conflict (follower_id, following_id) do nothing;
    v_following := true;
  end if;

  select count(*)::int into v_follower_count
  from public.user_follows uf
  where uf.following_id = p_target_user_id
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = v_me and ub.blocked_user_id = uf.follower_id)
         or (ub.blocker_id = uf.follower_id and ub.blocked_user_id = v_me)
    );

  select count(*)::int into v_following_count
  from public.user_follows uf
  where uf.follower_id = p_target_user_id
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = v_me and ub.blocked_user_id = uf.following_id)
         or (ub.blocker_id = uf.following_id and ub.blocked_user_id = v_me)
    );

  return jsonb_build_object(
    'following', v_following,
    'follower_count', v_follower_count,
    'following_count', v_following_count
  );
end;
$$;

create or replace function public.get_campus_follow_summary(p_user_id uuid default null)
returns table (
  target_user_id uuid,
  following_count int,
  follower_count int,
  is_following boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_my_uni text;
  v_target_uni text;
  v_following_count int := 0;
  v_follower_count int := 0;
  v_is_following boolean := false;
begin
  if v_me is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select university_id into v_my_uni from public.users where id = v_me;
  select university_id into v_target_uni from public.users where id = v_target;

  if v_my_uni is null or v_target_uni is null or v_my_uni <> v_target_uni then
    raise exception 'UNIVERSITY_MISMATCH';
  end if;

  select count(*)::int into v_following_count
  from public.user_follows uf
  where uf.follower_id = v_target
    and uf.university_id = v_my_uni
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = v_me and ub.blocked_user_id = uf.following_id)
         or (ub.blocker_id = uf.following_id and ub.blocked_user_id = v_me)
    );

  select count(*)::int into v_follower_count
  from public.user_follows uf
  where uf.following_id = v_target
    and uf.university_id = v_my_uni
    and not exists (
      select 1 from public.user_blocks ub
      where (ub.blocker_id = v_me and ub.blocked_user_id = uf.follower_id)
         or (ub.blocker_id = uf.follower_id and ub.blocked_user_id = v_me)
    );

  if v_target <> v_me then
    select exists (
      select 1 from public.user_follows uf
      where uf.follower_id = v_me
        and uf.following_id = v_target
    ) into v_is_following;
  end if;

  return query select v_target, v_following_count, v_follower_count, v_is_following;
end;
$$;

create or replace function public.list_campus_follows(
  p_user_id uuid,
  p_kind text,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  id uuid,
  nickname text,
  avatar_url text,
  faculty text,
  grade text,
  is_following_by_me boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_my_uni text;
  v_target_uni text;
  v_safe_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
  v_safe_offset int := greatest(0, coalesce(p_offset, 0));
begin
  if v_me is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_kind not in ('following', 'followers') then
    raise exception 'INVALID_KIND';
  end if;

  select university_id into v_my_uni from public.users where id = v_me;
  select university_id into v_target_uni from public.users where id = v_target;

  if v_my_uni is null or v_target_uni is null or v_my_uni <> v_target_uni then
    raise exception 'UNIVERSITY_MISMATCH';
  end if;

  if p_kind = 'following' then
    return query
    select
      u.id,
      u.nickname,
      u.avatar_url,
      u.faculty,
      u.grade,
      exists (
        select 1 from public.user_follows myf
        where myf.follower_id = v_me and myf.following_id = u.id
      ) as is_following_by_me
    from public.user_follows uf
    join public.users u on u.id = uf.following_id
    where uf.follower_id = v_target
      and u.university_id = v_my_uni
      and not exists (
        select 1 from public.user_blocks ub
        where (ub.blocker_id = v_me and ub.blocked_user_id = u.id)
           or (ub.blocker_id = u.id and ub.blocked_user_id = v_me)
      )
    order by uf.created_at desc
    limit v_safe_limit
    offset v_safe_offset;
  else
    return query
    select
      u.id,
      u.nickname,
      u.avatar_url,
      u.faculty,
      u.grade,
      exists (
        select 1 from public.user_follows myf
        where myf.follower_id = v_me and myf.following_id = u.id
      ) as is_following_by_me
    from public.user_follows uf
    join public.users u on u.id = uf.follower_id
    where uf.following_id = v_target
      and u.university_id = v_my_uni
      and not exists (
        select 1 from public.user_blocks ub
        where (ub.blocker_id = v_me and ub.blocked_user_id = u.id)
           or (ub.blocker_id = u.id and ub.blocked_user_id = v_me)
      )
    order by uf.created_at desc
    limit v_safe_limit
    offset v_safe_offset;
  end if;
end;
$$;

revoke all on function public.toggle_campus_follow(uuid) from public, anon;
grant execute on function public.toggle_campus_follow(uuid) to authenticated, service_role;

revoke all on function public.get_campus_follow_summary(uuid) from public, anon;
grant execute on function public.get_campus_follow_summary(uuid) to authenticated, service_role;

revoke all on function public.list_campus_follows(uuid, text, int, int) from public, anon;
grant execute on function public.list_campus_follows(uuid, text, int, int) to authenticated, service_role;
