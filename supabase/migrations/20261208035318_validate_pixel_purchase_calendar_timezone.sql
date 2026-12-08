create function private.validate_pixel_purchase_calendar_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.repeat_purchase_capi_window_days is not null then
    raise exception using
      errcode = 'PT409',
      message = 'El píxel usa el modo por día calendario. Recargá la página y volvé a editarlo.';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_timezone_names
    where lower(name) = lower(new.repeat_purchase_capi_calendar_timezone)
  ) then
    raise exception using
      errcode = 'PT422',
      message = 'Zona horaria inválida. Elegí una zona horaria de la lista.';
  end if;

  return new;
end;
$$;

revoke execute on function private.validate_pixel_purchase_calendar_timezone() from public, anon, authenticated;

create trigger validate_pixel_purchase_calendar_timezone
before insert or update of repeat_purchase_capi_calendar_timezone, repeat_purchase_capi_window_days
on public.conversions_pixel_configs
for each row
when (new.repeat_purchase_capi_calendar_timezone is not null)
execute function private.validate_pixel_purchase_calendar_timezone();
