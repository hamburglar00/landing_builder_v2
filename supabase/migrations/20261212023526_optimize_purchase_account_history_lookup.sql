-- Match purchases by casino login or by legacy phone in separate index scans.
-- The explicit nonempty predicates let PostgreSQL use the existing partial indexes.
create or replace function public.purchase_account_history(
  p_user_id uuid, p_currency text, p_gerencia_id integer, p_phone text, p_username text
) returns setof public.conversions
language sql stable security invoker set search_path = '' as $$
  with identity as (
    select regexp_replace(coalesce(p_phone,''), '[^0-9]', '', 'g') as phone,
           nullif(btrim(p_username),'') as login, nullif(upper(btrim(p_currency)),'') as currency
    where p_gerencia_id > 0
  )
  select c.*
  from identity i cross join public.conversions c
  where c.user_id = p_user_id and c.purchase_gerencia_id = p_gerencia_id
    and c.estado = 'purchase' and (i.currency is null or c.currency = i.currency)
    and c.purchase_player_username <> '' and c.purchase_player_username = i.login
    and (i.login !~ '^[+0-9[:space:]().-]+$'
      or regexp_replace(i.login, '[^0-9]', '', 'g') not in (i.phone,c.phone))

  -- A blank login cannot match the first branch. A phone-shaped login
  -- matching this phone is explicitly excluded by the first branch.
  union all

  select c.*
  from identity i cross join public.conversions c
  where c.user_id = p_user_id and c.purchase_gerencia_id = p_gerencia_id
    and c.estado = 'purchase' and (i.currency is null or c.currency = i.currency)
    and i.phone <> '' and c.phone <> '' and c.phone = i.phone
    and (
      nullif(btrim(c.purchase_player_username),'') is null
      or (btrim(c.purchase_player_username) ~ '^[+0-9[:space:]().-]+$'
        and regexp_replace(c.purchase_player_username, '[^0-9]', '', 'g') = i.phone)
    )
$$;
