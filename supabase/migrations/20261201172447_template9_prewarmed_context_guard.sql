-- A server-issued context covers the fixed destination. Access and rate limits stay live.
create function public.guard_template9_prewarmed_start(
  p_landing_id uuid, p_owner_user_id uuid, p_landing_slug text, p_revision timestamptz,
  p_global_bucket_key text, p_start_bucket_key text
) returns text
language plpgsql volatile security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.landings
    where id = p_landing_id and user_id = p_owner_user_id and name = p_landing_slug
      and updated_at = p_revision
  ) then
    return 'stale';
  end if;
  if public.is_client_access_blocked(p_owner_user_id) then
    return 'landing_unavailable';
  end if;
  if not public.consume_template7_rate_limit(p_global_bucket_key, 120, 60) then
    return 'rate_limited';
  end if;
  if not public.consume_template7_rate_limit(p_start_bucket_key, 4, 10) then
    return 'rate_limited';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.guard_template9_prewarmed_start(uuid,uuid,text,timestamptz,text,text)
  from public, anon, authenticated;
grant execute on function public.guard_template9_prewarmed_start(uuid,uuid,text,timestamptz,text,text)
  to service_role;

notify pgrst, 'reload schema';
