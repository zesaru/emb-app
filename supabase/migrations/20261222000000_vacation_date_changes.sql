alter table public.vacations add column revision integer not null default 0;
-- All updates (including approvals and cancellations) run through checked RPCs.
revoke update on public.vacations from authenticated, anon, public;
create policy "New vacations must be pending" on public.vacations
  as restrictive for insert to authenticated with check (
    revision = 0 and approve_request is not true and approved_date is null
    and approvedby is null and cancelled_at is null and cancelled_by is null
  );

create table private.vacation_changes (
  vacation_id uuid references public.vacations on delete cascade,
  revision integer not null,
  actor uuid not null,
  changed_at timestamptz not null default now(),
  operation text not null check (operation in ('edit','propose','accept','reject','withdraw')),
  old_start date, old_finish date, old_days integer,
  new_start date not null, new_finish date not null, new_days integer not null,
  primary key (vacation_id,revision)
);
revoke all on private.vacation_changes from public, anon, authenticated;

-- A proposal is live only while it is the latest event on a non-cancelled row.
create function public.pending_vacation_changes()
returns table (id uuid, revision integer, owner_id uuid, person text,
  start_date date, finish_date date, days integer, new_start date, new_finish date)
language sql stable security definer set search_path = '' as $$
  select v.id, v.revision, v.id_user, u.name::text, v.start, v.finish, v.days, c.new_start, c.new_finish
  from public.vacations v join private.vacation_changes c
    on (v.id,v.revision) = (c.vacation_id,c.revision)
  join public.users u on u.id = v.id_user
  where c.operation = 'propose' and v.cancelled_at is null and v.approve_request
    and private.is_active_ready_user() and (v.id_user = auth.uid() or private.is_active_admin())
  order by c.changed_at, v.id
$$;

create function public.change_vacation_dates(
  p_id uuid, p_revision integer, p_operation text,
  p_start date default null, p_finish date default null, p_days integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.vacations;
  proposal private.vacation_changes;
  owner_profile public.users;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if not private.is_active_ready_user() then raise exception 'NOT_AUTHORIZED'; end if;
  select * into v from public.vacations where id = p_id for update;
  if not found or v.id_user is null or v.cancelled_at is not null or v.revision is distinct from p_revision
    then raise exception 'VACATION_CHANGED'; end if;
  if p_operation in ('accept','reject') then
    if not private.is_active_admin() or v.id_user = auth.uid() then raise exception 'NOT_AUTHORIZED'; end if;
  elsif v.id_user <> auth.uid() or p_operation is null or p_operation not in ('edit','propose','withdraw') then
    raise exception 'NOT_AUTHORIZED';
  end if;
  select * into strict owner_profile from public.users where id = v.id_user;
  select * into proposal from private.vacation_changes
    where vacation_id = v.id and revision = v.revision and operation = 'propose';
  if p_operation in ('accept','reject','withdraw') then
    if proposal.vacation_id is null or v.approve_request is not true then raise exception 'VACATION_CHANGED'; end if;
    p_start := proposal.new_start;
    p_finish := proposal.new_finish;
    p_days := proposal.new_days;
  elsif proposal.vacation_id is not null then raise exception 'VACATION_CHANGED';
  end if;

  if p_operation = 'edit' then
    if v.approve_request or v.approved_date is not null or v.approvedby is not null
      or exists (select from public.vacation_grant_consumptions where vacation_id = v.id)
      then raise exception 'VACATION_CHANGED'; end if;
  elsif p_operation in ('propose','accept') then
    if v.approve_request is not true or v.start is null or v.start <= today
      or p_days is distinct from v.days or not coalesce(owner_profile.is_active,true)
      or owner_profile.provisioning_status is distinct from 'ready'
      then raise exception 'VACATION_CHANGED'; end if;
  end if;
  if p_operation in ('edit','propose','accept') and (
    p_start is null or p_finish is null or not isfinite(p_start) or not isfinite(p_finish)
    or p_start < today or p_finish < p_start or p_days is null or p_days not between 1 and 30
    or (v.start,v.finish,v.days) is not distinct from (p_start,p_finish,p_days)
  ) then raise exception 'INVALID_PERIOD'; end if;

  insert into private.vacation_changes
    (vacation_id,revision,actor,operation,old_start,old_finish,old_days,new_start,new_finish,new_days)
    values (v.id,v.revision+1,auth.uid(),p_operation,v.start,v.finish,v.days,p_start,p_finish,p_days);
  if p_operation in ('edit','accept') then
    update public.vacations set start=p_start, finish=p_finish, days=p_days,
      period=case when p_operation='edit' then p_days else period end,
      revision=revision+1 where id=v.id;
  else
    update public.vacations set revision=revision+1 where id=v.id;
  end if;
  return jsonb_build_object('owner',v.id_user,'email',owner_profile.email,'person',owner_profile.name,
    'start',v.start,'finish',v.finish,'days',v.days,'newStart',p_start,'newFinish',p_finish,'newDays',p_days);
end;
$$;

drop function public.approve_vacation_with_grants(uuid,uuid,integer,uuid,timestamptz,integer,boolean);
create function public.approve_vacation_with_grants(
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

revoke all on function public.pending_vacation_changes(), public.change_vacation_dates(uuid,integer,text,date,date,integer),
  public.approve_vacation_with_grants(uuid,uuid,integer,integer,boolean) from public,anon;
grant execute on function public.pending_vacation_changes(), public.change_vacation_dates(uuid,integer,text,date,date,integer),
  public.approve_vacation_with_grants(uuid,uuid,integer,integer,boolean) to authenticated;
