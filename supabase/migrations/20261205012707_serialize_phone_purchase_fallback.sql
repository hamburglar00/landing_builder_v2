-- Only a successfully matched acquisition journey can start another first
-- purchase for a legacy sender that has yet to identify the casino account.
alter table public.conversions
  add column purchase_starts_legacy_journey boolean not null default false;
comment on column public.conversions.purchase_starts_legacy_journey is
  'A verified promotional journey selected by ingestion before a casino account was identified.';

create or replace function private.classify_new_account_purchase() returns trigger
language plpgsql volatile security invoker set search_path = '' as $$
declare
  username text := btrim(new.purchase_player_username);
  numeric_login boolean := username ~ '^[+0-9[:space:]().-]+$';
  login_digits text := regexp_replace(username, '[^0-9]', '', 'g');
  phone_digits text := regexp_replace(new.phone, '[^0-9]', '', 'g');
  known_agency boolean := coalesce(new.purchase_gerencia_id, 0) > 0;
  known_account boolean := known_agency and nullif(username, '') is not null
    and not (numeric_login and login_digits = phone_digits);
begin
  if tg_op = 'UPDATE' then
    if old.estado = 'purchase' and old.purchase_event_id <> '' then
      return new;
    end if;
  end if;
  if nullif(new.currency, '') is null then return new; end if;

  -- A phone-only payment can see a purchase with a known account. Both
  -- writers therefore acquire the phone lock first, even across agencies
  -- (older senders can omit the agency entirely). This lock is only a fence:
  -- the lookup below still applies the receiving agency whenever known.
  if nullif(phone_digits, '') is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array('purchase-phone', new.user_id, new.currency, phone_digits)::text, 0));
  end if;
  if known_account then
    perform pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array(new.user_id, new.currency, new.purchase_gerencia_id, username)::text, 0));
    if exists (
      select 1 from public.conversions c
      where c.user_id = new.user_id and c.currency = new.currency
        and c.purchase_gerencia_id = new.purchase_gerencia_id
        and c.purchase_player_username = username and c.purchase_player_username <> ''
        and c.estado = 'purchase' and c.id <> new.id
        and (not numeric_login or c.phone <> login_digits)
    ) then
      new.purchase_type := 'repeat';
    else
      new.purchase_type := 'first';
    end if;
  elsif nullif(phone_digits, '') is not null and new.purchase_type = 'first'
    and not new.purchase_starts_legacy_journey then
    if exists (
      select 1 from public.conversions c
      where c.user_id = new.user_id and c.currency = new.currency
        and c.phone = phone_digits and c.estado = 'purchase' and c.id <> new.id
        and (not known_agency or c.purchase_gerencia_id = new.purchase_gerencia_id)
    ) then
      new.purchase_type := 'repeat';
    end if;
  end if;
  return new;
end;
$$;
