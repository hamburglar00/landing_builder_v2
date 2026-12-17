import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { localDatabase, read } from './phase0/local-runtime.mjs';

export async function verifyAccountPurchaseScope(db) {
  await db.sql(`create schema private;
    create table public.conversions (
      id uuid primary key default gen_random_uuid(), seq int unique,
      user_id uuid default '10000000-0000-0000-0000-000000000001', currency text default 'ARS',
      phone text default '123', purchase_player_username text default 'ana',
      purchase_gerencia_id int default 7, estado text default 'lead',
      purchase_event_id text default '', purchase_type text, promo_code text default '',
      lead_gerencia_id int, assigned_gerencia_id int, contact_event_id text default '', contact_payload_raw text default ''
    );
    insert into public.conversions (seq) select generate_series(1, 6);
    insert into public.conversions (seq, purchase_player_username, estado, purchase_event_id, purchase_type)
    values (13, 'previous', 'purchase', 'historical', 'repeat');
    insert into public.conversions (seq,promo_code,estado,purchase_event_id,purchase_type,purchase_gerencia_id)
    values (16,'old-123','purchase','unmodified','repeat',null);
    update public.conversions set lead_gerencia_id=66 where seq=16;`);
  await db.sql(read('supabase/migrations/20261205010809_scope_purchase_to_player_agency.sql'));
  await db.sql(read('supabase/migrations/20261205012707_serialize_phone_purchase_fallback.sql'));
  await db.sql(read('supabase/migrations/20261205043657_classify_purchases_by_promotion_journey.sql'));
  await db.sql(read('supabase/migrations/20261212023526_optimize_purchase_account_history_lookup.sql'));
  // Separate PostgreSQL sessions promote different leads for one account.
  const writers = await Promise.all(Array.from({length: 6}, (_, i) => db.concurrentSql(`
    begin;
    update public.conversions set estado='purchase', purchase_event_id='p' || seq, purchase_type='first'
    where seq=${i + 1};
    select pg_sleep(0.1);
    commit;`)));
  for (const writer of writers) assert.equal(writer.code, 0, writer.stderr);
  assert.equal((await db.sql(`select concat_ws(',', count(*) filter (where purchase_type='first'),
    count(*) filter (where purchase_type='repeat')) from conversions where seq between 1 and 6`)).trim(), '1,5');
  await db.sql(`insert into conversions (seq, purchase_gerencia_id, phone, purchase_player_username, estado, purchase_event_id, purchase_type)
    values (7,8,'123','ana','purchase','p7','repeat'),
           (8,7,'111','ana','purchase','p8','first'),
           (9,7,'123','luis','purchase','p9','repeat'),
           (10,7,'123','+123','purchase','p10','repeat'),
           (11,7,'555','+123','purchase','p11','repeat'),
           (12,7,'999','+123','purchase','p12','first');
    insert into conversions (seq,currency,estado,purchase_event_id,purchase_type) values (14,'USD','purchase','p14','repeat');
    insert into conversions (seq,user_id,estado,purchase_event_id,purchase_type) values (15,'20000000-0000-0000-0000-000000000002','purchase','p15','repeat');
    update conversions set estado=estado, purchase_event_id=purchase_event_id where seq=13;`);
  assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by seq) from conversions where seq between 7 and 15`)).trim(),
    'first,repeat,first,repeat,first,repeat,repeat,first,first');
  // Independent clients all initially found zero previous purchases. The
  // stored result is decided after acquiring the relevant locks.
  for (const [firstId, agency, username] of [[20, 9, "'+456'"], [30, 'null', "'unverified'"]]) {
    const phone = firstId === 20 ? '456' : '789';
    const payments = await Promise.all(Array.from({ length: 6 }, (_, i) => db.concurrentSql(`
      begin;
      insert into conversions (seq,phone,purchase_player_username,purchase_gerencia_id,estado,purchase_event_id,purchase_type)
      values (${firstId + i},'${phone}',${username},${agency},'purchase','p${firstId + i}','first');
      select pg_sleep(0.05);
      commit;`)));
    for (const result of payments) assert.equal(result.code, 0, result.stderr);
    assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by purchase_type)
      from conversions where seq between ${firstId} and ${firstId + 5}`)).trim(),
      'first,repeat,repeat,repeat,repeat,repeat');
  }
  await db.sql(`insert into conversions
    (seq,phone,purchase_player_username,purchase_gerencia_id,estado,purchase_event_id,purchase_type,purchase_starts_legacy_journey)
    values (40,'456','456',10,'purchase','p40','first',false),
           (41,'456','456',9,'purchase','p41','first',true),
           (42,'456','',null,'purchase','p42','first',false),
           (43,'777','',11,'purchase','p43','repeat',false);`);
  assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by seq) from conversions where seq between 40 and 43`)).trim(),
    'first,first,repeat,repeat');
  await db.sql(`insert into conversions (seq,promo_code) values (50,'campaign-A'),(52,'campaign-B');
    update conversions set estado='purchase', purchase_event_id='paid-A',
      purchase_journey_start_id=id, purchase_type='repeat' where seq=50;
    insert into conversions (seq,estado,purchase_event_id,purchase_type,purchase_journey_start_id)
      select 51,'purchase','paid-A2','first',id from conversions where seq=50;
    update conversions set estado='purchase', purchase_event_id='paid-B',
      purchase_journey_start_id=id, purchase_type='repeat' where seq=52;
    insert into conversions (seq,estado,purchase_event_id,purchase_type,purchase_journey_start_id)
      select 53,'purchase','paid-B2','first',id from conversions where seq=52;
    insert into conversions (seq,estado,purchase_event_id,purchase_type,purchase_journey_start_id)
      select 54,'purchase','paid-A3','first',id from conversions where seq=50;
    insert into conversions (seq,estado,purchase_event_id,purchase_type,purchase_journey_start_id,purchase_gerencia_id)
      select 55,'purchase','paid-old','first',id,66 from conversions where seq=16;
    insert into conversions (seq,estado,phone,purchase_player_username,purchase_gerencia_id,purchase_event_id,purchase_type)
      values (60,'purchase','7654','+7 654',77,'old-phone','first'),
             (61,'purchase','7654','real-player',77,'now-named','first'),
             (62,'purchase','7654','real-player',78,'other-agency','repeat');`);
  assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by seq) from conversions where seq between 50 and 62`)).trim(),
    'first,repeat,first,repeat,repeat,repeat,first,repeat,first');
  assert.equal((await db.sql(`select string_agg(seq::text,',' order by seq) from
    purchase_account_history('10000000-0000-0000-0000-000000000001','ARS',77,'7654','real-player')`)).trim(), '60,61');
  assert.equal((await db.sql(`select concat_ws(',',
    has_function_privilege('anon','purchase_account_history(uuid,text,integer,text,text)','execute'),
    has_function_privilege('authenticated','purchase_account_history(uuid,text,integer,text,text)','execute'),
    has_function_privilege('service_role','purchase_account_history(uuid,text,integer,text,text)','execute'))`)).trim(), 'f,f,t');
  for (const mismatch of ["purchase_gerencia_id=8", "currency='USD'", "phone='123',purchase_player_username='otro'",
    "user_id='20000000-0000-0000-0000-000000000002'"]) {
    await db.sql('insert into conversions (seq) values (70)');
    await assert.rejects(async () => db.sql(`update conversions set estado='purchase', purchase_event_id='wrong',
      purchase_journey_start_id=(select id from conversions where seq=50), ${mismatch} where seq=70`), /purchase_journey_scope_mismatch/);
    await db.sql('delete from conversions where seq=70');
  }
  // Only one payment promotes the lead. Waiting payments keep their own
  // operation ID and join the already paid journey.
  await db.sql("insert into conversions (seq,promo_code) values (80,'verified-A80')");
  const samePromo = await Promise.all(Array.from({ length: 6 }, (_, i) => db.concurrentSql(`
    begin;
    with promoted as (
      update conversions set estado='purchase',purchase_event_id='campaign-pay-${i}',
        purchase_type='repeat',purchase_journey_start_id=id
      where seq=80 and estado <> 'purchase' returning id
    )
    insert into conversions (seq,estado,purchase_event_id,purchase_type,purchase_journey_start_id)
      select ${81+i},'purchase','campaign-pay-${i}','first',id from conversions
      where seq=80 and not exists (select from promoted);
    select pg_sleep(0.04);
    commit;`)));
  for (const result of samePromo) assert.equal(result.code, 0, result.stderr);
  assert.equal((await db.sql(`select concat_ws(',', count(distinct purchase_event_id),
    count(*) filter (where purchase_type='first'),count(*) filter (where purchase_type='repeat'))
    from conversions where seq between 80 and 86`)).trim(), '6,1,5');
  await db.sql(`insert into conversions
    (seq,phone,purchase_player_username,contact_event_id,assigned_gerencia_id,lead_gerencia_id,promo_code)
    values(90,'901','901','contact',7,8,'campaign-P90');
    update conversions set estado='purchase',purchase_event_id='initial',purchase_journey_start_id=id where seq=90;
    insert into conversions (seq,phone,purchase_player_username,estado,purchase_event_id,purchase_journey_start_id)
      select 91,'901','account-one','purchase','identified',id from conversions where seq=90;
    insert into conversions (seq,phone,purchase_player_username,estado,purchase_event_id,purchase_journey_start_id)
      select 92,'902','account-one','purchase','new-number',id from conversions where seq=90;`);
  await assert.rejects(async () => db.sql(`insert into conversions
    (seq,phone,purchase_player_username,estado,purchase_event_id,purchase_journey_start_id)
    select 93,'903','unrelated','purchase','unrelated',id from conversions where seq=90`), /purchase_journey_scope_mismatch/);
  await db.sql('delete from conversions where seq=90');
  assert.equal((await db.sql(`select count(*) from conversions where seq in (91,92)
    and purchase_journey_start_id is null and purchase_type='repeat'`)).trim(), '2');
  console.log('PASS PostgreSQL: concurrent payments, old phone to identified account, A/B/A journeys, historical root, tenant/currency/agency/player isolation and RPC grants');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await localDatabase();
  try { await verifyAccountPurchaseScope(db); } finally { db.close(); }
}
