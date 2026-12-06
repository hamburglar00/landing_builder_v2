create role anon; create role authenticated; create schema auth; create schema conversions_read;
grant usage on schema conversions_read to authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.viewer',true),'')::uuid $$;
create table public.profiles(id uuid primary key,role text);
create table public.conversions(id uuid primary key, user_id uuid, landing_id uuid, purchase_type text,
  pixel_id text, meta_pixel_id text, promo_code text, created_at timestamptz, fbc text, conversation_started_event_id text);
create table public.atrio_meta_journey_events(event_id text primary key,user_id uuid,landing_id uuid,
  pixel_id text,event_name text not null,event_time bigint,
  delivery_status text not null default 'pending' check (delivery_status in ('pending','sent','failed')),
  http_status int,events_received int);
create table public.conversion_inbox(id uuid primary key,conversion_id uuid,user_id uuid,action text,status text,
  mkt_username_requested_at timestamptz,mkt_username_sent_at timestamptz,action_event_id text);
create table public.conversion_account_registrations(user_id uuid,landing_id uuid,promo_code text,provider_account_id uuid);
