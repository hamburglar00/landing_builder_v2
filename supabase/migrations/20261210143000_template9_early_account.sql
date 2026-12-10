-- The execution lease can lapse while the encrypted result remains valid for
-- the preparation token. Only a gateway can claim and deliver that result.
create table public.template9_early_account_jobs (
  job_key text primary key,
  worker_id uuid not null,
  lease_until timestamptz not null,
  expires_at timestamptz not null,
  sealed_result text,
  delivered boolean not null default false
);
alter table public.template9_early_account_jobs enable row level security;
revoke all on table public.template9_early_account_jobs from public, anon, authenticated;
grant select, insert, update, delete on table public.template9_early_account_jobs to service_role;
create index template9_early_account_jobs_expiry on public.template9_early_account_jobs (expires_at);

create function public.claim_template9_early_account(
  p_key text, p_worker uuid, p_expires timestamptz, p_early boolean
) returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  job public.template9_early_account_jobs%rowtype;
  tick timestamptz := clock_timestamp();
begin
  if p_key !~ '^[a-f0-9]{64}$' or p_expires <= tick or p_expires > tick + interval '6 minutes' then
    return jsonb_build_object('state', 'expired');
  end if;

  -- Bounded cleanup on new attempts. The indexed lookup runs off most calls.
  if left(p_key, 2) = '00' then
    delete from public.template9_early_account_jobs where job_key in (
      select job_key from public.template9_early_account_jobs
       where expires_at <= tick and lease_until <= tick
       order by expires_at limit 256 for update skip locked
    );
  end if;

  insert into public.template9_early_account_jobs (job_key, worker_id, lease_until, expires_at)
  values (p_key, p_worker, tick + interval '12 seconds', p_expires)
  on conflict (job_key) do nothing;

  select * into job from public.template9_early_account_jobs where job_key = p_key for update;
  if job.expires_at <= tick or job.delivered then
    return jsonb_build_object('state', 'delivered');
  elsif job.sealed_result is not null then
    if p_early or (job.worker_id <> p_worker and job.lease_until > tick) then
      return jsonb_build_object('state', 'pending');
    end if;
    update public.template9_early_account_jobs
      set worker_id = p_worker, lease_until = tick + interval '12 seconds'
      where job_key = p_key;
    return jsonb_build_object('state', 'ready', 'sealed', job.sealed_result);
  elsif job.worker_id = p_worker then
    return jsonb_build_object('state', 'claimed');
  elsif job.lease_until <= tick then
    update public.template9_early_account_jobs set worker_id = p_worker, lease_until = tick + interval '12 seconds'
      where job_key = p_key;
    return jsonb_build_object('state', 'claimed');
  end if;
  return jsonb_build_object('state', 'pending');
end;
$$;

create function public.renew_template9_early_account(p_key text, p_worker uuid)
returns boolean language plpgsql volatile security invoker set search_path = '' as $$
begin
  update public.template9_early_account_jobs
     set lease_until = clock_timestamp() + interval '12 seconds'
   where job_key = p_key and worker_id = p_worker and not delivered
     and lease_until > clock_timestamp() and expires_at > clock_timestamp();
  return found;
end;
$$;

create function public.finish_template9_early_account(
  p_key text, p_worker uuid, p_sealed text, p_delivered boolean
) returns boolean language plpgsql volatile security invoker set search_path = '' as $$
begin
  update public.template9_early_account_jobs
     set sealed_result = case when p_delivered then null else coalesce(p_sealed, sealed_result) end,
         delivered = p_delivered, lease_until = clock_timestamp()
   where job_key = p_key and worker_id = p_worker and not delivered
     and lease_until > clock_timestamp()
     and (p_delivered or expires_at > clock_timestamp());
  return found;
end;
$$;

revoke all on function public.claim_template9_early_account(text,uuid,timestamptz,boolean),
  public.renew_template9_early_account(text,uuid),
  public.finish_template9_early_account(text,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.claim_template9_early_account(text,uuid,timestamptz,boolean),
  public.renew_template9_early_account(text,uuid),
  public.finish_template9_early_account(text,uuid,text,boolean) to service_role;

notify pgrst, 'reload schema';
