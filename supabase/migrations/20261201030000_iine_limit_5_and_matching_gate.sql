-- KomaNavi v12: Set Daily Free Iine limit to 5/day + KomaTomo Q&A 5 / ID verification / Overlay style columns

alter table if exists public.student_profiles
  add column if not exists koma_qa jsonb not null default '[]'::jsonb,
  add column if not exists id_verification_status text not null default 'unsubmitted',
  add column if not exists koma_card_overlay_style jsonb;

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

  v_free_left := greatest(0, 5 - coalesce(v_free_used, 0));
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
