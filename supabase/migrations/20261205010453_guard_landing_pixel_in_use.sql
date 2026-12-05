-- A landing's saved choice and its last published configuration can differ.
-- Changing the account default must not overwrite either of them.
drop trigger if exists on_conversions_config_pixel_change on public.conversions_config;
drop function if exists public.sync_pixel_to_landings();
comment on column public.conversions_config.pixel_id is 'Píxel predeterminado para nuevas landings del cliente.';

create function public.get_pixel_landing_usage(p_user_id uuid, p_pixel_id text)
returns table(id uuid, name text)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.name
  from public.landings l
  where l.user_id = p_user_id
    and nullif(btrim(p_pixel_id), '') in (l.pixel_id, btrim(l.landing_config #>> '{tracking,pixelId}'))
  order by l.name, l.id
$$;
-- Landings RLS applies to this RPC just as it does to the dashboard list.
revoke all on function public.get_pixel_landing_usage(uuid, text) from public, anon;
grant execute on function public.get_pixel_landing_usage(uuid, text) to authenticated, service_role;

create function private.guard_pixel_removal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  used_by jsonb;
begin
  if tg_op = 'UPDATE' then
    if (new.user_id, new.pixel_id) is not distinct from (old.user_id, old.pixel_id) then
      return null;
    end if;
  end if;
  -- Account deletion cascades to both tables, in unspecified trigger order.
  if not exists (select 1 from auth.users where id = old.user_id) then
    return null;
  end if;

  select jsonb_agg(to_jsonb(u) order by u.name, u.id) into used_by
  from public.get_pixel_landing_usage(old.user_id, old.pixel_id) u;
  if used_by is not null then
    raise exception using errcode = '23503', message = 'pixel_in_use_by_landing', detail = used_by::text;
  end if;

  -- The legacy default is also consulted by new landings and CAPI fallback.
  update public.conversions_config
    set pixel_id = '', meta_access_token = '', updated_at = now()
    where user_id = old.user_id and pixel_id = old.pixel_id;
  return null;
end;
$$;
revoke all on function private.guard_pixel_removal() from public, anon, authenticated, service_role;

create trigger guard_pixel_removal
after delete or update of user_id, pixel_id on public.conversions_pixel_configs
for each row execute function private.guard_pixel_removal();

create function private.serialize_landing_pixel_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  previous_pixels text[] := '{}';
  assigned record;
begin
  if tg_op = 'UPDATE' then
    if new.user_id = old.user_id then
      if (new.pixel_id, new.landing_config #>> '{tracking,pixelId}') is not distinct from
         (old.pixel_id, old.landing_config #>> '{tracking,pixelId}') then
        return new;
      end if;
      previous_pixels := array_remove(array[old.pixel_id, btrim(old.landing_config #>> '{tracking,pixelId}')], null);
    end if;
  end if;

  -- A numeric browser-only pixel remains valid. For a newly assigned CAPI
  -- pixel, touch only its row version, leaving all settings intact. This
  -- serializes removal with assignment, including under REPEATABLE READ.
  for assigned in
    select p.id, p.pixel_id from public.conversions_pixel_configs p
    where p.user_id = new.user_id
      and p.pixel_id in (new.pixel_id, btrim(new.landing_config #>> '{tracking,pixelId}'))
      and not (p.pixel_id = any(previous_pixels))
    order by p.id
  loop
    update public.conversions_pixel_configs p set id = p.id
    where p.id = assigned.id and p.user_id = new.user_id and p.pixel_id = assigned.pixel_id;
    if not found then
      raise exception using errcode = '40001', message = 'La configuración del píxel cambió. Actualizá la landing y volvé a intentar.';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.serialize_landing_pixel_assignment() from public, anon, authenticated, service_role;

create trigger serialize_landing_pixel_assignment
before insert or update of user_id, pixel_id, landing_config on public.landings
for each row execute function private.serialize_landing_pixel_assignment();
