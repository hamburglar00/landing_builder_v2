-- The private editor and the authenticated write path share the same ownership boundary.
create function public.guard_private_atrio_entry_experiment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  draft jsonb := coalesce(new.config::jsonb -> 'entryExperimentMask','0'::jsonb);
  published jsonb := coalesce(new.landing_config::jsonb -> 'entryExperimentMask','0'::jsonb);
  old_draft jsonb := '0';
  old_published jsonb := '0';
begin
  if tg_op = 'UPDATE' then
    old_draft := coalesce(old.config::jsonb -> 'entryExperimentMask','0'::jsonb);
    old_published := coalesce(old.landing_config::jsonb -> 'entryExperimentMask','0'::jsonb);
    if new.user_id = old.user_id and draft = old_draft and published = old_published then return new; end if;
  end if;
  if draft = '0'::jsonb and published = '0'::jsonb and old_draft = '0'::jsonb and old_published = '0'::jsonb then return new; end if;
  if jsonb_typeof(draft) <> 'number' or draft::text !~ '^[0-7]$' or
     jsonb_typeof(published) <> 'number' or published::text !~ '^[0-7]$' then
    raise exception 'invalid experiment configuration' using errcode='22023';
  end if;
  if not exists (select 1 from auth.users u where u.id=new.user_id and lower(u.email)='goldencajeros@gmail.com' and u.email_confirmed_at is not null)
     or (auth.uid() is distinct from new.user_id and not (coalesce(auth.role(),'')='service_role' and draft=old_draft and published=draft)) then
    raise exception 'private experiment configuration' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_private_atrio_entry_experiment() from public, anon, authenticated;
create trigger guard_private_atrio_entry_experiment before insert or update of config, landing_config, user_id on public.landings
for each row execute function public.guard_private_atrio_entry_experiment();

alter table public.entry_funnel_events add column experiment_cohort text;
alter table public.entry_funnel_events alter column experiment_cohort set default
  nullif(nullif(current_setting('request.headers', true),'')::jsonb->>'x-entry-experiment-cohort','');
alter table public.entry_funnel_events add constraint entry_funnel_experiment_cohort_valid check
  (experiment_cohort is null or case when experiment_cohort ~ '^v1-[1-7]-[0-7]$' then
    (substr(experiment_cohort,4,1)::integer & right(experiment_cohort,1)::integer) = right(experiment_cohort,1)::integer
   else false end);

alter table public.entry_funnel_events drop constraint entry_funnel_events_event_name_check;
alter table public.entry_funnel_events add constraint entry_funnel_events_event_name_check
  check(event_name in (
    'navigation_started', 'phone_at_click', 'phone_wait_completed', 'wallet_result',
    'welcome_visible', 'wallet_visible', 'wallet_copy_ready', 'early_bank_visible', 'early_bank_copied', 'safari_open_attempt', 'external_browser_arrived', 'telemetry_loss', 'page_visible', 'form_visible',
    'name_focus', 'name_started', 'name_valid', 'skin_selected',
    'whatsapp_field_visible', 'whatsapp_field_focus', 'whatsapp_field_started', 'whatsapp_form_submitted',
    'cta_clicked', 'destination_ready', 'account_ready', 'login_confirmed', 'gateway_loaded',
    'iframe_loaded', 'chat_bootstrap_ready', 'welcome_ready', 'wallet_ready', 'chat_usable', 'chat_ready',
    'entry_error', 'visibility_hidden', 'resumed', 'stage_timing', 'casino_account_ready', 'entry_retry',
    'attempt_started', 'cta_available', 'outbound_requested',
    'credentials_visible', 'continue_clicked', 'access_ready'
  ));
