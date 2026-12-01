-- Preserve the browser behavior of saved landings when the CAPI control splits.
with legacy_view_content as (
  select l.id
  from public.landings l
  join public.conversions_pixel_configs p
    on p.user_id = l.user_id
   and p.pixel_id = coalesce(nullif(btrim(l.pixel_id), ''), l.landing_config #>> '{tracking,pixelId}')
  left join public.conversions_config c on c.user_id = l.user_id
  cross join lateral (
    select coalesce(
      l.config->>'ctaDestination',
      l.config #>> array['templateConfigs', coalesce(l.config->>'template', 'template1'), 'ctaDestination']
    ) as destination
  ) scope
  where coalesce(l.config->>'sendViewContentPixel', '') = ''
    and nullif(p.meta_access_token, '') is not null
    and (c.capi_workspace_settings ->> l.workspace_currency) is distinct from 'false'
    and (
      (scope.destination = 'atrio' and p.send_atrio_view_content)
      or (p.send_whatsapp_view_content and (
        scope.destination = 'whatsapp'
        or (scope.destination is null and coalesce(l.config->>'template', 'template1') not in ('template7', 'template8', 'template9'))
      ))
    )
)
update public.landings l
set config = jsonb_set(coalesce(l.config, '{}'::jsonb), '{sendViewContentPixel}', 'true'::jsonb)
from legacy_view_content
where l.id = legacy_view_content.id;
