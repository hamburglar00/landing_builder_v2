import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { localDatabase, read } from './phase0/local-runtime.mjs';

const tenant = '10000000-0000-4000-8000-000000000001';
const otherTenant = '10000000-0000-4000-8000-000000000002';
const id = n => `30000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const paidEvidence = `'{"version":1,"classification":"meta_ads","method":"fbclid","observed_at":"1970-01-01T00:01:00Z"}'`;

async function verifyInboxAccess(db) {
  // Model even a legacy installation with broad table grants. The real inbox
  // policy must protect both the attestation and the payload it attests.
  await db.sql(`grant select, insert, update on public.conversion_inbox to anon, authenticated, service_role;
    begin;
    set local role service_role;
    insert into public.conversion_inbox(id,user_id,action) values
      ('${id(90)}','${tenant}','LEAD'), ('${id(91)}','${otherTenant}','LEAD');
    update public.conversion_inbox set pbadmin_tracking_verified=true,payload_raw='signed fixture'
      where id='${id(90)}';
    commit;`);
  for (const role of ['anon','authenticated']) {
    const expectedRows = role === 'authenticated' ? 1 : 0;
    await db.sql(`begin;
      set local role ${role};
      set local request.jwt.claim.sub = '${tenant}';
      do $test$
      declare changed integer;
      begin
        if (select count(*) from public.conversion_inbox) <> ${expectedRows}
          or exists (select from public.conversion_inbox where user_id <> '${tenant}') then
          raise exception 'Unexpected inbox read scope for %', current_user;
        end if;
        update public.conversion_inbox set payload_raw='', pbadmin_tracking_verified=false where id='${id(90)}';
        get diagnostics changed = row_count;
        if changed <> 0 then raise exception 'Unexpected inbox update by %', current_user; end if;
        begin
          insert into public.conversion_inbox(user_id, action) values ('${tenant}','LEAD');
          raise exception 'Unexpected inbox insert by %', current_user;
        exception when insufficient_privilege then null;
        end;
      end $test$;
      commit;`);
  }
  const verified = await db.sql(`select count(*) from public.conversion_inbox where
    (id='${id(90)}' and pbadmin_tracking_verified and payload_raw='signed fixture')
    or (id='${id(91)}' and not pbadmin_tracking_verified)`);
  assert.equal(verified.trim(), '2', 'The service retains both original receipts after panel access');
}

export async function verifyCommercialOrigin(db) {
  await db.sql(read('scripts/phase0/local-schema.sql').split('create table public.conversions (')[0]);
  await db.sql(`insert into auth.users(id) values ('${tenant}'),('${otherTenant}');
    create table public.conversions(
      id uuid primary key, user_id uuid references auth.users(id) on delete cascade, currency text, phone text, promo_code text,
      contact_event_id text, cta_clicked_event_id text, lead_event_id text, conversation_started_event_id text,
      contact_event_time bigint, lead_event_time bigint, purchase_journey_start_id uuid, meta_origin_evidence jsonb,
      from_meta_ads boolean
    );
    alter role service_role bypassrls;
    grant usage on schema public to service_role,authenticated;
    grant select,update on public.conversions to service_role,authenticated;`);
  await db.sql(read('supabase/migrations/20260326235900_conversion_inbox.sql'));
  await db.sql(read('supabase/migrations/20261205052732_pbadmin_commercial_contact_origin.sql'));
  await db.sql(read('supabase/migrations/20261205055634_protect_pbadmin_purchase_sender.sql'));
  await verifyInboxAccess(db);
  async function campaign(n, code, currency='ARS', evidence=paidEvidence) {
    await db.sql(`insert into conversions(id,user_id,currency,phone,promo_code,contact_event_id,contact_event_time,from_meta_ads,meta_origin_evidence)
      values ('${id(n)}','${tenant}','${currency}','123','${code}','contact-${n}',60,true,${evidence})`);
  }
  const record = (n, code, when=100, admin=1, client=2, owner=tenant, phone='123', currency='ARS') =>
    `public.record_pbadmin_contact_journey('${owner}',${admin},${client},'${phone}','${currency}','${code}','${id(n)}',${when})`;
  const resolve = (when, currency='ARS', admin=1, user=2, owner=tenant, phone='123') =>
    `select has_ad_origin::text || '|' || coalesce(candidate_conversion_id::text,'-') from
      public.resolve_pbadmin_contact_origin('${owner}',${admin},${user},'${phone}','${currency}',${when})`;
  const query = async q => (await db.sql(q)).trim();
  const yes = async expr => assert.equal(await query(`select ${expr}::text`), 'true');
  const no = async expr => assert.equal(await query(`select ${expr}::text`), 'false');

  await campaign(1,'A-1');
  await no(record(1,'A-1',59));
  await no(record(1,'A-1',100,1,2,otherTenant));
  await no(record(1,'A-1',100,1,2,tenant,'321'));
  await no(record(1,'FAKE-1'));
  const denied = await db.concurrentSql(`begin; set local role authenticated;
    update public.conversions set pbadmin_administration_id=1,pbadmin_user_id=2,pbadmin_contact_has_ad_origin=true where id='${id(1)}';
    commit;`);
  assert.notEqual(denied.code,0);
  assert.match(denied.stderr,/PBAdmin tracking context is server-managed/);
  const deniedSender = await db.concurrentSql(`begin; set local role authenticated;
    update public.conversions set purchase_pbadmin_administration_id=1,purchase_pbadmin_user_id=2 where id='${id(1)}';
    commit;`);
  assert.notEqual(deniedSender.code,0);
  assert.match(deniedSender.stderr,/PBAdmin tracking context is server-managed/);
  const allowed = await db.concurrentSql(`begin; set local role authenticated;
    update public.conversions set lead_event_id='signed-later' where id='${id(1)}'; commit;`);
  assert.equal(allowed.code,0,allowed.stderr);
  await yes(record(1,'A-1'));
  await yes(record(1,'A-1'));
  await no(record(1,'A-1',101,1,3));
  assert.equal(await query(resolve(100)), `true|${id(1)}`);
  assert.equal(await query(resolve(99)), 'false|-');
  assert.equal(await query(resolve(100,'PYG')), 'true|-');
  assert.equal(await query(resolve(100,'ARS',2)), 'false|-');
  assert.equal(await query(resolve(100,'ARS',1,3)), 'false|-');
  assert.equal(await query(resolve(100,'ARS',1,2,otherTenant)), 'false|-');
  assert.equal(await query(resolve(100,'ARS',1,2,tenant,'321')), 'false|-');

  await campaign(2,'B-2','ARS',`'{"version":1,"classification":"unidentified","method":"no_supported_evidence"}'`);
  await yes(record(2,'B-2',140));
  assert.equal(await query(resolve(139)), `true|${id(1)}`);
  assert.equal(await query(resolve(140)), 'true|-', 'A competing verified journey blocks borrowing a campaign');

  await campaign(3,'C-3','PYG');
  await yes(record(3,'C-3',150,1,2,tenant,'123','PYG'));
  assert.equal(await query(resolve(150,'PYG')), `true|${id(3)}`);
  await campaign(4,'D-4');
  await db.sql(`update conversions set purchase_journey_start_id='${id(1)}' where id='${id(4)}'`);
  await no(record(4,'D-4'));
  await db.sql(`update conversions set purchase_journey_start_id=null, contact_event_id='' where id='${id(4)}'`);
  await no(record(4,'D-4'));

  await campaign(5,'E-5');
  const race = await Promise.all([7,8].map(user=>db.concurrentSql(`begin; set local role service_role;
    select ${record(5,'E-5',160,1,user)}; select pg_sleep(0.05); commit;`)));
  for(const result of race) assert.equal(result.code,0,result.stderr);
  const winners = [await query(resolve(170,'ARS',1,7)),await query(resolve(170,'ARS',1,8))].sort();
  assert.deepEqual(winners,['false|-',`true|${id(5)}`]);

  await campaign(6,'F-6','ARS',`'{"version":1,"classification":"meta_ads","method":"legacy_chatrace_promo","observed_at":"1970-01-01T00:01:00Z"}'`);
  await yes(record(6,'F-6',170,3,4));
  assert.equal(await query(resolve(170,'ARS',3,4)), 'false|-', 'A promo by itself is not advertising evidence');
  await campaign(7,'G-7','ARS',`'{"version":1,"classification":"meta_ads","method":"fbclid","observed_at":"1970-01-01T00:04:00Z"}'`);
  await yes(record(7,'G-7',100,4,5));
  assert.equal(await query(resolve(239,'ARS',4,5)), 'false|-');
  assert.equal(await query(resolve(240,'ARS',4,5)), `true|${id(7)}`);

  for(const role of ['anon','authenticated']) {
    const q = `select (has_function_privilege('${role}','public.record_pbadmin_contact_journey(uuid,bigint,bigint,text,text,text,uuid,bigint)','execute')
      or has_function_privilege('${role}','public.resolve_pbadmin_contact_origin(uuid,bigint,bigint,text,text,bigint)','execute')
      or has_table_privilege('${role}','private.pbadmin_contact_journeys','select,insert,update,delete'))::text`;
    assert.equal((await db.sql(q)).trim(),'false');
  }
  await db.sql(`delete from public.conversions where id='${id(7)}'`);
  assert.equal(await query(resolve(240,'ARS',4,5)),'false|-','Deleting a contact clears its commercial evidence');
  console.log('PASS PostgreSQL: service-only inbox writes, tenant-scoped reads, authenticated source claims, replays, concurrent ownership, signed origin and independent campaign/identity/currency/time scopes');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await localDatabase();
  try { await verifyCommercialOrigin(db); } finally { await db.close(); }
}
