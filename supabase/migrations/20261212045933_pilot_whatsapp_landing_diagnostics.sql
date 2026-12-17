set local lock_timeout = '3s';

do $$
declare
  event_names constant text := $list$'wa_cta_tapped', 'wa_form_opened', 'wa_form_submitted', 'wa_form_skipped', 'wa_form_invalid', 'wa_name_focus', 'wa_name_valid', 'wa_phone_focus', 'wa_phone_valid', 'wa_email_focus', 'wa_email_valid'$list$;
  owner_check constant text := $guard$if v_owner is null or coalesce(nullif(v_config->>'template',''),'template1') <> 'template' || p_template::text then return false; end if;$guard$;
  pilot_check constant text := $guard$
  if (v_owner <> '61f91ec8-9fe1-4831-9ab0-ba899f1fedec'::uuid
      or p_template not in (1,2,3,4,5,6,10)
      or (p_template <> 10 and v_config->>'ctaDestination' = 'atrio'))
      and exists (select 1 from jsonb_array_elements(p_events) e where left(e->>'name', 3) = 'wa_')
    then return false;
  end if;$guard$;
  definition text := pg_get_functiondef('public.record_entry_funnel_events(uuid,uuid,integer,jsonb)'::regprocedure);
  original_constraint text;
begin
  -- Respect the current check (including previously added telemetry families).
  select pg_get_expr(conbin, conrelid) into strict original_constraint
  from pg_constraint
  where conrelid = 'public.entry_funnel_events'::regclass
    and conname = 'entry_funnel_events_event_name_check';

  if (length(definition) - length(replace(definition, owner_check, ''))) <> length(owner_check) then
    raise exception 'Unexpected entry funnel ownership validation';
  end if;
  execute replace(definition, owner_check, owner_check || pilot_check);

  alter table public.entry_funnel_events drop constraint entry_funnel_events_event_name_check;
  execute format(
    -- The replaced check already proved that every existing row satisfies
    -- the broader predicate. Enforce it on writes without rescanning the table.
    'alter table public.entry_funnel_events add constraint entry_funnel_events_event_name_check check ((%s) or event_name in (%s)) not valid',
    original_constraint, event_names
  );
end $$;
