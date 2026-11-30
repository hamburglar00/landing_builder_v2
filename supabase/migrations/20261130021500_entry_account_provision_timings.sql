-- Add only the account-provisioning timings; retain the installed collector's scope and limits.
-- Historical rows already satisfied the narrower check. Validate the broader check
-- in the next transaction so the history scan does not hold an exclusive table lock.
do $migration$
declare
  current_rule text;
  collector text := pg_get_functiondef('public.record_entry_funnel_events(uuid,uuid,integer,jsonb)'::regprocedure);
  phase_guard constant text := $guard$v_event->>'phase' not in ($guard$;
  phases constant text := $phases$'manager_lookup','provider_configuration','manager_authentication','player_create'$phases$;
begin
  select pg_get_expr(conbin, conrelid) into strict current_rule
  from pg_constraint
  where conrelid = 'public.entry_funnel_events'::regclass
    and conname = 'entry_funnel_events_phase_check' and contype = 'c';

  if (length(collector) - length(replace(collector, phase_guard, ''))) <> length(phase_guard) then
    raise exception 'Unexpected entry timing validation in record_entry_funnel_events';
  end if;

  execute replace(collector, phase_guard, phase_guard || phases || ',');
  execute format(
    'alter table public.entry_funnel_events drop constraint entry_funnel_events_phase_check,
     add constraint entry_funnel_events_phase_check check ((%s) or phase in (%s)) not valid',
    current_rule, phases
  );
end
$migration$;
