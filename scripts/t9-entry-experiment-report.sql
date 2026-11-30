-- Replace the landing and dates for the experiment. One row per active switch combination.
-- The control is selected_mask = 0 within the SAME enabled_mask. A visible button and a successful copy are counted separately.
with settings as (
  select '8603832e-cec5-4e6f-a24c-6221bc7e0736'::uuid as landing_id,
         now() - interval '7 days' as since, now() as until
), visits as (
  select e.flow_id, min(e.experiment_cohort) as cohort,
    bool_or(e.event_name = 'cta_clicked') as submitted,
    bool_or(e.event_name = 'account_ready') as created_or_recovered,
    bool_or(e.event_name = 'credentials_visible') as credentials,
    bool_or(e.event_name = 'continue_clicked') as continued,
    bool_or(e.event_name = 'early_bank_visible') as early_bank,
    bool_or(e.event_name = 'early_bank_copied') as early_copy,
    bool_or(e.event_name = 'safari_open_attempt') as safari_attempt,
    bool_or(e.event_name = 'external_browser_arrived') as arrived,
    bool_or(e.event_name = 'chat_usable') as chat,
    bool_or(e.event_name = 'wallet_copy_ready') as chat_copy_available
  from public.entry_funnel_events e join settings s on s.landing_id=e.landing_id
  where e.template=9 and e.environment='production' and e.received_at>=s.since and e.received_at<s.until
  group by e.flow_id
  having bool_or(e.event_name='form_visible' and e.experiment_cohort is not null)
    and count(distinct e.experiment_cohort)=1
    and not bool_or(e.source is not distinct from 'synthetic')
)
select split_part(cohort,'-',2)::int as enabled_mask,split_part(cohort,'-',3)::int as selected_mask,
  count(*) as observed_visits,
  count(*) filter(where submitted) as submitted,
  count(*) filter(where created_or_recovered) as account_ready,
  count(*) filter(where credentials) as credentials_visible,
  count(*) filter(where continued) as continue_clicked,
  count(*) filter(where early_bank) as early_bank_visible,
  count(*) filter(where early_copy) as early_bank_copied,
  count(*) filter(where safari_attempt) as safari_open_attempts,
  count(*) filter(where arrived) as external_browser_arrivals,
  count(*) filter(where chat) as chat_usable,
  count(*) filter(where chat_copy_available) as wallet_copy_ready
from visits group by cohort order by enabled_mask,selected_mask;
