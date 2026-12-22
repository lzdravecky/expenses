create table if not exists public.income_months (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  confirmed boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, month)
);

alter table public.income_months enable row level security;
create policy income_months_select on public.income_months for select to authenticated using (public.is_household_member(household_id));
create policy income_months_insert on public.income_months for insert to authenticated with check (public.is_household_member(household_id));
create policy income_months_update on public.income_months for update to authenticated using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
create policy income_months_delete on public.income_months for delete to authenticated using (public.is_household_member(household_id));
grant select, insert, update, delete on public.income_months to authenticated;

insert into public.income_months (household_id, month, items, confirmed, created_by)
select household_id,
       date_trunc('month', current_date)::date,
       jsonb_agg(jsonb_build_object('id', id, 'name', name, 'amount', amount) order by created_at),
       true,
       min(created_by::text)::uuid
from public.incomes
group by household_id
on conflict (household_id, month) do nothing;
