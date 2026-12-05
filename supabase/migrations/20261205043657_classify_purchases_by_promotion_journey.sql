alter table public.conversions add column purchase_journey_start_id uuid
  references public.conversions(id) on delete set null;
create index conversions_purchase_journey_start_idx on public.conversions (purchase_journey_start_id)
  where purchase_journey_start_id is not null;
comment on column public.conversions.purchase_journey_start_id is
  'ID of the conversion that received the first payment of the verified promotion. NULL for unlinked and older purchases.';
comment on column public.conversions.purchase_starts_legacy_journey is
  'The receiver verified the start of a promotional journey. Kept for compatibility with older ingestion workers.';

-- A phone in API2 belongs to a single player in a given agency. Some old
-- emitters put that phone in player_username until the casino login is known.
create function public.purchase_account_history(
  p_user_id uuid, p_currency text, p_gerencia_id integer, p_phone text, p_username text
) returns setof public.conversions
language sql stable security invoker set search_path = '' as $$
  with identity as (
    select regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g') as phone,
           nullif(btrim(p_username),'') as login, nullif(upper(btrim(p_currency)),'') as currency
  )
  select c.*
  from identity i cross join public.conversions c
  where c.user_id = p_user_id and p_gerencia_id > 0 and c.purchase_gerencia_id = p_gerencia_id
    and c.estado = 'purchase' and (i.currency is null or c.currency = i.currency)
    and (
      (c.purchase_player_username = i.login
        and (i.login !~ '^[+0-9[:space:]().-]+$'
          or regexp_replace(i.login, '[^0-9]', '', 'g') not in (i.phone,c.phone)))
      or (i.phone <> '' and c.phone = i.phone and (
        nullif(btrim(c.purchase_player_username),'') is null
        or (btrim(c.purchase_player_username) ~ '^[+0-9[:space:]().-]+$'
          and regexp_replace(c.purchase_player_username, '[^0-9]', '', 'g') = i.phone)
      ))
    )
$$;
revoke all on function public.purchase_account_history(uuid,text,integer,text,text) from public, anon, authenticated;
grant execute on function public.purchase_account_history(uuid,text,integer,text,text) to service_role;

-- Same priority as promoJourneyGerenciaId in the receiver. An actual Contact
-- carries the acquisition assignment even if a later Lead came from elsewhere.
create function private.purchase_acquisition_agency(c public.conversions) returns integer
language sql immutable security invoker set search_path = '' as $$
  select coalesce(
    case when c.assigned_gerencia_id > 0 and
      (nullif(btrim(c.contact_event_id),'') is not null or nullif(btrim(c.contact_payload_raw),'') is not null)
      then c.assigned_gerencia_id end,
    case when c.lead_gerencia_id > 0 then c.lead_gerencia_id end,
    case when c.assigned_gerencia_id > 0 then c.assigned_gerencia_id end)
$$;
revoke all on function private.purchase_acquisition_agency(public.conversions) from public, anon, authenticated, service_role;

-- Runs only as a trigger. Restrict every lookup to NEW.user_id. The owner
-- executes the internal lookup so clients need no new read privileges.
create or replace function private.classify_new_account_purchase() returns trigger
language plpgsql volatile security definer set search_path = '' as $$
declare
  username text := nullif(btrim(new.purchase_player_username), '');
  phone_digits text := regexp_replace(new.phone, '[^0-9]', '', 'g');
  known_agency boolean := coalesce(new.purchase_gerencia_id, 0) > 0;
  root_paid boolean;
begin
  if tg_op = 'UPDATE' then
    if old.estado = 'purchase' and old.purchase_event_id <> '' then return new; end if;
  end if;
  if nullif(new.currency, '') is null then return new; end if;
  if username ~ '^[+0-9[:space:]().-]+$' and regexp_replace(username,'[^0-9]','','g') = phone_digits then
    username := null;
  end if;
  if nullif(phone_digits, '') is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array('purchase-phone', new.user_id, new.currency, phone_digits)::text, 0));
  end if;
  if known_agency and username is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array(new.user_id, new.currency, new.purchase_gerencia_id, username)::text, 0));
  end if;

  if new.purchase_journey_start_id = new.id then
    -- The receiver promotes the verified Contact/Lead itself or creates the
    -- root from a verified WhatsApp Cloud assignment. The existing unique
    -- main-promo index and conditional lead update protect concurrent calls.
    if coalesce(new.promo_code,'') !~ '^[A-Za-z0-9]+-[A-Za-z0-9]+$'
      or (known_agency and private.purchase_acquisition_agency(new) <> new.purchase_gerencia_id)
    then raise exception using errcode = '23514', message = 'purchase_journey_scope_mismatch'; end if;
    new.purchase_type := 'first';
  elsif new.purchase_journey_start_id is not null then
    select c.estado = 'purchase' and c.purchase_event_id <> '' into root_paid
    from public.conversions c
    where c.id = new.purchase_journey_start_id and c.user_id = new.user_id and c.currency = new.currency
      and c.promo_code ~ '^[A-Za-z0-9]+-[A-Za-z0-9]+$'
      and (c.purchase_journey_start_id is null or c.purchase_journey_start_id = c.id)
      and (not known_agency or coalesce(nullif(c.purchase_gerencia_id,0),private.purchase_acquisition_agency(c),new.purchase_gerencia_id) = new.purchase_gerencia_id)
      and (username is null or nullif(btrim(c.purchase_player_username),'') is null
        or c.purchase_player_username = username
        or (btrim(c.purchase_player_username) ~ '^[+0-9[:space:]().-]+$'
          and regexp_replace(c.purchase_player_username,'[^0-9]','','g') = c.phone))
      and (nullif(phone_digits,'') is null or c.phone = '' or c.phone = phone_digits
        or (known_agency and username is not null and (
          c.purchase_player_username = username or exists (
            select from public.conversions paid
            where paid.purchase_journey_start_id = c.id and paid.user_id = new.user_id
              and paid.currency = new.currency and paid.estado = 'purchase' and paid.purchase_event_id <> ''
              and paid.purchase_gerencia_id = new.purchase_gerencia_id and paid.purchase_player_username = username
              and (username !~ '^[+0-9[:space:]().-]+$' or regexp_replace(username,'[^0-9]','','g') <> paid.phone)
          )
        )));
    if root_paid is not true then
      raise exception using errcode = '23514', message = 'purchase_journey_scope_mismatch';
    end if;
    new.purchase_type := 'repeat';
  elsif known_agency and username is not null then
    if exists (
      select from public.purchase_account_history(new.user_id,new.currency,new.purchase_gerencia_id,phone_digits,username) c
      where c.id <> new.id
    ) then new.purchase_type := 'repeat'; else new.purchase_type := 'first'; end if;
  elsif nullif(phone_digits, '') is not null and new.purchase_type = 'first'
    and not new.purchase_starts_legacy_journey and exists (
      select from public.conversions c
      where c.user_id = new.user_id and c.currency = new.currency
        and c.phone = phone_digits and c.estado = 'purchase' and c.id <> new.id
        and (not known_agency or c.purchase_gerencia_id = new.purchase_gerencia_id)
    ) then
    new.purchase_type := 'repeat';
  end if;
  return new;
end;
$$;
