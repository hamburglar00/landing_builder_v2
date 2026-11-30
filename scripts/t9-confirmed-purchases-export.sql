-- Run on the Atrio or NexoBet chat database. Set advisor_id, since, until (UTC).
-- Only the references needed for the owner-scoped Builder audit leave the chat database.
select coalesce(jsonb_agg(jsonb_build_object(
  'operation_key', c.operation_key, 'reference', nullif(d.payload->>'transaction_id', ''),
  'amount', c.amount, 'currency', c.currency, 'source', c.source,
  'confirmed_at', c.confirmed_at, 'chat_delivery_status', d.status
) order by c.confirmed_at, c.operation_key), '[]'::jsonb)
from public.pbadmin_confirmed_loads c
left join public.integration_event_deliveries d
  on d.idempotency_key = 'pbadmin-purchase:' || c.operation_key
 and d.advisor_id = c.advisor_id and d.player_id = c.player_id
 and d.conversation_id = c.conversation_id and d.integration_key = 'meta_tracking'
 and d.action = 'PURCHASE'
where c.advisor_id = :'advisor_id'::uuid
  and c.confirmed_at >= :'since'::timestamptz and c.confirmed_at < :'until'::timestamptz;
