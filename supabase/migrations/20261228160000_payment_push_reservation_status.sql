alter table public.regular_payment_push_log
  add column if not exists status text not null default 'sent',
  add column if not exists reserved_at timestamptz not null default now();

alter table public.regular_payment_push_log
  alter column sent_at drop not null;

alter table public.regular_payment_push_log
  drop constraint if exists regular_payment_push_log_status_check;

alter table public.regular_payment_push_log
  add constraint regular_payment_push_log_status_check
  check (status in ('sending', 'sent'));

-- Existing rows represent previously accepted notifications and must continue
-- preventing duplicate delivery for the same payment, user and due date.
update public.regular_payment_push_log
set status = 'sent'
where status is distinct from 'sent';
