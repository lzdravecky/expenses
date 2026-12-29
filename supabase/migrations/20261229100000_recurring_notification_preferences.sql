alter table public.regular_items
  add column if not exists notify_repeat boolean not null default false;

comment on column public.regular_items.notify_repeat is
  'Whether the notification repeats according to the regular item frequency.';
