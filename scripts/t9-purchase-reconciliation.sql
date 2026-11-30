-- Read-only on Builder. confirmed_json is the JSON array exported from ONE advisor.
-- Set owner_id to that advisor's Builder workspace owner and as_of to the observation cutoff.
-- Include documents for out-of-band credits only after checking their casino receipt and
-- obtaining the actual transaction_id used by the financial integration. Never infer a match by amount.
with confirmations as (
  select x.*, count(*) over (partition by x.reference) as reference_uses
  from jsonb_to_recordset(:'confirmed_json'::jsonb) as x(
    operation_key text, reference text, amount numeric, currency text, source text,
    confirmed_at timestamptz, chat_delivery_status text
  )
  where x.confirmed_at <= :'as_of'::timestamptz
), results as (
  select c.*, h.*
  from confirmations c
  left join lateral (
    select count(*) as history_rows,
      count(distinct d.event_id) filter (where d.status = 'sent' and d.meta_response->>'events_received' = '1') as accepted_events,
      bool_or(d.status = 'failed') as failed_attempt,
      bool_or(d.status = 'sent' and d.meta_response->>'events_received' = '1'
        and d.currency = c.currency and d.amount = c.amount) as amount_matches,
      array_agg(distinct d.event_id order by d.event_id) filter (where d.event_id is not null) as event_ids,
      array_agg(distinct d.landing_id order by d.landing_id) filter (where d.landing_id is not null) as landing_ids
    from public.meta_purchase_delivery_history d
    where d.user_id = :'owner_id'::uuid and d.operation_reference = c.reference
      and d.created_at <= :'as_of'::timestamptz
  ) h on true
)
select operation_key, source, confirmed_at, amount, currency, chat_delivery_status,
  case when nullif(reference, '') is null then 'missing_transaction_reference'
       when reference_uses > 1 then 'ambiguous_transaction_reference'
       when accepted_events > 1 then 'multiple_accepted_event_ids'
       when accepted_events = 1 and not coalesce(amount_matches, false) then 'check_currency_or_amount'
       when accepted_events = 1 then 'accepted'
       when history_rows = 0 then 'no_builder_history'
       when failed_attempt then 'failed_or_unconfirmed'
       else 'no_meta_receipt' end as result,
  event_ids, landing_ids
from results order by confirmed_at, operation_key;
