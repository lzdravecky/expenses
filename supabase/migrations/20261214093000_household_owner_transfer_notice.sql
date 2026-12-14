create table if not exists public.household_owner_transfers (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  new_owner_id uuid not null references auth.users(id) on delete cascade,
  transferred_at timestamptz not null default now(),
  acknowledged_at timestamptz
);
alter table public.household_owner_transfers enable row level security;
drop policy if exists household_owner_transfers_select_own on public.household_owner_transfers;
create policy household_owner_transfers_select_own on public.household_owner_transfers
  for select to authenticated using (new_owner_id = (select auth.uid()));
drop policy if exists household_owner_transfers_update_own on public.household_owner_transfers;
create policy household_owner_transfers_update_own on public.household_owner_transfers
  for update to authenticated using (new_owner_id = (select auth.uid()))
  with check (new_owner_id = (select auth.uid()));

create or replace function public.handle_auth_user_delete_households()
returns trigger language plpgsql security definer set search_path to ''
as $$
declare
  v_household record;
  v_new_owner uuid;
  v_table text;
begin
  for v_household in
    select ids.household_id,
           coalesce(bool_or(hm.user_id = old.id and hm.role = 'owner'), false) as was_owner
      from (
        select hm.household_id from public.household_members hm where hm.user_id = old.id
        union select h.id from public.households h where h.created_by = old.id
        union select t.household_id from public.allocations t where t.created_by = old.id
        union select t.household_id from public.categories t where t.created_by = old.id
        union select t.household_id from public.credit_card_monthly t where t.created_by = old.id
        union select t.household_id from public.expenses t where t.created_by = old.id
        union select t.household_id from public.household_invitations t where t.created_by = old.id
        union select t.household_id from public.household_settings t where t.created_by = old.id
        union select t.household_id from public.incomes t where t.created_by = old.id
        union select t.household_id from public.regular_items t where t.created_by = old.id
        union select t.household_id from public.saving_contributions t where t.created_by = old.id
        union select t.household_id from public.savings t where t.created_by = old.id
      ) ids
      left join public.household_members hm on hm.household_id = ids.household_id
     group by ids.household_id
  loop
    if v_household.was_owner then
      select hm.user_id into v_new_owner
        from public.household_members hm
       where hm.household_id = v_household.household_id and hm.user_id <> old.id
       order by hm.created_at asc, hm.user_id asc limit 1;
      if v_new_owner is null then
        delete from public.households where id = v_household.household_id;
        continue;
      end if;
      update public.household_members set role = 'owner'
       where household_id = v_household.household_id and user_id = v_new_owner;
      perform set_config('app.allow_household_owner_transfer', 'on', true);
      update public.households set created_by = v_new_owner where id = v_household.household_id;
      insert into public.household_owner_transfers (household_id, new_owner_id)
      values (v_household.household_id, v_new_owner);
    else
      select hm.user_id into v_new_owner
        from public.household_members hm
       where hm.household_id = v_household.household_id and hm.role = 'owner' and hm.user_id <> old.id
       order by hm.created_at asc, hm.user_id asc limit 1;
      if v_new_owner is null then
        raise exception 'Cannot delete account: household % has no remaining owner.', v_household.household_id;
      end if;
    end if;
    foreach v_table in array array[
      'allocations','categories','credit_card_monthly','expenses',
      'household_invitations','household_settings','incomes',
      'regular_items','saving_contributions','savings'
    ] loop
      execute format('update public.%I set created_by = $1 where household_id = $2 and created_by = $3', v_table)
      using v_new_owner, v_household.household_id, old.id;
    end loop;
  end loop;
  return old;
end;
$$;
revoke all on function public.handle_auth_user_delete_households() from public, anon, authenticated;