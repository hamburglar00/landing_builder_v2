-- Service-role ledger. Keep temporary matching signals out of the dashboard trace.
-- The web retry worker never claims WhatsApp jobs or historical rows.
alter table public.atrio_meta_journey_events
  add column web_delivery_context jsonb,
  add column web_delivery_due_at timestamptz,
  add column web_delivery_attempts smallint not null default 0
    check (web_delivery_attempts between 0 and 5),
  add constraint web_meta_delivery_shape check (
    (web_delivery_context is null and web_delivery_due_at is null)
    or (
      web_delivery_context is not null and jsonb_typeof(web_delivery_context)='object'
      and web_delivery_due_at is not null and web_delivery_attempts > 0
      and delivery_status = 'pending' and event_name is not null
      and ((event_name = 'ViewContent' and source_milestone = 'landing_view')
        or (event_name = 'InitiateCheckout' and source_milestone = 'account_created'))
      and source_milestone is not null
    )
  );

create index web_meta_recovery_due on public.atrio_meta_journey_events(web_delivery_due_at)
  where web_delivery_due_at is not null;
