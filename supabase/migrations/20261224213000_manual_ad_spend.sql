-- La inversión es interna al cliente. No se envía a Meta.
create table public.ad_spend_daily (
  id uuid primary key default gen_random_uuid(),
  landing_id uuid not null,
  day date not null check (day between '2000-01-01' and '2099-12-31'),
  campaign text not null default '' check (length(campaign) <= 120 and campaign = btrim(campaign)),
  advertiser text not null default '' check (length(advertiser) <= 100 and advertiser = btrim(advertiser)),
  currency text not null,
  amount numeric(15,2) not null check (amount between 0 and 1000000000000),
  exchange_rate numeric(13,6) not null check (exchange_rate > 0 and exchange_rate <= 1000000),
  notes text not null default '' check (length(notes) <= 500),
  revision int not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  check (amount * exchange_rate <= 1000000000000),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_currency text not null check (workspace_currency in ('ARS','PYG')),
  channel text not null check (channel in ('whatsapp','atrio')),
  check ((currency = workspace_currency and exchange_rate = 1) or currency = 'USD'),
  unique (user_id,workspace_currency,channel,day,landing_id,campaign,advertiser)
);
-- Conservar el registro al borrar una landing. Al escribir se exige su pertenencia.
alter table public.ad_spend_daily enable row level security;
revoke all on public.ad_spend_daily from public, anon, authenticated;
grant select, insert, delete on public.ad_spend_daily to authenticated;
grant update (day,landing_id,campaign,advertiser,currency,amount,exchange_rate,notes,revision) on public.ad_spend_daily to authenticated;
create policy own_ad_spend on public.ad_spend_daily for all to authenticated
using (user_id=(select auth.uid()))
with check (
  user_id=(select auth.uid()) and exists (
    select 1 from public.landings l
    where l.user_id=(select auth.uid()) and l.id=ad_spend_daily.landing_id
      and l.workspace_currency=ad_spend_daily.workspace_currency
      and ad_spend_daily.channel=case when l.config->>'template' in ('template7','template8','template9')
        then 'atrio' else 'whatsapp' end
  )
);
