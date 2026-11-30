-- Checking existing rows permits concurrent funnel inserts.
alter table public.entry_funnel_events validate constraint entry_funnel_events_phase_check;
