-- Template 9, Denis. Read-only. Set the dates and landing for the comparison.
-- Change both the table and landing for NexoBet. Use separate, equal windows for each release.
-- Stages 01 and 04 count form views (one per navigation). The others count submitted attempts.
-- Missing telemetry counts toward eligible, not observed. Unknown source is a separate cohort.
with settings as (
  select '8603832e-cec5-4e6f-a24c-6221bc7e0736'::uuid as landing_id,
         now() - interval '7 days' as since, now() as until
), events as materialized (
  select e.event_id,e.flow_id,e.attempt_id,e.navigation_id,e.engine,e.release,e.source,
    e.event_name,e.elapsed_ms,e.navigation_elapsed_ms,e.received_at
  from public.entry_funnel_events e join settings s on e.landing_id=s.landing_id
  where e.template=9 and e.received_at>=s.since and e.received_at<s.until
    and e.environment='production' and e.event_name in ('form_visible','cta_clicked','account_ready',
      'credentials_visible','continue_clicked','login_confirmed','chat_usable','wallet_visible','wallet_copy_ready')
), forms as (
  select distinct on (flow_id,navigation_id)
    flow_id,navigation_id,engine,release,source,elapsed_ms,navigation_elapsed_ms
  from events where event_name='form_visible' and navigation_id is not null
  order by flow_id,navigation_id,elapsed_ms,received_at,event_id
), clicks as (
  select distinct on (flow_id,attempt_id)
    flow_id,attempt_id,navigation_id,engine,release,source,elapsed_ms as submit
  from events where event_name='cta_clicked' and attempt_id is not null
  order by flow_id,attempt_id,elapsed_ms,received_at,event_id
), milestones as (
  select c.flow_id,c.attempt_id,
    min(e.elapsed_ms) filter(where e.event_name='account_ready') as account,
    min(e.elapsed_ms) filter(where e.event_name='credentials_visible') as credentials,
    min(e.elapsed_ms) filter(where e.event_name='continue_clicked') as tap,
    min(e.elapsed_ms) filter(where e.event_name='login_confirmed') as login,
    min(e.elapsed_ms) filter(where e.event_name='chat_usable') as chat,
    min(e.elapsed_ms) filter(where e.event_name='wallet_visible') as card,
    min(e.elapsed_ms) filter(where e.event_name='wallet_copy_ready') as copy
  from clicks c join events e on e.flow_id=c.flow_id and e.attempt_id=c.attempt_id and e.elapsed_ms>=c.submit
    and (e.engine,e.release,e.source) is not distinct from (c.engine,c.release,c.source)
  group by c.flow_id,c.attempt_id
), finish as (
  select c.*,f.elapsed_ms as form,m.account,m.credentials,m.tap,m.chat,m.card,
    case when login is not null and chat is not null and copy is not null
    then greatest(login,chat,copy) end as ready
  from clicks c left join milestones m using(flow_id,attempt_id)
  left join forms f on f.flow_id=c.flow_id and f.navigation_id=c.navigation_id and f.elapsed_ms<=c.submit
    and (f.engine,f.release,f.source) is not distinct from (c.engine,c.release,c.source)
), spans as (
  select engine,release,source,'01_open_to_form'::text as stage,navigation_elapsed_ms as ms from forms
  union all
  -- Carry the original form clock across retries. A completed attempt from a different
  -- landing navigation or cohort cannot fill in a missing completion for this view.
  select f.engine,f.release,f.source,'04_form_to_chat_and_copy',min(j.ready)-f.elapsed_ms
  from forms f left join finish j on j.flow_id=f.flow_id and j.navigation_id=f.navigation_id and j.form=f.elapsed_ms
    and (j.engine,j.release,j.source) is not distinct from (f.engine,f.release,f.source)
  group by f.flow_id,f.navigation_id,f.engine,f.release,f.source,f.elapsed_ms
  union all
  select engine,release,source,stage,ms from finish cross join lateral (values
    ('02_submit_to_credentials', credentials-submit),
    ('03_continue_to_chat_and_copy',ready-tap),
    ('05_user_before_submit',submit-form),
    ('06_user_reading',tap-credentials),
    -- Two waits actually experienced by the visitor, measured on the SAME attempt.
    ('07_wait_while_not_typing_or_reading',case when ready>=tap and tap>=credentials
        then (credentials-submit)+(ready-tap) end),
    ('08_submit_to_account',account-submit),
    ('09_submit_to_chat',chat-submit),
    ('10_submit_to_card_visible',card-submit)
  ) m(stage,ms)
)
select engine,release,source,stage,count(*) as eligible,count(ms) filter(where ms>=0) as observed,
  round((percentile_cont(.5) within group(order by ms) filter(where ms>=0))::numeric) as p50_ms,
  round((percentile_cont(.9) within group(order by ms) filter(where ms>=0))::numeric) as p90_ms,
  case when stage='04_form_to_chat_and_copy' then count(*) filter(where ms between 0 and 5000) end as at_most_5s
from spans group by engine,release,source,stage order by engine,release,source,stage;
