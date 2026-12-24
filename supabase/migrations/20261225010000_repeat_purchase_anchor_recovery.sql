-- Separate the first payment lookup from the HTTP reservation for Atrio.
-- Existing purchases are unchanged. The retryable status/amount/created_at
-- index still supports the ordered scan, including the legacy WhatsApp queue.
alter table public.conversions add column repeat_anchor_due_at timestamptz;

comment on column public.conversions.repeat_anchor_due_at is
  'Next lookup of the original purchase timestamp for Repeat CAPI. No HTTP attempt was made.';
