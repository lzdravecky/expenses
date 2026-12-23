create unique index if not exists regular_items_household_id_id_key
  on public.regular_items (household_id, id);

create table if not exists public.regular_payment_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  regular_item_id uuid not null,
  due_date date not null,
  snoozed_until timestamptz,
  snooze_count integer not null default 0 check (snooze_count >= 0),
  paid_at timestamptz,
  paid_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint regular_payment_events_item_household_fk
    foreign key (household_id, regular_item_id)
    references public.regular_items (household_id, id) on delete cascade,
  constraint regular_payment_events_occurrence_unique
    unique (regular_item_id, due_date)
);

create index if not exists regular_payment_events_household_due_idx
  on public.regular_payment_events (household_id, due_date);

alter table public.regular_payment_events enable row level security;

drop policy if exists regular_payment_events_select_member on public.regular_payment_events;
create policy regular_payment_events_select_member
  on public.regular_payment_events for select to authenticated
  using (public.is_household_member(household_id));

drop policy if exists regular_payment_events_insert_member on public.regular_payment_events;
create policy regular_payment_events_insert_member
  on public.regular_payment_events for insert to authenticated
  with check (public.is_household_member(household_id) and updated_by = (select auth.uid()));

drop policy if exists regular_payment_events_update_member on public.regular_payment_events;
create policy regular_payment_events_update_member
  on public.regular_payment_events for update to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id) and updated_by = (select auth.uid()));

grant select, insert, update on public.regular_payment_events to authenticated;
grant select, insert, update, delete on public.regular_payment_events to service_role;

create table if not exists public.regular_payment_push_log (
  id uuid primary key default gen_random_uuid(),
  regular_item_id uuid not null references public.regular_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  due_date date not null,
  attempt_no integer not null default 0 check (attempt_no >= 0),
  sent_at timestamptz not null default now(),
  constraint regular_payment_push_log_attempt_unique
    unique (regular_item_id, user_id, due_date, attempt_no)
);

alter table public.regular_payment_push_log enable row level security;
grant select, insert, update, delete on public.regular_payment_push_log to service_role;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'regular_payment_events'
  ) then
    alter publication supabase_realtime add table public.regular_payment_events;
  end if;
end $$;
