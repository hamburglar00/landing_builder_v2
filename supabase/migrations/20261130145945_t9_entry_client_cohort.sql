-- Coarse server-derived diagnostics on the existing collector insert. No historical backfill.
alter table public.entry_funnel_events
  add column client_browser text,
  add column client_device text;
alter table public.entry_funnel_events
  alter column client_browser set default (
    case when nullif(current_setting('request.headers', true),'')::jsonb->>'x-entry-client-browser'
                   in ('facebook','instagram','chrome','safari','other') then
              nullif(current_setting('request.headers', true),'')::jsonb->>'x-entry-client-browser'
         else 'unknown' end
  ),
  alter column client_device set default (
    case when nullif(current_setting('request.headers', true),'')::jsonb->>'x-entry-client-device'
                   in ('android','ios','desktop') then
              nullif(current_setting('request.headers', true),'')::jsonb->>'x-entry-client-device'
         else 'unknown' end
  );
