-- The conversion returned to the ingestion worker is authoritative for CAPI.
-- Serialize distinct payments for one identified casino account, including
-- purchases that complete an existing lead. No historical row is rewritten.
create function private.classify_new_account_purchase() returns trigger
language plpgsql volatile security invoker set search_path = '' as $$
declare
  username text := btrim(new.purchase_player_username);
  numeric_login boolean := username ~ '^[+0-9[:space:]().-]+$';
  login_digits text := regexp_replace(username, '[^0-9]', '', 'g');
begin
  if tg_op = 'UPDATE' then
    if old.estado = 'purchase' and old.purchase_event_id <> '' then
      return new;
    end if;
  end if;
  if coalesce(new.purchase_gerencia_id, 0) <= 0 or nullif(username, '') is null
    or nullif(new.currency, '') is null
    or (numeric_login and login_digits = regexp_replace(new.phone, '[^0-9]', '', 'g')) then
    return new;
  end if;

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
  return new;
end;
$$;
revoke all on function private.classify_new_account_purchase() from public, anon, authenticated, service_role;

create trigger classify_new_account_purchase
before insert or update of estado, purchase_event_id on public.conversions
for each row when (new.estado = 'purchase' and new.purchase_event_id <> '')
execute function private.classify_new_account_purchase();
