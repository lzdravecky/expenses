-- A successful push for an old schedule must not suppress a new schedule
-- after the user changes the reminder date, lead time or time of day.
alter table public.regular_payment_push_log
  add column if not exists schedule_key text not null default 'legacy';

drop index if exists public.regular_payment_push_log_attempt_unique;

create unique index if not exists regular_payment_push_log_attempt_unique
  on public.regular_payment_push_log
  (regular_item_id, user_id, due_date, attempt_no, schedule_key);
