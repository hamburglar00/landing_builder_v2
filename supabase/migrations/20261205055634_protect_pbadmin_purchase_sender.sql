-- A purchase can promote a Contact before its signed Lead arrives. Keep the
-- sender of the payment separate from the owner of the advertising journey.
alter table public.conversions
  add column purchase_pbadmin_administration_id bigint,
  add column purchase_pbadmin_user_id bigint,
  add constraint conversions_purchase_pbadmin_identity_pair check (
    (purchase_pbadmin_administration_id is null) = (purchase_pbadmin_user_id is null)
    and purchase_pbadmin_administration_id > 0 and purchase_pbadmin_user_id > 0
  );

create or replace function private.protect_pbadmin_conversion_context() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.pbadmin_administration_id is null and new.pbadmin_user_id is null
        and new.pbadmin_contact_has_ad_origin is null and new.pbadmin_attribution_conversion_id is null
        and new.purchase_pbadmin_administration_id is null and new.purchase_pbadmin_user_id is null
      then return new; end if;
    elsif (new.pbadmin_administration_id, new.pbadmin_user_id, new.pbadmin_contact_has_ad_origin,
           new.pbadmin_attribution_conversion_id, new.purchase_pbadmin_administration_id, new.purchase_pbadmin_user_id)
      is not distinct from
          (old.pbadmin_administration_id, old.pbadmin_user_id, old.pbadmin_contact_has_ad_origin,
           old.pbadmin_attribution_conversion_id, old.purchase_pbadmin_administration_id, old.purchase_pbadmin_user_id)
    then return new;
    end if;
    raise exception using errcode = '42501', message = 'PBAdmin tracking context is server-managed';
  end if;
  return new;
end;
$$;

drop trigger protect_pbadmin_conversion_context on public.conversions;
create trigger protect_pbadmin_conversion_context before insert or update of
  pbadmin_administration_id, pbadmin_user_id, pbadmin_contact_has_ad_origin, pbadmin_attribution_conversion_id,
  purchase_pbadmin_administration_id, purchase_pbadmin_user_id
  on public.conversions for each row execute function private.protect_pbadmin_conversion_context();
