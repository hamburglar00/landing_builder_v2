-- The independent CAPI ledger can precede its conversion (a landing view, or a
-- successful account registration). Keep both writes independent and resolve those
-- relationships on read. A missing historical payload means it was never captured.
alter table public.atrio_meta_journey_events
  add column conversion_id uuid references public.conversions(id) on delete set null,
  add column source_milestone text,
  add column view_click_fingerprint text check (view_click_fingerprint ~ '^[a-f0-9]{64}$'),
  add column input_payload jsonb,
  add column request_payload jsonb,
  add column response_payload jsonb;

create index atrio_meta_journey_conversion_idx on public.atrio_meta_journey_events(conversion_id)
  where conversion_id is not null;

alter table public.conversions add column view_content_event_id text
  check (view_content_event_id ~ '^[a-f0-9]{64}$');
create index conversions_view_content_owner_idx on public.conversions
  (user_id, landing_id, view_content_event_id, created_at, id)
  where view_content_event_id is not null and purchase_type is distinct from 'repeat';

-- The ledger is still service-role only. This private, scoped reader returns only
-- projected evidence belonging to an actual conversion visible to the caller.
create function conversions_read.capi_traces(p_ids uuid[])
returns table(conversion_id uuid, capi_traces jsonb, mkt_username_requested_at timestamptz, mkt_username_sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
with authorized as materialized (
  select c.id, c.user_id, c.landing_id, c.view_content_event_id, c.promo_code, c.fbc, c.conversation_started_event_id,
         c.purchase_type, coalesce(nullif(c.pixel_id,''), c.meta_pixel_id) as pixel_id
  from public.conversions c
  where cardinality(p_ids) between 1 and 100 and c.id = any(p_ids)
    and (select auth.uid()) is not null
    and (c.user_id = (select auth.uid()) or exists (
      select from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'
    ))
), leads as materialized (
  select c.id as conversion_id, i.id as inbox_id, i.user_id, i.action_event_id, i.mkt_username_requested_at, i.mkt_username_sent_at
  from authorized c join public.conversion_inbox i on i.conversion_id=c.id and i.user_id=c.user_id
  where i.action='LEAD' and i.status='processed'
), historical_ids as (
  -- A tab can perform several CTAs but its ViewContent was emitted only once.
  -- Limit globally to the first matching CTA, including when it is outside this batch.
  select c.id, c.view_content_event_id as event_id, 'landing_view' as milestone
  from authorized c
  where c.view_content_event_id is not null and nullif(c.fbc,'') is not null and c.purchase_type is distinct from 'repeat'
    and c.id = (select first_cta.id from public.conversions first_cta
      where first_cta.user_id=c.user_id and first_cta.landing_id=c.landing_id
        and first_cta.view_content_event_id=c.view_content_event_id
        and first_cta.fbc=c.fbc
        and coalesce(nullif(first_cta.pixel_id,''),first_cta.meta_pixel_id)=c.pixel_id
        and first_cta.purchase_type is distinct from 'repeat'
      order by first_cta.created_at, first_cta.id limit 1)
  union all
  -- The filtered unique index conversions_user_main_promo_code_uidx guarantees a
  -- single main row for this exact promo. Rebuys may also carry the promo.
  select c.id, encode(sha256(convert_to(c.user_id::text||':InitiateCheckout::'||r.provider_account_id::text,'UTF8')),'hex'),
         'account_created'
  from authorized c join public.conversion_account_registrations r
    on r.user_id=c.user_id and r.landing_id=c.landing_id and r.promo_code=c.promo_code
  where c.purchase_type is distinct from 'repeat' and c.promo_code ~ '^[A-Za-z0-9]+-[A-Za-z0-9]+$'
  union all
  select l.conversion_id, encode(sha256(convert_to(k.prefix||':'||l.user_id::text||':'||l.inbox_id::text,'UTF8')),'hex'),
         k.milestone
  from leads l cross join (values
    ('whatsapp-requested','username_requested'),('whatsapp-mkt-username','username_sent')
  ) k(prefix,milestone)
  union all
  -- handleLead uses the producer's action_event_id for a first message, or the
  -- persisted conversation_started_event_id when it generates the ID itself.
  select distinct c.id, encode(sha256(convert_to('whatsapp-first_message:'||c.user_id::text||':'||
    coalesce(nullif(l.action_event_id,''), nullif(c.conversation_started_event_id,'')),'UTF8')),'hex'),
    'first_message'
  from leads l join authorized c on c.id=l.conversion_id
  where not exists (select from public.conversion_inbox other
    where other.user_id=l.user_id and other.action='LEAD' and other.status='processed'
      and l.action_event_id<>'' and other.action_event_id=l.action_event_id and other.conversion_id<>c.id)
), matched as (
  select c.id, e as event, e.source_milestone as milestone from authorized c
  join public.atrio_meta_journey_events e
    on e.conversion_id=c.id and e.user_id=c.user_id and e.landing_id=c.landing_id
  union all
  select c.id, e, coalesce(e.source_milestone,h.milestone) from historical_ids h
  join authorized c on c.id=h.id
  join public.atrio_meta_journey_events e on e.event_id=h.event_id and e.conversion_id is null
    and e.user_id=c.user_id and e.landing_id=c.landing_id and e.pixel_id=c.pixel_id
    and (h.milestone <> 'account_created' or e.event_name='InitiateCheckout')
    and (h.milestone <> 'landing_view' or (
      e.event_name='ViewContent' and e.view_click_fingerprint =
        encode(sha256(convert_to(c.user_id::text||':'||c.landing_id::text||':'||c.fbc,'UTF8')),'hex')
    ))
), traces as (
  select m.id, jsonb_agg(jsonb_build_object(
    'event_name',(m.event).event_name,'event_id',(m.event).event_id,'event_time',(m.event).event_time,
    'source_milestone',m.milestone,'delivery_status',(m.event).delivery_status,
    'http_status',(m.event).http_status,'events_received',(m.event).events_received,
    'input_payload',(m.event).input_payload,'request_payload',(m.event).request_payload,'response_payload',(m.event).response_payload
  ) order by (m.event).event_time,
    case m.milestone when 'landing_view' then 1 when 'first_message' then 2
      when 'username_requested' then 3 when 'account_created' then 4 when 'username_sent' then 5 else 0 end,
    (m.event).event_id) as events from matched m group by m.id
), milestones as (
  select l.conversion_id, min(l.mkt_username_requested_at) as requested_at, min(l.mkt_username_sent_at) as sent_at
  from leads l group by l.conversion_id
)
select c.id, coalesce(t.events,'[]'::jsonb), m.requested_at, m.sent_at from authorized c
left join traces t on t.id=c.id left join milestones m on m.conversion_id=c.id
$$;
revoke all on function conversions_read.capi_traces(uuid[]) from public, anon, authenticated;
grant execute on function conversions_read.capi_traces(uuid[]) to authenticated;

create function public.read_conversion_capi_traces(p_ids uuid[])
returns table(conversion_id uuid, capi_traces jsonb, mkt_username_requested_at timestamptz, mkt_username_sent_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from conversions_read.capi_traces(p_ids) $$;
revoke all on function public.read_conversion_capi_traces(uuid[]) from public, anon, authenticated;
grant execute on function public.read_conversion_capi_traces(uuid[]) to authenticated;
