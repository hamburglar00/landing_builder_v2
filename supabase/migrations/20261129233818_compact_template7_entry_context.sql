-- Keep the authoritative assignment, access and rate-limit checks in one call.
-- The account endpoint needs the active template's access settings, not its UI assets.
create function public.resolve_template7_entry_context(
  p_landing_id uuid, p_landing_slug text, p_atrio_client_id uuid,
  p_advisor_id text, p_advisor_slug text, p_global_bucket_key text,
  p_start_bucket_key text, p_unbound_bucket_key text default null
)
returns table (
  status text, landing_id uuid, landing_name text, owner_user_id uuid, workspace_currency text,
  landing_config_raw jsonb, landing_config_published jsonb, target_provider text,
  atrio_client_id uuid, advisor_id text, advisor_slug text
)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  original record;
  template_name text;
  active_variant jsonb;
  variant_fields jsonb;
begin
  select * into strict original from public.resolve_template7_start_context(
    p_landing_id, p_landing_slug, p_atrio_client_id, p_advisor_id, p_advisor_slug,
    p_global_bucket_key, p_start_bucket_key, p_unbound_bucket_key
  );
  template_name := original.landing_config_raw ->> 'template';
  if original.status = 'ok' and template_name in ('template7', 'template9') then
    active_variant := original.landing_config_raw #> array['templateConfigs', template_name];
    -- Keep explicit JSON null distinct from a missing key (notably for legacy skins).
    select jsonb_object_agg(k, original.landing_config_raw -> k) filter (where original.landing_config_raw ? k),
           jsonb_object_agg(k, active_variant -> k) filter (where active_variant ? k)
    into landing_config_raw, variant_fields
    from unnest(array['template','ctaDestination','targetProvider','multiSkinCode',
                      'gatewayEntry','template7WhatsappEnabled']) as keys(k);
    if jsonb_typeof(active_variant) = 'object' then
      landing_config_raw := landing_config_raw || jsonb_build_object(
        'templateConfigs', jsonb_build_object(template_name, coalesce(variant_fields, '{}'::jsonb))
      );
    end if;
    select jsonb_object_agg(k, original.landing_config_published -> k)
      into landing_config_published
      from unnest(array['layout','tracking','gatewayEntry']) as keys(k)
      where original.landing_config_published ? k;
  elsif original.status = 'ok' then
    -- Old published landings can identify the template only in layout.template.
    landing_config_raw := original.landing_config_raw;
    landing_config_published := original.landing_config_published;
  end if;
  return query select original.status, original.landing_id, original.landing_name,
    original.owner_user_id, original.workspace_currency, landing_config_raw,
    landing_config_published, original.target_provider, original.atrio_client_id,
    original.advisor_id, original.advisor_slug;
end;
$$;

revoke all on function public.resolve_template7_entry_context(uuid,text,uuid,text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.resolve_template7_entry_context(uuid,text,uuid,text,text,text,text,text)
  to service_role;

notify pgrst, 'reload schema';
