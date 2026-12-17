create or replace function public.list_household_member_identities()
returns table (
  user_id uuid,
  email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select hm.user_id, u.email::text
    from public.household_members hm
    join auth.users u on u.id = hm.user_id
   where hm.household_id = (
     select own_membership.household_id
       from public.household_members own_membership
      where own_membership.user_id = auth.uid()
      limit 1
   )
     and exists (
       select 1
         from public.household_members access_check
        where access_check.household_id = hm.household_id
          and access_check.user_id = auth.uid()
     )
   order by hm.created_at;
$$;

revoke all on function public.list_household_member_identities() from public;
grant execute on function public.list_household_member_identities() to authenticated;
