-- Read-only psql report for a single production T9 landing. See FUNNEL-HEALTH.md.
with settings as (
  select :'owner_id'::uuid as owner_id, :'landing_id'::uuid as landing_id,
    :'since'::timestamptz as since, :'until'::timestamptz as until,
    :'as_of'::timestamptz as as_of, :'grace'::interval as grace,
    :'manual_continue'::boolean as manual_continue
), candidates as (
  select distinct e.flow_id, e.attempt_id
  from public.:"events_table" e join settings s on e.owner_id = s.owner_id and e.landing_id = s.landing_id
  where e.template = 9 and e.environment = 'production'
    and e.event_name = 'cta_clicked' and e.attempt_id is not null
    and e.received_at >= s.since and e.received_at < s.until
    and s.since < s.until and s.until <= s.as_of and s.as_of <= now() and s.grace >= interval '0'
), attempts as (
  select c.flow_id, c.attempt_id,
    min(e.received_at) filter (where e.event_name = 'cta_clicked') as clicked_at,
    (array_agg(e.client_browser order by e.received_at,e.event_id) filter (where e.event_name = 'cta_clicked'))[1] as browser,
    (array_agg(e.client_device order by e.received_at,e.event_id) filter (where e.event_name = 'cta_clicked'))[1] as device,
    min(e.received_at) filter (where e.event_name = 'account_ready') as account_at,
    min(e.received_at) filter (where e.event_name = 'credentials_visible') as credentials_at,
    min(e.received_at) filter (where e.event_name = 'continue_clicked') as continued_at,
    min(e.received_at) filter (where e.event_name = 'login_confirmed') as login_at,
    min(e.received_at) filter (where e.event_name = 'chat_usable') as chat_at,
    coalesce(bool_or(e.source = 'synthetic'), false) as synthetic
  from candidates c cross join settings s
  join public.:"events_table" e on e.owner_id = s.owner_id and e.landing_id = s.landing_id
    and e.flow_id = c.flow_id and e.attempt_id = c.attempt_id
    and e.template = 9 and e.environment = 'production' and e.received_at <= s.as_of
  group by c.flow_id, c.attempt_id
)
select s.owner_id, s.landing_id, a.flow_id, a.attempt_id, coalesce(a.browser,'unknown') as browser,
       coalesce(a.device,'unknown') as device, a.clicked_at, a.account_at,
       a.credentials_at, a.continued_at, a.login_at, a.chat_at,
  case
    when a.synthetic then 'synthetic'
    when a.chat_at is not null and a.account_at is not null then 'chat_observed'
    when a.chat_at is not null or (a.account_at is null and (a.credentials_at is not null or a.login_at is not null))
      then 'missing_account_marker'
    when a.account_at is null and s.as_of - a.clicked_at < s.grace then 'within_observation_grace'
    when a.account_at is null then 'click_without_observed_account'
    when s.manual_continue and a.credentials_at is not null and a.continued_at is null
      then 'credentials_without_observed_continue'
    when s.as_of - greatest(a.continued_at, a.account_at) < s.grace then 'within_observation_grace'
    else 'account_without_observed_chat'
  end as observation
from attempts a cross join settings s
where a.clicked_at >= s.since and a.clicked_at < s.until
order by a.clicked_at, a.flow_id, a.attempt_id;
