-- Only a recorded debit proves that an approval used the legacy balance.
-- Historical approvals without grant consumptions are not evidence of a debit.
create table private.vacation_legacy_consumptions (
  vacation_id uuid primary key references public.vacations(id) on delete cascade,
  user_id uuid not null references public.users(id),
  days_used integer not null check (days_used between 1 and 30),
  consumed_at timestamptz not null default now(),
  restored_at timestamptz
);
alter table private.vacation_legacy_consumptions enable row level security;
revoke all on private.vacation_legacy_consumptions from public, anon, authenticated, service_role;

create function private.approve_vacation_with_grants(
  p_vacation_id uuid, p_user_id uuid, p_days integer, p_revision integer,
  p_allow_legacy_fallback boolean default true
) returns table (used_grant_balance boolean, remaining_balance integer)
language plpgsql security definer set search_path = '' as $$
declare
  v public.vacations;
  today date := (now() at time zone 'Asia/Tokyo')::date;
  legacy bigint;
  available integer := 0;
  left_to_use integer;
  consumed integer;
  g record;
begin
  if not private.is_active_admin() then raise exception 'NOT_AUTHORIZED'; end if;
  select * into v from public.vacations where id = p_vacation_id for update;
  if not found or v.revision is distinct from p_revision or v.cancelled_at is not null
    or v.approve_request or v.approved_date is not null or v.approvedby is not null
    or v.days is null or v.days not between 1 and 30 or v.days is distinct from p_days
    or v.id_user is null or v.id_user is distinct from p_user_id
    then raise exception 'VACATION_CHANGED'; end if;
  if exists (select from public.vacation_grant_consumptions where vacation_id = v.id)
    or exists (select from private.vacation_legacy_consumptions where vacation_id = v.id)
    then raise exception 'VACATION_ALREADY_CONSUMED'; end if;
  select coalesce(num_vacations,0) into strict legacy from public.users where id=v.id_user for update;
  left_to_use := v.days;
  -- Lock the eligible grants before deciding which source can cover the entire request.
  for g in select days_remaining from public.vacation_grants
    where user_id=v.id_user and days_remaining>0 and granted_on<=today and expires_on>=today
    order by expires_on,granted_on,id for update
  loop
    available := available + g.days_remaining;
  end loop;
  if available >= v.days then
    for g in select id,days_remaining from public.vacation_grants
      where user_id=v.id_user and days_remaining>0 and granted_on<=today and expires_on>=today
      order by expires_on,granted_on,id for update
    loop
      exit when left_to_use=0;
      consumed := least(g.days_remaining,left_to_use);
      insert into public.vacation_grant_consumptions(vacation_id,grant_id,user_id,days_used)
        values (v.id,g.id,v.id_user,consumed);
      update public.vacation_grants set days_remaining=days_remaining-consumed where id=g.id;
      left_to_use := left_to_use-consumed;
    end loop;
    if left_to_use<>0 then raise exception 'INSUFFICIENT_GRANT_BALANCE'; end if;
    used_grant_balance := true;
    remaining_balance := available-v.days;
  elsif p_allow_legacy_fallback and legacy >= v.days then
    update public.users set num_vacations=legacy-v.days where id=v.id_user;
    insert into private.vacation_legacy_consumptions(vacation_id,user_id,days_used)
      values (v.id,v.id_user,v.days);
    used_grant_balance := false;
    remaining_balance := legacy-v.days;
  else
    raise exception 'INSUFFICIENT_GRANT_BALANCE';
  end if;
  update public.vacations set approve_request=true, approvedby=auth.uid(), approved_date=today,
    revision=revision+1 where id=v.id;
  return next;
end;
$$;

create function private.cancel_own_vacation(p_vacation_id uuid, p_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.vacations;
begin
  if not private.is_active_ready_user() then raise exception 'NOT_AUTHORIZED'; end if;
  select * into v from public.vacations where id = p_vacation_id for update;
  if not found or v.id_user is null then raise exception 'VACATION_NOT_FOUND'; end if;
  if v.id_user is distinct from auth.uid() then raise exception 'NOT_OWNER'; end if;
  if v.cancelled_at is not null then raise exception 'ALREADY_CANCELLED'; end if;
  if v.revision is distinct from p_revision then raise exception 'VACATION_CHANGED'; end if;
  if v.approve_request is true or v.approved_date is not null or v.approvedby is not null
    then raise exception 'ALREADY_APPROVED'; end if;

  update public.vacations set cancelled_at=now(), cancelled_by=auth.uid(), revision=revision+1
    where id=v.id;
end;
$$;

create function private.super_admin_force_cancel_vacation(p_id uuid, p_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.vacations;
  debit record;
  consumption record;
begin
  if not private.is_active_ready_user() or not exists (
    select from public.users where id=auth.uid() and role='super_admin'
  ) then raise exception 'NOT_AUTHORIZED'; end if;
  select * into v from public.vacations where id = p_id for update;
  if not found then raise exception 'VACATION_NOT_FOUND'; end if;
  if v.cancelled_at is not null then raise exception 'ALREADY_CANCELLED'; end if;
  if v.revision is distinct from p_revision then raise exception 'VACATION_CHANGED'; end if;

  -- Return the exact debit to its original account even after a date change.
  update private.vacation_legacy_consumptions set restored_at=now()
    where vacation_id=v.id and restored_at is null
    returning user_id, days_used into debit;
  if found then
    update public.users set num_vacations=coalesce(num_vacations,0)+debit.days_used
      where id=debit.user_id;
    if not found then raise exception 'VACATION_OWNER_NOT_FOUND'; end if;
  end if;

  -- Match the grant lock order used for approval. Even an expired grant
  -- receives its own days back without extending its eligibility.
  for consumption in
    select c.grant_id, c.days_used
    from public.vacation_grant_consumptions c
    join public.vacation_grants g on g.id=c.grant_id
    where c.vacation_id=v.id
    order by g.expires_on, g.granted_on, g.id for update
  loop
    update public.vacation_grants
      set days_remaining=least(days_granted,days_remaining+consumption.days_used)
      where id=consumption.grant_id;
    if not found then raise exception 'VACATION_GRANT_NOT_FOUND'; end if;
  end loop;
  delete from public.vacation_grant_consumptions where vacation_id=v.id;

  update public.vacations set cancelled_at=now(), cancelled_by=auth.uid(), revision=revision+1
    where id=v.id;
end;
$$;

-- No unversioned overload may remain callable through PostgREST.
drop function public.cancel_own_vacation(uuid);
drop function public.super_admin_force_cancel_vacation(uuid);

create or replace function public.approve_vacation_with_grants(
  p_vacation_id uuid, p_user_id uuid, p_days integer, p_revision integer,
  p_allow_legacy_fallback boolean default true
) returns table (used_grant_balance boolean, remaining_balance integer)
language sql security invoker set search_path = '' as $$
  select * from private.approve_vacation_with_grants(
    p_vacation_id, p_user_id, p_days, p_revision, p_allow_legacy_fallback
  );
$$;

create function public.cancel_own_vacation(p_vacation_id uuid, p_revision integer)
returns void language sql security invoker set search_path = '' as $$
  select private.cancel_own_vacation(p_vacation_id, p_revision);
$$;

create function public.super_admin_force_cancel_vacation(p_id uuid, p_revision integer)
returns void language sql security invoker set search_path = '' as $$
  select private.super_admin_force_cancel_vacation(p_id, p_revision);
$$;

revoke all on function
  public.cancel_own_vacation(uuid,integer),
  private.cancel_own_vacation(uuid,integer),
  public.super_admin_force_cancel_vacation(uuid,integer),
  private.super_admin_force_cancel_vacation(uuid,integer),
  public.approve_vacation_with_grants(uuid,uuid,integer,integer,boolean),
  private.approve_vacation_with_grants(uuid,uuid,integer,integer,boolean)
  from public, anon, service_role;
grant execute on function
  public.cancel_own_vacation(uuid,integer),
  private.cancel_own_vacation(uuid,integer),
  public.super_admin_force_cancel_vacation(uuid,integer),
  private.super_admin_force_cancel_vacation(uuid,integer),
  public.approve_vacation_with_grants(uuid,uuid,integer,integer,boolean),
  private.approve_vacation_with_grants(uuid,uuid,integer,integer,boolean)
  to authenticated;
