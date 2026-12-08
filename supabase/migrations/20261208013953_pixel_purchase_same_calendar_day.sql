alter table public.conversions_pixel_configs
  add column repeat_purchase_capi_calendar_timezone text,
  add constraint conversions_pixel_configs_repeat_calendar_check check (
    repeat_purchase_capi_calendar_timezone is null
    or (
      repeat_purchase_capi_window_days is null
      and length(repeat_purchase_capi_calendar_timezone) between 1 and 100
    )
  );

comment on column public.conversions_pixel_configs.repeat_purchase_capi_calendar_timezone is
  'IANA timezone for sending repeat purchases only on the first purchase calendar date.';
