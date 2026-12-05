alter table public.conversions
  add column pbadmin_user_name text,
  add column purchase_pbadmin_user_name text,
  add column purchase_pbadmin_journey_id uuid references public.conversions(id) on delete set null;

create index conversions_pbadmin_purchase_journey_idx
  on public.conversions (purchase_pbadmin_journey_id, user_id)
  where purchase_pbadmin_journey_id is not null and estado = 'purchase';

create function private.protect_pbadmin_reporting_context() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.purchase_pbadmin_journey_id is null and new.pbadmin_user_name is null
        and new.purchase_pbadmin_user_name is null then return new; end if;
    elsif (new.purchase_pbadmin_journey_id, new.pbadmin_user_name, new.purchase_pbadmin_user_name)
      is not distinct from
          (old.purchase_pbadmin_journey_id, old.pbadmin_user_name, old.purchase_pbadmin_user_name)
    then return new;
    end if;
    raise exception using errcode = '42501', message = 'PBAdmin reporting context is server-managed';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_pbadmin_reporting_context() from public, anon, authenticated;
create trigger protect_pbadmin_reporting_context
  before insert or update of purchase_pbadmin_journey_id, pbadmin_user_name, purchase_pbadmin_user_name
  on public.conversions for each row execute function private.protect_pbadmin_reporting_context();

create function public.verified_pbadmin_purchase_journey(
  p_user_id uuid, p_administration_id bigint, p_pbadmin_user_id bigint, p_phone text,
  p_currency text, p_event_time bigint, p_conversion_id uuid
) returns uuid language sql stable security invoker set search_path = '' as $$
  select j.conversion_id from private.pbadmin_contact_journeys j
  where j.conversion_id = p_conversion_id
    and j.user_id = p_user_id and j.administration_id = p_administration_id
    and j.pbadmin_user_id = p_pbadmin_user_id and j.phone = p_phone and j.currency = p_currency
    and j.seen_at <= p_event_time;
$$;
revoke all on function public.verified_pbadmin_purchase_journey(uuid,bigint,bigint,text,text,bigint,uuid) from public, anon, authenticated;
grant execute on function public.verified_pbadmin_purchase_journey(uuid,bigint,bigint,text,text,bigint,uuid) to service_role;

-- The normal trigger validates the casino-account root first. This trigger
-- assigns the commercial type once, before the receiver or CAPI reads it.
create function private.classify_pbadmin_purchase() returns trigger
language plpgsql volatile security definer set search_path = '' as $$
declare
  baseline uuid;
begin
  if new.purchase_pbadmin_journey_id is null or new.estado <> 'purchase' or nullif(new.purchase_event_id, '') is null
    then return new; end if;
  if tg_op = 'UPDATE' then
    if old.estado = 'purchase' and nullif(old.purchase_event_id, '') is not null then return new; end if;
  end if;
  if public.verified_pbadmin_purchase_journey(new.user_id, new.purchase_pbadmin_administration_id,
       new.purchase_pbadmin_user_id, new.phone, new.currency, new.purchase_event_time, new.purchase_pbadmin_journey_id) is null
  then raise exception using errcode = '23514', message = 'pbadmin_purchase_journey_scope_mismatch'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pbadmin-purchase:' || new.purchase_pbadmin_journey_id::text, 0));
  select c.id into baseline from public.conversions c
    where c.id <> new.id and c.user_id = new.user_id and c.currency = new.currency
      and c.estado = 'purchase' and nullif(c.purchase_event_id, '') is not null
      and c.purchase_pbadmin_user_id = new.purchase_pbadmin_user_id
      and c.purchase_pbadmin_administration_id = new.purchase_pbadmin_administration_id
      and (c.purchase_pbadmin_journey_id = new.purchase_pbadmin_journey_id
        or (c.purchase_pbadmin_journey_id is null and
          (c.id = new.purchase_pbadmin_journey_id or c.pbadmin_attribution_conversion_id = new.purchase_pbadmin_journey_id
            or c.purchase_journey_start_id = new.purchase_pbadmin_journey_id)))
    limit 1;
  new.purchase_type := case when baseline is null then 'first' else 'repeat' end;
  return new;
end;
$$;
revoke all on function private.classify_pbadmin_purchase() from public, anon, authenticated;
create trigger zz_classify_pbadmin_purchase before insert or update of estado, purchase_event_id, purchase_pbadmin_journey_id
  on public.conversions for each row execute function private.classify_pbadmin_purchase();
