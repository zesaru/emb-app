-- Keep the existing ownership, revision and cancellation checks. The general
-- listing has a stricter staff filter than the dashboard and personal history.
create function public.pending_active_vacation_changes(p_staff_only boolean)
returns table (id uuid, revision integer, owner_id uuid, person text,
  start_date date, finish_date date, days integer, new_start date, new_finish date)
language sql stable security invoker set search_path = '' as $$
  select p.*
  from public.pending_vacation_changes() p
  join public.users u on u.id = p.owner_id
  where u.provisioning_status = 'ready' and coalesce(u.is_active, true)
    and (not p_staff_only or (u.is_active is true and u.is_diplomatic is false))
  order by p.start_date, p.id
$$;

-- Only this private projection needs access to the audit log. Keep events if
-- the actor profile is no longer present. Do not return emails or actor IDs.
create function private.vacation_change_history(p_owner_id uuid)
returns table (vacation_id uuid, revision integer, operation text, changed_at timestamptz,
  actor_name text, old_start date, old_finish date, old_days integer,
  new_start date, new_finish date, new_days integer)
language sql stable security definer set search_path = '' as $$
  select c.vacation_id, c.revision, c.operation, c.changed_at, a.name::text,
    c.old_start, c.old_finish, c.old_days, c.new_start, c.new_finish, c.new_days
  from private.vacation_changes c
  join public.vacations v on v.id = c.vacation_id
  left join public.users a on a.id = c.actor
  where v.id_user = p_owner_id and private.is_active_ready_user()
    and (v.id_user = auth.uid() or private.is_active_admin())
$$;

create function public.vacation_change_history(p_owner_id uuid)
returns table (vacation_id uuid, revision integer, operation text, changed_at timestamptz,
  actor_name text, old_start date, old_finish date, old_days integer,
  new_start date, new_finish date, new_days integer)
language sql stable security invoker set search_path = '' as $$
  select * from private.vacation_change_history(p_owner_id)
  order by changed_at desc, vacation_id, revision desc
$$;

revoke all on function private.vacation_change_history(uuid),
  public.vacation_change_history(uuid), public.pending_active_vacation_changes(boolean)
  from public, anon;
grant execute on function private.vacation_change_history(uuid),
  public.vacation_change_history(uuid), public.pending_active_vacation_changes(boolean)
  to authenticated;
