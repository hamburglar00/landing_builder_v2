-- Collect only opted-in owners and observed T9 traffic. Run outside the signup path.
alter table public.notification_settings add column t9_journey_alerts_enabled boolean not null default false;

create table public.t9_journey_incidents (
  id bigint generated always as identity primary key,
  owner_id uuid not null, landing_id uuid not null references public.landings(id) on delete cascade,
  stage text not null check (stage in ('signup','chat')), affected integer not null,
  opened_at timestamptz not null default now(), recovered_at timestamptz
);
create unique index t9_journey_one_open on public.t9_journey_incidents(owner_id, landing_id, stage)
  where recovered_at is null;
create table public.t9_journey_alert_deliveries (
  id bigint generated always as identity primary key,
  incident_id bigint not null references public.t9_journey_incidents(id) on delete cascade,
  destination_id bigint not null references public.notification_telegram_destinations(id) on delete cascade,
  phase text not null check (phase in ('opened','recovered')), attempts smallint not null default 0,
  available_at timestamptz not null default now(), lease_id uuid, sent_at timestamptz,
  unique(incident_id, destination_id, phase)
);
alter table public.t9_journey_incidents enable row level security;
alter table public.t9_journey_alert_deliveries enable row level security;
revoke all on public.t9_journey_incidents, public.t9_journey_alert_deliveries from public, anon, authenticated;
grant select,insert,update,delete on public.t9_journey_incidents, public.t9_journey_alert_deliveries to service_role;
grant usage on sequence public.t9_journey_incidents_id_seq, public.t9_journey_alert_deliveries_id_seq to service_role;

create function public.evaluate_t9_journey_alerts() returns void
language plpgsql security invoker set search_path = '' as $$
declare g record; incident bigint; recovered bigint;
begin
  if not pg_try_advisory_xact_lock(hashtext('t9-journey-alert-evaluator')) then return; end if;
  for g in
    with attempts as (
      select e.owner_id,e.landing_id,e.flow_id,e.attempt_id,
        min(e.received_at) filter(where e.event_name='cta_clicked') clicked,
        min(e.received_at) filter(where e.event_name='account_ready') account,
        min(e.received_at) filter(where e.event_name='credentials_visible') credentials,
        min(e.received_at) filter(where e.event_name='continue_clicked') continued,
        min(e.received_at) filter(where e.event_name='login_confirmed') logged_in,
        min(e.received_at) filter(where e.event_name='chat_usable') chat,
        l.landing_config#>>'{gatewayEntry,mode}' landing_mode
      from public.notification_settings n
      join public.entry_funnel_events e on e.owner_id=n.user_id
      join public.landings l on l.id=e.landing_id and l.user_id=e.owner_id
      where n.enabled and n.channel='telegram' and n.t9_journey_alerts_enabled
        and e.template=9 and e.environment='production' and e.attempt_id is not null
        and e.received_at between now()-interval '35 minutes' and now()
      group by e.owner_id,e.landing_id,e.flow_id,e.attempt_id,l.landing_config#>>'{gatewayEntry,mode}'
      having not bool_or(e.source is not distinct from 'synthetic')
    ), stages as (
      select owner_id,landing_id,'signup' stage,clicked started,coalesce(account,credentials,logged_in,chat) finished from attempts
      union all
      select owner_id,landing_id,'chat',case when landing_mode in ('credentials','direct') then account
        else continued end,chat from attempts where account is not null or chat is not null
    ), samples as (
      select s.*, (select max(i.recovered_at) from public.t9_journey_incidents i where
        i.owner_id=s.owner_id and i.landing_id=s.landing_id and i.stage=s.stage) previous_recovery
      from stages s
    )
    select owner_id, landing_id, stage, max(finished) last_success,
      count(*) filter(where started between greatest(now()-interval '35 minutes',previous_recovery) and now()-interval '5 minutes'
        and finished is null) affected,
      count(*) filter(where finished >= greatest(now()-interval '35 minutes',previous_recovery)) successes
    from samples group by owner_id, landing_id, stage
  loop
    incident := null; recovered := null;
    update public.t9_journey_incidents i set recovered_at=g.last_success
      where i.owner_id=g.owner_id and i.landing_id=g.landing_id and i.stage=g.stage
        and i.recovered_at is null and g.last_success>i.opened_at returning id into recovered;
    if recovered is not null then
      insert into public.t9_journey_alert_deliveries(incident_id,destination_id,phase)
        select recovered,destination_id,'recovered' from public.t9_journey_alert_deliveries
        where incident_id=recovered and phase='opened' on conflict do nothing;
    elsif g.affected>=5 and g.successes=0 then
      insert into public.t9_journey_incidents(owner_id,landing_id,stage,affected)
        values(g.owner_id,g.landing_id,g.stage,g.affected) on conflict do nothing returning id into incident;
      if incident is not null then
        insert into public.t9_journey_alert_deliveries(incident_id,destination_id,phase)
          select incident,id,'opened' from public.notification_telegram_destinations
          where user_id=g.owner_id and is_active on conflict do nothing;
      end if;
    end if;
  end loop;
  delete from public.t9_journey_incidents where recovered_at<now()-interval '90 days';
end $$;

create function public.claim_t9_journey_alerts()
returns table(delivery_id bigint,lease uuid,chat_id text,landing text,stage text,phase text,affected integer)
language sql security invoker set search_path = '' as $$
  with eligible as (
    select d.id, dst.telegram_chat_id, l.name, i.stage, d.phase, i.affected
    from public.t9_journey_alert_deliveries d
    join public.t9_journey_incidents i on i.id=d.incident_id
    join public.landings l on l.id=i.landing_id and l.user_id=i.owner_id
    join public.notification_settings n on n.user_id=i.owner_id and n.enabled and n.t9_journey_alerts_enabled and n.channel='telegram'
    join public.notification_telegram_destinations dst on dst.id=d.destination_id and dst.user_id=i.owner_id and dst.is_active
    where d.sent_at is null and d.available_at<=now() and d.attempts<5
      and case when d.phase='opened' then i.recovered_at is null else exists(
        select 1 from public.t9_journey_alert_deliveries first_notice where first_notice.incident_id=i.id
          and first_notice.destination_id=d.destination_id and first_notice.phase='opened' and first_notice.sent_at is not null) end
    order by d.available_at,d.id limit 12 for update of d skip locked
  ), reserved as (
    update public.t9_journey_alert_deliveries d set lease_id=gen_random_uuid(),
      available_at=now()+interval '5 minutes',attempts=d.attempts+1
      from eligible e where e.id=d.id returning d.id,d.lease_id
  ) select r.id,r.lease_id,e.telegram_chat_id,e.name,e.stage,e.phase,e.affected from reserved r join eligible e on e.id=r.id;
$$;
revoke all on function public.evaluate_t9_journey_alerts(),public.claim_t9_journey_alerts() from public,anon,authenticated;
grant execute on function public.evaluate_t9_journey_alerts(),public.claim_t9_journey_alerts() to service_role;

create function public.cron_t9_journey_alerts() returns void
language plpgsql security definer set search_path = '' as $$
declare base_url text; secret text;
begin
  if not exists(select 1 from public.notification_settings where enabled and t9_journey_alerts_enabled and channel='telegram') then return; end if;
  select value into base_url from public.cron_config where key='sync_phones_url';
  select value into secret from public.cron_config where key='sync_phones_cron_secret';
  if nullif(secret,'') is null or base_url is null or base_url not like 'https://%/functions/v1/%' or base_url like '%REPLACE_%' then return; end if;
  perform net.http_post(url:=regexp_replace(base_url,'/functions/v1/[^/]+$','/functions/v1/t9-journey-alerts'),
    headers:='{"Content-Type":"application/json"}'::jsonb,body:=jsonb_build_object('cron_secret',secret),timeout_milliseconds:=50000);
end $$;
revoke all on function public.cron_t9_journey_alerts() from public,anon,authenticated;
grant execute on function public.cron_t9_journey_alerts() to service_role;
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('t9-journey-alerts','*/5 * * * *','select public.cron_t9_journey_alerts()');
  end if;
end $$;
