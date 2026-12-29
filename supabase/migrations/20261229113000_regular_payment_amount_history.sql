alter table public.regular_payment_events
  add column if not exists paid_amount numeric(12, 2);

comment on column public.regular_payment_events.paid_amount is
  'Amount of the recurring payment captured when the payment is marked as paid. Historical rows remain NULL because their original amount cannot be reconstructed reliably.';
