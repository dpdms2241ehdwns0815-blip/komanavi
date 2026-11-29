do $$
begin
  if to_regclass('public.courses') is not null then
    execute 'create index if not exists idx_courses_university_id on public.courses (university_id)';
  end if;
  if to_regclass('public.campuses') is not null then
    execute 'create index if not exists idx_campuses_university_id on public.campuses (university_id)';
  end if;
  if to_regclass('public.posts') is not null then
    execute 'create index if not exists idx_posts_university_id on public.posts (university_id)';
  end if;
end
$$;