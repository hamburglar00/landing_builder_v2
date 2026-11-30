-- Read-only psql report. Run against the Atrio or NexoBet chat database.
-- A direct confirmed-load/message binding is required. Never reconcile money with this query.
with settings as (
  select :'advisor_id'::uuid as advisor_id, :'since'::timestamptz as since,
    :'until'::timestamptz as until, :'as_of'::timestamptz as as_of, :'grace'::interval as grace
), files as (
  select m.id as message_id, m.created_at as received_at, c.advisor_id, c.player_id, c.id as conversation_id,
         coalesce(a.detected,false) as detected, a.message_id is not null as analyzed,
         l.confirmed_at,
         case when a.detected and upper(trim(a.coelsa_id)) ~ '^[A-Z0-9]{22}$'
                        and upper(trim(a.coelsa_id)) ~ '[A-Z]'
           then 'transfer:' || upper(trim(a.coelsa_id))
           else 'message:' || m.id::text end as receipt_key
  from settings s
  join public.conversations c on c.advisor_id = s.advisor_id
  join public.messages m on m.conversation_id = c.id and m.sender = 'cliente' and m.type in ('imagen','archivo')
  left join public.receipt_analyses a on a.message_id = m.id and a.conversation_id = c.id
    and a.advisor_id = c.advisor_id and a.player_id = c.player_id and a.created_at <= s.as_of
  left join lateral (
    select min(d.confirmed_at) as confirmed_at from public.pbadmin_confirmed_loads d
    where d.advisor_id = c.advisor_id and d.conversation_id = c.id and d.player_id = c.player_id
      and d.receipt_message_id = m.id and d.created_at <= s.as_of and d.confirmed_at <= s.as_of
  ) l on true
  where m.created_at >= s.since and m.created_at <= s.as_of
    and s.since < s.until and s.until <= s.as_of and s.as_of <= now() and s.grace >= interval '0'
), grouped as (
  select advisor_id, player_id, conversation_id,
    (array_agg(message_id order by received_at, message_id))[1] as first_message_id,
    min(received_at) as received_at, min(confirmed_at) as confirmed_at, count(*) as observed_files,
    bool_or(detected) as detected, bool_or(analyzed) as analyzed
  from files group by advisor_id, player_id, conversation_id, receipt_key
)
select g.advisor_id, g.conversation_id, g.first_message_id, g.observed_files, g.received_at, g.confirmed_at,
  case when g.confirmed_at is not null then 'confirmation_linked'
       when not g.analyzed then 'attachment_without_analysis'
       when not g.detected then 'attachment_not_identified_as_receipt'
       when s.as_of - g.received_at < s.grace then 'within_observation_grace'
       else 'receipt_without_linked_confirmation' end as observation
from grouped g cross join settings s
where g.received_at < s.until
order by g.received_at, g.first_message_id;
