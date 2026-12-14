create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
create policy push_subscriptions_insert_own on public.push_subscriptions for insert to authenticated with check (user_id = (select auth.uid()) and public.is_household_member(household_id));
drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
create policy push_subscriptions_update_own on public.push_subscriptions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_household_member(household_id));
drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

create table if not exists public.push_vapid_config (
  id boolean primary key default true check (id),
  public_key text,
  private_key text,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  updated_at timestamptz not null default now()
);
alter table public.push_vapid_config enable row level security;

create table if not exists public.push_notification_log (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_date date not null,
  sent_at timestamptz not null default now(),
  unique (reminder_id, user_id, reminder_date)
);
alter table public.push_notification_log enable row level security;

create or replace function public.protect_household_identity()
returns trigger language plpgsql set search_path to 'pg_catalog','public'
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'Household ID cannot be changed';
  end if;
  if new.created_by is distinct from old.created_by
     and current_setting('app.allow_household_owner_transfer', true) is distinct from 'on' then
    raise exception 'Household creator cannot be changed';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'Household creation date cannot be changed';
  end if;
  return new;
end;
$$;

create or replace function public.handle_auth_user_delete_households()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_household record;
  v_new_owner uuid;
  v_was_owner boolean;
  v_table text;
begin
  for v_household in
    select distinct hm.household_id, bool_or(hm.role = 'owner') as was_owner
      from public.household_members hm
     where hm.user_id = old.id
     group by hm.household_id
  loop
    v_was_owner := v_household.was_owner;
    if v_was_owner then
      select hm.user_id into v_new_owner
        from public.household_members hm
       where hm.household_id = v_household.household_id
         and hm.user_id <> old.id
       order by hm.created_at asc, hm.user_id asc
       limit 1;
      if v_new_owner is null then
        delete from public.households where id = v_household.household_id;
        continue;
      end if;
      update public.household_members
         set role = 'owner'
       where household_id = v_household.household_id
         and user_id = v_new_owner;
      perform set_config('app.allow_household_owner_transfer', 'on', true);
      update public.households set created_by = v_new_owner where id = v_household.household_id;
    else
      select hm.user_id into v_new_owner
        from public.household_members hm
       where hm.household_id = v_household.household_id
         and hm.role = 'owner'
         and hm.user_id <> old.id
       order by hm.created_at asc, hm.user_id asc
       limit 1;
    end if;

    if v_new_owner is not null then
      foreach v_table in array array[
        'allocations','categories','credit_card_monthly','expenses',
        'household_invitations','household_settings','incomes',
        'regular_items','saving_contributions','savings'
      ]
      loop
        execute format(
          'update public.%I set created_by = $1 where household_id = $2 and created_by = $3',
          v_table
        ) using v_new_owner, v_household.household_id, old.id;
      end loop;
    end if;
  end loop;
  return old;
end;
$$;

drop trigger if exists handle_auth_user_delete_households on auth.users;
create trigger handle_auth_user_delete_households
before delete on auth.users
for each row execute function public.handle_auth_user_delete_households();

insert into public.push_vapid_config (id) values (true) on conflict (id) do nothing;

-- Run scheduled reminder delivery every 15 minutes. The function sends only
-- reminders whose selected notification date is today in Europe/Bratislava.
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'expenses-push-reminders') then
    perform cron.schedule(
      'expenses-push-reminders',
      '*/15 * * * *',
      $job$
        select net.http_post(
          url := 'https://lwbozxgrfkrcnhqntlba.supabase.co/functions/v1/expenses-push',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-expenses-cron-secret', (select cron_secret from public.push_vapid_config where id = true)
          ),
          body := '{"action":"send-due"}'::jsonb
        );
      $job$
    );
  end if;
end $$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'categories','expenses','regular_items','savings','saving_contributions',
    'incomes','allocations','household_settings','credit_card_monthly'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end $$;
