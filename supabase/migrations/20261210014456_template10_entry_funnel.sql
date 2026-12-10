-- Template 10 records the same entry diagnostics as the other WhatsApp templates.
alter table public.entry_funnel_events
  drop constraint entry_funnel_events_template_check,
  add constraint entry_funnel_events_template_check check (template between 1 and 10);

do $$
declare
  definition text := pg_get_functiondef('public.record_entry_funnel_events(uuid,uuid,integer,jsonb)'::regprocedure);
  old_templates constant text := 'p_template not in (1,2,3,4,5,6,7,8,9)';
begin
  if (length(definition) - length(replace(definition, old_templates, ''))) <> length(old_templates) then
    raise exception 'Unexpected collector template validation; review migration';
  end if;
  execute replace(definition, old_templates, 'p_template not in (1,2,3,4,5,6,7,8,9,10)');
end $$;
