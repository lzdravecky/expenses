create or replace function public.list_household_members()
returns table (
  user_id uuid,
  email text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household_id uuid;
begin
  select hm.household_id
    into v_household_id
    from public.household_members hm
   where hm.user_id = auth.uid()
     and hm.role = 'owner'
   limit 1;

  if v_household_id is null then
    raise exception 'Zoznam členov môže zobraziť iba vlastník domácnosti.';
  end if;

  return query
  select hm.user_id, u.email::text, hm.created_at
    from public.household_members hm
    join auth.users u on u.id = hm.user_id
   where hm.household_id = v_household_id
     and hm.role = 'member'
   order by hm.created_at;
end;
$$;

create or replace function public.remove_household_member(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household_id uuid;
begin
  select hm.household_id
    into v_household_id
    from public.household_members hm
   where hm.user_id = auth.uid()
     and hm.role = 'owner'
   limit 1;

  if v_household_id is null then
    raise exception 'Člena môže odobrať iba vlastník domácnosti.';
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'Vlastný účet nie je možné odobrať týmto spôsobom.';
  end if;

  delete from public.household_members hm
   where hm.household_id = v_household_id
     and hm.user_id = p_user_id
     and hm.role = 'member';

  if not found then
    raise exception 'Pripojený člen sa nenašiel.';
  end if;
end;
$$;

revoke all on function public.list_household_members() from public;
revoke all on function public.remove_household_member(uuid) from public;
grant execute on function public.list_household_members() to authenticated;
grant execute on function public.remove_household_member(uuid) to authenticated;