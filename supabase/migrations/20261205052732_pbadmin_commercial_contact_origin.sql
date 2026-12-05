-- Optional context sent by API2. A casino account or bot can change without
-- changing which PBAdmin customer acquired the contact.
alter table public.conversions
  add column pbadmin_administration_id bigint,
  add column pbadmin_user_id bigint,
  add column pbadmin_contact_has_ad_origin boolean,
  add column pbadmin_attribution_conversion_id uuid references public.conversions(id) on delete set null,
  add constraint conversions_pbadmin_identity_pair check (
    (pbadmin_administration_id is null) = (pbadmin_user_id is null)
    and pbadmin_administration_id > 0 and pbadmin_user_id > 0
  );
create index conversions_pbadmin_attribution_idx on public.conversions(pbadmin_attribution_conversion_id)
  where pbadmin_attribution_conversion_id is not null;
comment on column public.conversions.pbadmin_contact_has_ad_origin is
  'Whether this PBAdmin customer had verified advertising evidence for this phone by the event time. NULL when unknown. Independent of this payment''s Meta attribution.';
comment on column public.conversions.pbadmin_attribution_conversion_id is
  'Commercial campaign source verified for this payment. Separate from the casino account and its purchase journey root.';

-- Existing panel clients may edit their own conversions. Keep their normal
-- updates while reserving verified PBAdmin provenance for server writers.
create function private.protect_pbadmin_conversion_context() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_op = 'INSERT' then
      if new.pbadmin_administration_id is null and new.pbadmin_user_id is null
        and new.pbadmin_contact_has_ad_origin is null and new.pbadmin_attribution_conversion_id is null
      then return new; end if;
    elsif (new.pbadmin_administration_id,new.pbadmin_user_id,new.pbadmin_contact_has_ad_origin,new.pbadmin_attribution_conversion_id)
      is not distinct from (old.pbadmin_administration_id,old.pbadmin_user_id,old.pbadmin_contact_has_ad_origin,old.pbadmin_attribution_conversion_id)
    then return new;
    end if;
    raise exception using errcode='42501', message='PBAdmin tracking context is server-managed';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_pbadmin_conversion_context() from public, anon, authenticated;
create trigger protect_pbadmin_conversion_context before insert or update of
  pbadmin_administration_id,pbadmin_user_id,pbadmin_contact_has_ad_origin,pbadmin_attribution_conversion_id
  on public.conversions for each row execute function private.protect_pbadmin_conversion_context();

alter table public.conversion_inbox add column pbadmin_tracking_verified boolean not null default false;
comment on column public.conversion_inbox.pbadmin_tracking_verified is
  'Server-verified API2 identity on the original delivery. Retained for a deferred lead.';

create table private.pbadmin_contact_journeys (
  conversion_id uuid primary key references public.conversions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  administration_id bigint not null check (administration_id > 0),
  pbadmin_user_id bigint not null check (pbadmin_user_id > 0),
  phone text not null check (phone ~ '^[0-9]+$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  promo_code text not null check (promo_code ~ '^[A-Za-z0-9]+-[A-Za-z0-9]+$'),
  seen_at bigint not null check (seen_at > 0),
  ad_seen_at bigint check (ad_seen_at >= seen_at)
);
create index pbadmin_contact_journeys_identity_idx
  on private.pbadmin_contact_journeys (user_id, administration_id, pbadmin_user_id, phone, currency, seen_at);
alter table private.pbadmin_contact_journeys enable row level security;
revoke all on private.pbadmin_contact_journeys from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on private.pbadmin_contact_journeys to service_role;

-- The server calls this with the conversion it actually matched for a signed
-- event. An unsigned landing click cannot assert ownership of a PBAdmin contact.
create function public.record_pbadmin_contact_journey(
  p_user_id uuid, p_administration_id bigint, p_pbadmin_user_id bigint, p_phone text,
  p_currency text, p_promo_code text, p_conversion_id uuid, p_event_time bigint
) returns boolean language plpgsql volatile security invoker set search_path = '' as $$
declare
  campaign record;
  ad_time bigint;
begin
  if p_administration_id is null or p_administration_id <= 0 or p_pbadmin_user_id is null or p_pbadmin_user_id <= 0
    or p_event_time is null or p_event_time <= 0 or p_phone is null or p_phone !~ '^[0-9]+$'
    or p_currency is null or p_currency !~ '^[A-Z]{3}$' or p_promo_code is null or p_promo_code !~ '^[A-Za-z0-9]+-[A-Za-z0-9]+$'
  then return false; end if;

  -- Serialize competing claims for the same original Contact/Lead. A derived
  -- purchase with a copied promo code cannot enroll a commercial identity.
  select c.id, c.meta_origin_evidence, c.from_meta_ads, c.contact_event_time, c.lead_event_time
    into campaign from public.conversions c
    where c.id = p_conversion_id and c.user_id = p_user_id and c.phone = p_phone
      and c.currency = p_currency and c.promo_code = p_promo_code
      and (nullif(c.contact_event_id,'') is not null or nullif(c.cta_clicked_event_id,'') is not null
        or nullif(c.lead_event_id,'') is not null or nullif(c.conversation_started_event_id,'') is not null)
      and (c.purchase_journey_start_id is null or c.purchase_journey_start_id = c.id)
      and c.pbadmin_attribution_conversion_id is null
      and (c.pbadmin_user_id is null or (c.pbadmin_administration_id = p_administration_id and c.pbadmin_user_id = p_pbadmin_user_id))
      for update;
  if not found then return false; end if;
  if coalesce(nullif(campaign.contact_event_time,0), nullif(campaign.lead_event_time,0), p_event_time) > p_event_time
    then return false; end if;

  -- The status of a legacy row can reflect a promo by itself. Only the
  -- versioned, evidenced classification can mark this contact as ad-acquired.
  if campaign.from_meta_ads and campaign.meta_origin_evidence->>'version' = '1'
    and campaign.meta_origin_evidence->>'classification' = 'meta_ads'
    and campaign.meta_origin_evidence->>'method' in ('fbc','fbclid','ctwa_clid','meta_paid_parameters')
    and pg_input_is_valid(campaign.meta_origin_evidence->>'observed_at','timestamptz')
  then
    if isfinite((campaign.meta_origin_evidence->>'observed_at')::timestamptz) then
      ad_time := greatest(p_event_time, floor(extract(epoch from (campaign.meta_origin_evidence->>'observed_at')::timestamptz))::bigint);
    end if;
  end if;

  insert into private.pbadmin_contact_journeys as j
    (conversion_id,user_id,administration_id,pbadmin_user_id,phone,currency,promo_code,seen_at,ad_seen_at)
    values (campaign.id,p_user_id,p_administration_id,p_pbadmin_user_id,p_phone,p_currency,p_promo_code,p_event_time,ad_time)
    on conflict (conversion_id) do update set
      seen_at = least(j.seen_at,excluded.seen_at), ad_seen_at = least(j.ad_seen_at,excluded.ad_seen_at)
    where (j.user_id,j.administration_id,j.pbadmin_user_id,j.phone,j.currency,j.promo_code) =
      (excluded.user_id,excluded.administration_id,excluded.pbadmin_user_id,excluded.phone,excluded.currency,excluded.promo_code);
  if not found then return false; end if;

  update public.conversions set pbadmin_administration_id=p_administration_id, pbadmin_user_id=p_pbadmin_user_id,
    pbadmin_contact_has_ad_origin=coalesce(pbadmin_contact_has_ad_origin,false) or exists (
      select from private.pbadmin_contact_journeys j where j.user_id=p_user_id and j.administration_id=p_administration_id
      and j.pbadmin_user_id=p_pbadmin_user_id and j.phone=p_phone and j.ad_seen_at <= p_event_time
    ) where id=campaign.id;
  return true;
end;
$$;

-- Acquisition spans the customer's currencies. A candidate for a specific
-- payment must be unique within its currency as of the payment's own time.
create function public.resolve_pbadmin_contact_origin(
  p_user_id uuid, p_administration_id bigint, p_pbadmin_user_id bigint, p_phone text, p_currency text, p_event_time bigint
) returns table (has_ad_origin boolean, candidate_conversion_id uuid)
language sql stable security invoker set search_path = '' as $$
  with candidates as (
    select j.conversion_id, j.ad_seen_at, j.promo_code
    from private.pbadmin_contact_journeys j
    where j.user_id=p_user_id and j.administration_id=p_administration_id and j.pbadmin_user_id=p_pbadmin_user_id
      and j.phone=p_phone and j.currency=p_currency and j.seen_at <= p_event_time
    limit 2
  )
  select exists (
    select from private.pbadmin_contact_journeys j where j.user_id=p_user_id and j.administration_id=p_administration_id
      and j.pbadmin_user_id=p_pbadmin_user_id and j.phone=p_phone and j.ad_seen_at <= p_event_time
  ), (
    select c.id from candidates j join public.conversions c on c.id=j.conversion_id
    where (select count(*) from candidates)=1 and j.ad_seen_at <= p_event_time
      and c.user_id=p_user_id and c.phone=p_phone and c.currency=p_currency and c.promo_code=j.promo_code
      and c.pbadmin_administration_id=p_administration_id and c.pbadmin_user_id=p_pbadmin_user_id
      and c.from_meta_ads and c.meta_origin_evidence->>'classification'='meta_ads'
  )
$$;
revoke all on function public.record_pbadmin_contact_journey(uuid,bigint,bigint,text,text,text,uuid,bigint) from public, anon, authenticated;
revoke all on function public.resolve_pbadmin_contact_origin(uuid,bigint,bigint,text,text,bigint) from public, anon, authenticated;
grant execute on function public.record_pbadmin_contact_journey(uuid,bigint,bigint,text,text,text,uuid,bigint) to service_role;
grant execute on function public.resolve_pbadmin_contact_origin(uuid,bigint,bigint,text,text,bigint) to service_role;
