-- A skipped milestone has no Meta attempt. An unmapped milestone has no event name.
alter table public.atrio_meta_journey_events
  alter column event_name drop not null,
  drop constraint atrio_meta_journey_events_delivery_status_check,
  add constraint atrio_meta_journey_events_delivery_status_check
    check (delivery_status in ('pending','sent','failed','skipped')),
  add constraint atrio_meta_journey_events_attempt_shape_check
    check (
      (delivery_status <> 'skipped' and event_name is not null)
      or (delivery_status = 'skipped' and request_payload is null
        and http_status is null and events_received is null)
    );
