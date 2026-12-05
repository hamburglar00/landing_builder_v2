import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { localDatabase, read } from './phase0/local-runtime.mjs';

export async function verifyAccountPurchaseScope(db) {
  await db.sql(`create schema private;
    create table public.conversions (
      id int primary key, user_id int default 1, currency text default 'ARS',
      phone text default '123', purchase_player_username text default 'ana',
      purchase_gerencia_id int default 7, estado text default 'lead',
      purchase_event_id text default '', purchase_type text
    );
    insert into public.conversions (id) select generate_series(1, 6);
    insert into public.conversions (id, purchase_player_username, estado, purchase_event_id, purchase_type)
    values (13, 'previous', 'purchase', 'historical', 'repeat');`);
  await db.sql(read('supabase/migrations/20261205010809_scope_purchase_to_player_agency.sql'));
  await db.sql(read('supabase/migrations/20261205012707_serialize_phone_purchase_fallback.sql'));
  // Separate PostgreSQL sessions promote different leads for one account.
  const writers = await Promise.all(Array.from({length: 6}, (_, i) => db.concurrentSql(`
    begin;
    update public.conversions set estado='purchase', purchase_event_id='p' || id, purchase_type='first'
    where id=${i + 1};
    select pg_sleep(0.1);
    commit;`)));
  for (const writer of writers) assert.equal(writer.code, 0, writer.stderr);
  assert.equal((await db.sql(`select concat_ws(',', count(*) filter (where purchase_type='first'),
    count(*) filter (where purchase_type='repeat')) from conversions where id between 1 and 6`)).trim(), '1,5');
  await db.sql(`insert into conversions (id, purchase_gerencia_id, phone, purchase_player_username, estado, purchase_event_id, purchase_type)
    values (7,8,'123','ana','purchase','p7','repeat'),
           (8,7,'111','ana','purchase','p8','first'),
           (9,7,'123','luis','purchase','p9','repeat'),
           (10,7,'123','+123','purchase','p10','repeat'),
           (11,7,'555','+123','purchase','p11','repeat'),
           (12,7,'999','+123','purchase','p12','first');
    insert into conversions (id,currency,estado,purchase_event_id,purchase_type) values (14,'USD','purchase','p14','repeat');
    insert into conversions (id,user_id,estado,purchase_event_id,purchase_type) values (15,2,'purchase','p15','repeat');
    update conversions set estado=estado, purchase_event_id=purchase_event_id where id=13;`);
  assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by id) from conversions where id between 7 and 15`)).trim(),
    'first,repeat,first,repeat,first,repeat,repeat,first,first');
  // Independent clients all initially found zero previous purchases. The
  // stored result is decided after acquiring the relevant locks.
  for (const [firstId, agency, username] of [[20, 9, "'+456'"], [30, 'null', "'unverified'"]]) {
    const phone = firstId === 20 ? '456' : '789';
    const payments = await Promise.all(Array.from({ length: 6 }, (_, i) => db.concurrentSql(`
      begin;
      insert into conversions (id,phone,purchase_player_username,purchase_gerencia_id,estado,purchase_event_id,purchase_type)
      values (${firstId + i},'${phone}',${username},${agency},'purchase','p${firstId + i}','first');
      select pg_sleep(0.05);
      commit;`)));
    for (const result of payments) assert.equal(result.code, 0, result.stderr);
    assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by purchase_type)
      from conversions where id between ${firstId} and ${firstId + 5}`)).trim(),
      'first,repeat,repeat,repeat,repeat,repeat');
  }
  await db.sql(`insert into conversions
    (id,phone,purchase_player_username,purchase_gerencia_id,estado,purchase_event_id,purchase_type,purchase_starts_legacy_journey)
    values (40,'456','456',10,'purchase','p40','first',false),
           (41,'456','456',9,'purchase','p41','first',true),
           (42,'456','',null,'purchase','p42','first',false),
           (43,'777','',11,'purchase','p43','repeat',false);`);
  assert.equal((await db.sql(`select string_agg(purchase_type, ',' order by id) from conversions where id between 40 and 43`)).trim(),
    'first,first,repeat,repeat');
  console.log('PASS PostgreSQL: six simultaneous payments per known account, phone/agency and legacy phone; independent campaigns, agencies, currencies and owners');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await localDatabase();
  try { await verifyAccountPurchaseScope(db); } finally { db.close(); }
}
