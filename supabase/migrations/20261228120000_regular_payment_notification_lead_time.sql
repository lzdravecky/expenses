alter table public.regular_items
  add column if not exists notify_days_before smallint not null default 0;

alter table public.regular_items
  drop constraint if exists regular_items_notify_days_before_range;

alter table public.regular_items
  add constraint regular_items_notify_days_before_range
  check (notify_days_before between 0 and 30);

update public.regular_items
   set notify_days_before = 0
 where notify_days_before is null;
