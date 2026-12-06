-- Service-only queue state. The scoped trace reader deliberately projects none of these fields.
alter table public.atrio_meta_journey_events
  add column whatsapp_delivery_payload jsonb,
  add column whatsapp_delivery_attempts smallint not null default 0
    check (whatsapp_delivery_attempts between 0 and 6),
  add column whatsapp_delivery_due_at timestamptz,
  add constraint whatsapp_capi_queue_shape check (
    (whatsapp_delivery_payload is null and whatsapp_delivery_due_at is null)
    or (whatsapp_delivery_payload is not null and whatsapp_delivery_due_at is not null
        and delivery_status = 'pending' and source_milestone is not null
        and source_milestone in ('first_message', 'username_requested', 'username_sent'))
  );

create index whatsapp_capi_due_idx on public.atrio_meta_journey_events(whatsapp_delivery_due_at)
  where whatsapp_delivery_due_at is not null;
