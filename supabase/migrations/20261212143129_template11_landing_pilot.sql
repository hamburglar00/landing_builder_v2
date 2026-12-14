-- Only the pilot owner can publish Template 11 or override per-landing events.
create policy "Template 11 pilot on landing insert"
on public.landings as restrictive for insert to authenticated
with check (
  user_id = '61f91ec8-9fe1-4831-9ab0-ba899f1fedec'::uuid
  or (coalesce(config ->> 'template', '') <> 'template11'
      and coalesce(landing_config #>> '{layout,template}', '') <> '11'
      and coalesce(jsonb_typeof(config -> 'metaMatrix'), 'null') = 'null'
      and coalesce(jsonb_typeof(landing_config #> '{tracking,metaMatrix}'), 'null') = 'null')
);

create policy "Template 11 pilot on landing update"
on public.landings as restrictive for update to authenticated using (true)
with check (
  user_id = '61f91ec8-9fe1-4831-9ab0-ba899f1fedec'::uuid
  or (coalesce(config ->> 'template', '') <> 'template11'
      and coalesce(landing_config #>> '{layout,template}', '') <> '11'
      and coalesce(jsonb_typeof(config -> 'metaMatrix'), 'null') = 'null'
      and coalesce(jsonb_typeof(landing_config #> '{tracking,metaMatrix}'), 'null') = 'null')
);

set local lock_timeout = '3s';
alter table public.conversions add column landing_meta_matrix jsonb;

alter table public.atrio_meta_journey_events
  drop constraint atrio_meta_journey_events_event_name_check,
  add constraint atrio_meta_journey_events_event_name_check
    check (event_name in ('ViewContent','Contact','Lead','CompleteRegistration','InitiateCheckout','Purchase')) not valid;

alter table public.entry_funnel_events
  drop constraint entry_funnel_events_template_check,
  add constraint entry_funnel_events_template_check check (template between 1 and 11) not valid;

do $$
declare
  definition text := pg_get_functiondef('public.record_entry_funnel_events(uuid,uuid,integer,jsonb)'::regprocedure);
  templates constant text := 'p_template not in (1,2,3,4,5,6,7,8,9,10)';
  whatsapp_templates constant text := 'p_template not in (1,2,3,4,5,6,10)';
  channel_guard constant text := '(p_template <> 10 and';
  owner_guard constant text := 'if v_owner is null or';
begin
  if strpos(definition, templates) = 0 or strpos(definition, whatsapp_templates) = 0
     or strpos(definition, channel_guard) = 0 or strpos(definition, owner_guard) = 0 then
    raise exception 'Unexpected entry funnel validation';
  end if;
  definition := replace(definition, templates, 'p_template not in (1,2,3,4,5,6,7,8,9,10,11)');
  definition := replace(definition, whatsapp_templates, 'p_template not in (1,2,3,4,5,6,10,11)');
  definition := replace(definition, channel_guard, '(p_template not in (10,11) and');
  definition := replace(definition, owner_guard, 'if v_owner is null or (p_template = 11 and v_owner <> ''61f91ec8-9fe1-4831-9ab0-ba899f1fedec''::uuid) or');
  execute definition;
end $$;

-- The per-agency allowance counts accepted attempts, not individual retries.
-- A marker serializes concurrent grants for the same attempt before the agency bucket is touched.
create function public.consume_t11_agency_slot(p_agency_key text, p_attempt_key text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if p_agency_key is null or p_attempt_key is null or p_agency_key = p_attempt_key
    or p_agency_key !~ '^[0-9a-f]{64}$' or p_attempt_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid rate limit arguments';
  end if;

  insert into public.template7_rate_limit_buckets as b (bucket_key, hits, expires_at, updated_at)
  values (p_attempt_key, 1, v_now + interval '24 hours', v_now)
  on conflict (bucket_key) do update set expires_at = excluded.expires_at, updated_at = excluded.updated_at
  where b.expires_at <= v_now;

  if not found then return true; end if;

  insert into public.template7_rate_limit_buckets as b (bucket_key, hits, expires_at, updated_at)
  values (p_agency_key, 1, v_now + interval '1 hour', v_now)
  on conflict (bucket_key) do update set
    hits = case when b.expires_at <= v_now then 1 else b.hits + 1 end,
    expires_at = case when b.expires_at <= v_now then excluded.expires_at else b.expires_at end,
    updated_at = v_now
  where b.expires_at <= v_now or b.hits < 600;

  if found then return true; end if;
  delete from public.template7_rate_limit_buckets where bucket_key = p_attempt_key;
  return false;
end;
$$;

revoke all on function public.consume_t11_agency_slot(text, text) from public, anon, authenticated;
grant execute on function public.consume_t11_agency_slot(text, text) to service_role;
