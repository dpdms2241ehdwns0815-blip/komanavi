-- Allow master verification email wootama0@protonmail.ch across all universities
create or replace function public.verify_student_email_domain()
returns trigger
language plpgsql
as $$
declare
  v_expected_domain text;
  v_email text;
begin
  v_email := lower(trim(coalesce(new.verified_email, '')));
  if v_email = 'wootama0@protonmail.ch' then
    return new;
  end if;

  select lower(domain) into v_expected_domain
  from public.universities
  where id = new.university_id;

  if v_expected_domain is null then
    raise exception '指定された大学IDが存在しません: %', new.university_id;
  end if;

  if new.account_role = 'student' and v_email not like ('%' || v_expected_domain) then
    raise exception '在学生メールアドレスのドメインが一致しません（必要: %）', v_expected_domain;
  end if;

  return new;
end;
$$;
