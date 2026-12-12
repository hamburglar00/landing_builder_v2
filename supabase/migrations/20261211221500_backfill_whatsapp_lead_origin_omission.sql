-- Restore the legacy Lead delivery status from an explicitly linked omission.
-- The existing trace remains the source of the reason and delivery evidence.
update public.conversions as c
set lead_status_capi = 'skipped_not_meta_ads'
where coalesce(c.lead_status_capi, '') = ''
  and c.internal_events_version = 1
  and c.from_meta_ads is false
  and nullif(c.lead_event_id, '') = c.conversation_started_event_id
  and left(c.lead_attribution_status, 6) = 'promo_'
  and coalesce(c.atrio_id, '') = ''
  and coalesce(c.lead_atrio_id, '') = ''
  and lower(btrim(coalesce(c.source_platform, ''))) <> 'whatsapp_cloud_api'
  and exists (
    select 1
    from public.atrio_meta_journey_events as e
    where e.conversion_id = c.id
      and e.user_id = c.user_id
      and e.landing_id = c.landing_id
      and e.source_milestone = 'first_message'
      and e.event_name = 'Lead'
      and e.event_time = c.lead_event_time
      and e.delivery_status = 'skipped'
      and e.response_payload->>'reason' = 'origin_filtered'
  )
  and not exists (
    select 1
    from public.atrio_meta_journey_events as attempt
    where attempt.conversion_id = c.id
      and attempt.user_id = c.user_id
      and attempt.landing_id = c.landing_id
      and attempt.event_name = 'Lead'
      and attempt.delivery_status <> 'skipped'
  );
