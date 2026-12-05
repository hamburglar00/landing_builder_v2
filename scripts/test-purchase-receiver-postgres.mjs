// From Builder, with frontend dependencies installed and local Docker running:
// node scripts/test-purchase-receiver-postgres.mjs
// Uses disposable PostgreSQL and PostgREST. The purchase handlers, queries, claim
// RPCs, classification trigger and CAPI payload are real. Meta replies locally.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handlerRuntime } from './phase0/handler-runtime.mjs';
import { handlerSchema } from './phase0/handler-schema.mjs';
import { localApi } from './phase0/local-api.mjs';
import { localDatabase, read, root } from './phase0/local-runtime.mjs';
import { verifySignedLeadRedelivery } from './phase0/pbadmin-lead-redelivery.mjs';

const { createClient } = createRequire(join(root, 'frontend/package.json'))('@supabase/supabase-js');
const owner = '19000000-0000-4000-8000-000000000001';
const landingId = '19000000-0000-4000-8000-000000000002';
const journeyId = '19000000-0000-4000-8000-000000000003';
const promo = 'CAMPA-0123456789ab';
const phone = '00000001';
const pixelId = '19000001';

export async function verifyPurchaseReceiver(db, startApi = localApi) {
  const ddl = [];
  handlerSchema({ sql: part => ddl.push(part) });
  // The general handler fixture infers optional columns from TypeScript.
  // Let the actual migrations define these fields and the journey foreign key.
  ddl.push(`alter table public.conversions drop column purchase_starts_legacy_journey, drop column purchase_journey_start_id,
    drop column conversation_started_event_id, drop column meta_origin_evidence,
    drop column pbadmin_administration_id, drop column pbadmin_user_id, drop column pbadmin_contact_has_ad_origin,
    drop column pbadmin_attribution_conversion_id,
    drop column purchase_pbadmin_administration_id, drop column purchase_pbadmin_user_id,
    drop column pbadmin_user_name, drop column purchase_pbadmin_user_name, drop column purchase_pbadmin_journey_id;
    alter table public.gerencias add column nombre text;
    alter table public.gerencia_phones add foreign key (gerencia_id) references public.gerencias(id) on delete cascade;
    -- Production uses integer (20260731120000); the generic fixture infers numeric.
    alter table public.conversions alter column purchase_gerencia_id type integer using purchase_gerencia_id::integer;
    alter table public.conversion_inbox drop column if exists pbadmin_tracking_verified;`);
  for (const file of [
    '20260610203000_conversions_main_promo_unique.sql',
    '20261114185220_internal_journey_and_meta_origin_evidence.sql',
    '20261116160158_meta_transport_log_metadata.sql',
    '20261125193655_atrio_meta_journey_events.sql',
    '20261205010809_scope_purchase_to_player_agency.sql',
    '20261205012707_serialize_phone_purchase_fallback.sql',
    '20261205043657_classify_purchases_by_promotion_journey.sql',
    '20261205052732_pbadmin_commercial_contact_origin.sql',
    '20261205055634_protect_pbadmin_purchase_sender.sql',
    '20261205163041_pbadmin_purchase_journey_and_reporting.sql',
  ]) ddl.push(read('supabase/migrations/' + file));
  await db.sql(ddl.join('\n'));
  const now = Math.floor(Date.now() / 1000);
  await db.sql(`insert into auth.users(id) values ('${owner}');
    insert into public.settings(id,url_base) values (1,'https://synthetic.invalid/');
    insert into public.landings(id,name,user_id,workspace_currency,pixel_id) values ('${landingId}','synthetic','${owner}','ARS','${pixelId}');
    insert into public.gerencias(id,user_id,gerencia_id,workspace_currency) values (1,'${owner}',147,'ARS');
    insert into public.conversions(id,user_id,landing_id,phone,currency,estado,promo_code,contact_event_id,
      contact_event_time,assigned_gerencia_id,lead_gerencia_id,meta_pixel_id,pixel_id,fbc,from_meta_ads,test_event_code)
    values ('${journeyId}','${owner}','${landingId}','${phone}','ARS','lead','${promo}','contact-A',
      ${now-900},1,1,'${pixelId}','${pixelId}','fb.1.${(now-1000)*1000}.SyntheticCampaign',true,'');`);
  const api = await startApi(db, 'service_role', owner);
  let runtime;
  try {
    const entry = 'supabase/functions/conversions/index.ts';
    const extraExports = '\nexport {handleLead,handlePurchase,handleSimplePurchase,completePurchaseEventClaim,bindVerifiedPbadminContext,buyerLineageResolver,recoverCommercialLeadInbox};';
    const pbadminTrackingSecret = crypto.randomUUID();
    runtime = await handlerRuntime(api, { pbadminTrackingSecret, sourceOverrides: new Map([[join(root, entry), read(entry) + extraExports]]) });
    const { handleLead, handlePurchase, handleSimplePurchase, completePurchaseEventClaim, bindVerifiedPbadminContext } = runtime.modules.conversions;
    const dbErrors = [];
    let failCommercialRegistration = false;
    let delayedOrigin;
    let beforeLeadWrite;
    const client = createClient(api.url, api.jwt, {
      auth: { persistSession: false }, global: { async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, api.url);
        assert.ok(url.pathname.startsWith('/rest/v1/'));
        url.pathname = url.pathname.slice('/rest/v1'.length);
        if (beforeLeadWrite && url.pathname === '/conversions' && init?.method === 'PATCH' &&
            url.searchParams.get('estado') === 'neq.purchase' && JSON.parse(init.body).estado === 'lead') {
          const run = beforeLeadWrite;
          beforeLeadWrite = undefined;
          await run();
        }
        if (delayedOrigin && url.pathname === '/rpc/record_pbadmin_contact_journey') {
          delayedOrigin.started.resolve();
          await delayedOrigin.release.promise;
        }
        if (delayedOrigin && url.pathname === '/landings' && url.searchParams.get('select') === 'id,pixel_id' &&
            url.searchParams.has('id')) {
          delayedOrigin.pixelRead.resolve();
          return Response.json({message:'synthetic CAPI pixel lookup failed'}, {status:400});
        }
        if (failCommercialRegistration && url.pathname === '/rpc/record_pbadmin_contact_journey') {
          failCommercialRegistration = false;
          return Response.json({message:'synthetic transient failure'},{status:503});
        }
        const response = await fetch(url, init);
        if (!response.ok) {
          const error = await response.clone().json();
          // PostgREST returns 406 for a single-row RPC with zero rows. The
          // Supabase client maps this to null for the receiver's maybeSingle().
          const emptyHistory = url.pathname === '/rpc/purchase_account_history' &&
            error.code === 'PGRST116' && error.details === 'The result contains 0 rows';
          if (!emptyHistory) dbErrors.push({ path: url.pathname, error });
        }
        return response;
      } },
    });
    const landing = { user_id: owner, id: '', name: '', workspace_currency: 'ARS' };
    const config = { user_id: owner, pixel_id: pixelId, meta_access_token: 'synthetic-only', meta_currency: 'ARS',
      send_purchase_capi: true, send_first_purchase_capi: true, send_repeat_purchase_capi: true,
      include_purchase_type_capi: true, repeat_purchase_capi_window_days: 30, meta_ads_only_capi: true,
      send_geo_capi: false, geo_use_ipapi: false };
    async function pay(handler, operation, login, secondsAgo, info, verified = false, pixel = config) {
      const ctx = {};
      const input = { action: 'PURCHASE', phone, player_username: login, amount: 1000, currency: 'ARS',
        action_event_id: operation, transaction_id: operation, event_time: now-secondsAgo, ...info };
      if (verified) bindVerifiedPbadminContext(input);
      const response = await handler(client, input, landing, pixel, [pixel], ctx);
      assert.equal(response.status, 200, operation + ': ' + await response.text() + ' ' + JSON.stringify(dbErrors));
      await completePurchaseEventClaim(client, ctx, 'processed');
      const { data, error } = await client.from('conversions').select('*').eq('id', ctx.conversionId).single();
      assert.ifError(error); assert.ok(data?.purchase_event_id);
      assert.equal(data.purchase_transaction_id, operation.toUpperCase());
      return data;
    }

    const first = await pay(handlePurchase, 'paid-first', 'ana', 300, { agency_id: 147, promo_code: promo });
    assert.equal(first.id, journeyId);
    assert.equal(first.purchase_journey_start_id, journeyId);
    assert.equal(first.purchase_type, 'first');
    assert.equal(first.purchase_status_capi, 'enviado');

    const unknown = await pay(handleSimplePurchase, 'other-login', 'otro_jugador', 60, {});
    assert.equal(unknown.purchase_gerencia_id, null);
    assert.equal(unknown.purchase_journey_start_id, null, 'Different named player cannot inherit a verified root');
    assert.equal(unknown.purchase_type, 'repeat', 'Historic phone-only counting still records the payment');
    assert.equal(unknown.purchase_player_username, 'otro_jugador');
    assert.ok(!unknown.promo_code && !unknown.fbc && !unknown.fbp);
    assert.notEqual(unknown.purchase_status_capi, 'enviado');

    // A late delivery with the same promo occurred after the Contact and
    // before the already accepted payment. It must not rewrite that payment.
    const laterArrival = await pay(handlePurchase, 'paid-late', 'ana', 450, { agency_id: 147, promo_code: promo });
    assert.equal(laterArrival.purchase_journey_start_id, journeyId);
    assert.equal(laterArrival.purchase_type, 'repeat');
    assert.equal(laterArrival.purchase_event_time, now-450);
    assert.equal(laterArrival.purchase_status_capi, 'skipped_repeat_purchase_before_first');
    assert.notEqual(laterArrival.purchase_event_id, first.purchase_event_id);

    const events = runtime.sent.flatMap(send => send.events);
    assert.deepEqual(events.map(event => event.event_id), [first.purchase_event_id]);
    assert.equal(events[0].custom_data.purchase_type, 'first');
    const { data: storedFirst, error } = await client.from('conversions').select('*').eq('id', journeyId).single();
    assert.ifError(error); assert.deepEqual(storedFirst, first);
    const { count, error: claimError } = await client.from('purchase_event_claims').select('id', { count: 'exact', head: true }).eq('status', 'processed');
    assert.ifError(claimError); assert.equal(count, 3);
    assert.equal(runtime.blocked.length, 0);
    assert.deepEqual(dbErrors, []);

    await verifySignedLeadRedelivery({ db, client, runtime, owner, landingId, pixelId, pbadminTrackingSecret });

    // Exercise the real handlers, SQL identity checks and PostgREST together.
    // The HTTP signature and durable-replay protocol have their own transport tests.
    const acquiredPhone = '00000999';
    const ids = {pbadmin_administration_id: 25, pbadmin_user_id: 76};
    const newRoot = '19000000-0000-4000-8000-000000000011';
    const secondRoot = '19000000-0000-4000-8000-000000000012';
    await db.sql(`insert into public.gerencias(id,user_id,gerencia_id,workspace_currency) values
      (2,'${owner}',222,'ARS'),(3,'${owner}',333,'ARS'),(4,'${owner}',444,'ARS'),(5,'${owner}',555,'ARS');`);
    async function recordLead(id, code, secondsAgo, testRecovery = false) {
      await db.sql(`insert into public.conversions(id,user_id,landing_id,phone,currency,estado,promo_code,contact_event_id,
        contact_event_time,assigned_gerencia_id,meta_pixel_id,pixel_id,fbc,from_meta_ads,meta_origin_evidence,test_event_code)
        values ('${id}','${owner}','${landingId}','${acquiredPhone}','ARS','contact','${code}','contact-${id}',
          ${now-secondsAgo-30},1,'${pixelId}','${pixelId}','fb.1.${(now-secondsAgo-30)*1000}.SyntheticPaid',true,
          '{"version":1,"classification":"meta_ads","method":"fbc","parameters":["fbc"],"values":{},"observed_at":"${new Date((now-secondsAgo-30)*1000).toISOString()}"}','')`);
      const lead = { action:'FIRST_CUSTOMER_MESSAGE', phone:acquiredPhone, agency_id:147, manager_id:555,
        ...ids, event_time:now-secondsAgo, action_event_id:'lead-'+id, promo_code:code };
      bindVerifiedPbadminContext(lead);
      const leadConfig = {...config, send_lead_capi:true};
      const beforeSend = runtime.sent.length;
      if (delayedOrigin) {
        failCommercialRegistration = delayedOrigin.fail;
        let finished = false;
        const delivery = handleLead(client,lead,landing,leadConfig,[leadConfig],{}).then(
          () => { throw new Error('Expected the existing CAPI failure'); },
          error => { finished = true; return error; },
        );
        let finishedBeforeRegistration;
        let deadline;
        try {
          await Promise.race([
            Promise.all([delayedOrigin.started.promise, delayedOrigin.pixelRead.promise]),
            delivery.then(error => { throw new Error('Lead failed before the test reached both requests: ' + error.message); }),
            new Promise((_, reject) => {
              deadline = setTimeout(() => reject(new Error('The test could not observe both the origin and CAPI requests')), 5000);
            }),
          ]);
          await new Promise(resolve => setImmediate(resolve));
          finishedBeforeRegistration = finished;
        } finally {
          clearTimeout(deadline);
          delayedOrigin.release.resolve();
        }
        assert.equal((await delivery).message,'synthetic CAPI pixel lookup failed');
        assert.equal(finishedBeforeRegistration,false,'a CAPI exception must wait for the in-flight acquisition RPC');
        assert.equal(runtime.sent.length,beforeSend);
        const receipt = await client.from('conversion_inbox').insert({user_id:owner,action:'LEAD',
          action_event_id:lead.action_event_id,phone:lead.phone,promo_code:code,payload_raw:JSON.stringify(lead),
          pbadmin_tracking_verified:true,status:'received'}).select('id,status,response_body').single();
        assert.ifError(receipt.error);
        delayedOrigin = null;
        await runtime.modules.conversions.recoverCommercialLeadInbox(client,lead,owner,receipt.data);
        const recovered = await client.from('conversion_inbox').select('status,http_status').eq('id',receipt.data.id).single();
        assert.ifError(recovered.error);
        assert.deepEqual(recovered.data,{status:'received',http_status:null},'acquisition recovery cannot complete an interrupted CAPI delivery');
        assert.equal(runtime.sent.length,beforeSend);
        const saved = await client.from('conversions').select('pbadmin_contact_has_ad_origin').eq('id',id).single();
        assert.ifError(saved.error);
        assert.equal(saved.data.pbadmin_contact_has_ad_origin,true);
        return;
      }
      failCommercialRegistration = testRecovery;
      const status = await handleLead(client,lead,landing,leadConfig,[leadConfig],{});
      const message = await status.text();
      if (testRecovery) {
        assert.equal(status.status,503,message);
        assert.equal(runtime.sent.length,beforeSend+1,'the original Lead still reached Meta');
        assert.equal(failCommercialRegistration,false);
        const stored=await client.from('conversion_inbox').insert({user_id:owner,action:'LEAD',
          action_event_id:lead.action_event_id,phone:lead.phone,promo_code:code,payload_raw:JSON.stringify(lead),
          pbadmin_tracking_verified:true,status:'error',http_status:503,response_body:message,conversion_id:id}).select('id,status,response_body').single();
        assert.ifError(stored.error);
        const recover=runtime.modules.conversions.recoverCommercialLeadInbox;
        assert.equal(await recover(client,{...lead},owner,stored.data),null,'unsigned retries cannot recover a commercial origin');
        const changed={...lead,pbadmin_user_id:77};
        bindVerifiedPbadminContext(changed);
        assert.equal(await recover(client,changed,owner,stored.data),null,'another customer cannot recover this lead');
        const fixed=await recover(client,lead,owner,stored.data);
        assert.equal(fixed?.status,200);
        assert.equal(runtime.sent.length,beforeSend+1,'recovery must never resend the Lead');
        const receipt=await client.from('conversion_inbox').select('status,http_status,conversion_id').eq('id',stored.data.id).single();
        assert.ifError(receipt.error);
        assert.deepEqual(receipt.data,{status:'processed',http_status:200,conversion_id:id});
      } else {
        assert.equal(status.status,200,message);
      }
      const {data, error} = await client.from('conversions').select('pbadmin_administration_id,pbadmin_user_id,pbadmin_contact_has_ad_origin')
        .eq('id',id).single();
      assert.ifError(error);
      assert.deepEqual(data,{...ids,pbadmin_contact_has_ad_origin:true});
    }
    await recordLead(newRoot,'SOCIAL-acquired01',600);
    const replay = {action:'FIRST_CUSTOMER_MESSAGE',phone:acquiredPhone,agency_id:147,manager_id:555,...ids,
      event_time:now-600,action_event_id:'lead-'+newRoot,promo_code:'SOCIAL-acquired01'};
    bindVerifiedPbadminContext(replay);
    const sentBeforeReplay=runtime.sent.length;
    const replayResult=await handleLead(client,replay,landing,config,[config],{});
    assert.equal(replayResult.status,200,await replayResult.text());
    assert.equal(runtime.sent.length,sentBeforeReplay);
    // The same tenant, agency, phone and promo do not entitle a *different*
    // PBAdmin customer to read or mutate this customer's authenticated Lead.
    const beforeConflict = await client.from('conversions').select('*').eq('id',newRoot).single();
    assert.ifError(beforeConflict.error);
    const foreignFirst = {action:'FIRST_CUSTOMER_MESSAGE',...ids,pbadmin_user_id:78, phone:acquiredPhone,
      agency_id:147, manager_id:666, event_time:now-550, action_event_id:'foreign-lead', promo_code:'SOCIAL-acquired01'};
    bindVerifiedPbadminContext(foreignFirst);
    const foreignLeadCtx={};
    const foreignLead = await handleLead(client,foreignFirst,landing,config,[config],foreignLeadCtx);
    assert.equal(foreignLead.status,200,await foreignLead.text());
    assert.notEqual(foreignLeadCtx.conversionId,newRoot);
    const otherCustomerLead = await client.from('conversions').select('*').eq('id',foreignLeadCtx.conversionId).single();
    assert.ifError(otherCustomerLead.error);
    assert.equal(otherCustomerLead.data.pbadmin_user_id,78);
    assert.ok(!otherCustomerLead.data.fbc && !otherCustomerLead.data.promo_code);
    const afterConflict = await client.from('conversions').select('*').eq('id',newRoot).single();
    assert.ifError(afterConflict.error); assert.deepEqual(afterConflict.data,beforeConflict.data);
    const unpromoted = {...foreignFirst,pbadmin_user_id:79,action_event_id:'first-no-promo-owner-79',promo_code:''};
    bindVerifiedPbadminContext(unpromoted);
    const unpromotedCtx={};
    const unpromotedResponse=await handleLead(client,unpromoted,landing,config,[config],unpromotedCtx);
    assert.equal(unpromotedResponse.status,200,await unpromotedResponse.text());
    const noPromo=await client.from('conversions').select('pbadmin_user_id,fbc').eq('id',unpromotedCtx.conversionId).single();
    assert.ifError(noPromo.error); assert.equal(noPromo.data.pbadmin_user_id,79);
    assert.ok(!noPromo.data.fbc,'the 24h phone-only fallback must also respect the commercial owner');
    // A signed payment can still use its own old campaign. Only a signed
    // first message can enroll the campaign as a PBAdmin acquisition.
    const oldPurchase = await pay(handlePurchase,'commercial-old-unowned','ana',280,{...ids,agency_id:147,promo_code:promo},true);
    assert.equal(oldPurchase.pbadmin_contact_has_ad_origin,false);
    assert.equal(oldPurchase.pbadmin_attribution_conversion_id,null);
    const oldRoot = await client.from('conversions').select('pbadmin_user_id').eq('id',journeyId).single();
    assert.ifError(oldRoot.error);
    assert.equal(oldRoot.data.pbadmin_user_id,null);

    // A payment or a first message resolved only by the bot/time window may
    // advance this row, but cannot claim who acquired the original Contact.
    for (const [index, preliminary] of ['purchase', 'timestamp', 'purchase-then-timestamp', 'concurrent-purchase', 'purchase-same-customer'].entries()) {
      const contactId = '19000000-0000-4000-8000-00000000004' + index;
      const contactPhone = '0000008' + index;
      const contactCode = 'NEWCAMPAIGN-proof0' + index;
      const botPhone = '0000077' + index;
      const contact = await client.from('conversions').insert({
        id: contactId, user_id: owner, landing_id: landingId, phone: contactPhone,
        currency: 'ARS', estado: 'contact', promo_code: contactCode, contact_event_id: 'contact-' + index,
        contact_event_time: now - 600, created_at: new Date((now-600)*1000).toISOString(),
        assigned_gerencia_id: 1, telefono_asignado: botPhone, pixel_id: pixelId, meta_pixel_id: pixelId,
        from_meta_ads: true, fbc: 'fb.1.' + ((now-600)*1000) + '.SyntheticPaid',
        meta_origin_evidence: {version:1,classification:'meta_ads',method:'fbc',parameters:['fbc'],values:{},
          observed_at:new Date((now-600)*1000).toISOString()},
      });
      assert.ifError(contact.error);
      const incoming = {phone:contactPhone, agency_id:147, manager_id:555, ...ids, currency:'ARS'};
      const leadConfig = {...config, send_lead_capi:true};
      const hasPurchase = preliminary !== 'timestamp';
      const sameCustomer = preliminary === 'purchase-same-customer';
      const hasTimestampLead = preliminary !== 'purchase' && !sameCustomer;
      const sentBefore = runtime.sent.length;
      const eventTypes = start => runtime.sent.slice(start).flatMap(batch => batch.events.map(event => event.event_name));
      const confirmPayment = async () => {
        const paid = await pay(handlePurchase, 'paid-before-first-message-' + index, 'cuenta', 200,
          {...incoming, promo_code:contactCode}, true);
        assert.equal(paid.id, contactId);
        assert.equal(paid.purchase_status_capi, 'enviado');
      };
      if (preliminary === 'concurrent-purchase') beforeLeadWrite = confirmPayment;
      else if (hasPurchase) await confirmPayment();
      if (hasTimestampLead) {
        const unscoped = {...incoming, action:'FIRST_CUSTOMER_MESSAGE', bot_phone:botPhone,
          dateTime:new Date((now-598)*1000).toISOString(), event_time:now-598, action_event_id:'no-code-before-exact-' + index};
        bindVerifiedPbadminContext(unscoped);
        const ctx = {};
        const response = await handleLead(client, unscoped, landing, leadConfig, [leadConfig], ctx);
        assert.equal(response.status, 200, await response.text());
        assert.equal(ctx.conversionId, contactId);
        assert.equal(beforeLeadWrite, undefined, 'the purchase ran before the Lead UPDATE');
      }
      const expectedEvents = [...(hasPurchase ? ['Purchase'] : []), ...(hasTimestampLead ? ['Lead'] : [])];
      assert.deepEqual(eventTypes(sentBefore), expectedEvents, preliminary);
      const readContact = async () => {
        const {data,error} = await client.from('conversions').select('*').eq('id',contactId).single();
        assert.ifError(error);
        return data;
      };
      const before = await readContact();
      assert.equal(before.pbadmin_user_id, null, preliminary + ' must not claim an unowned Contact');
      assert.equal(before.pbadmin_administration_id, null);
      assert.equal(before.pbadmin_contact_has_ad_origin, null);
      if (hasTimestampLead) {
        assert.match(before.lead_attribution_status, /^bot_phone_timestamp_fallback\|/);
        assert.equal(before.lead_incoming_promo_code, '');
      }
      const leadCustomer = sameCustomer ? ids.pbadmin_user_id : 98;
      const correct = {...incoming, pbadmin_user_id:leadCustomer, action:'FIRST_CUSTOMER_MESSAGE',
        promo_code:contactCode, event_time:now-180, action_event_id:'signed-exact-' + index};
      bindVerifiedPbadminContext(correct);
      const sent = runtime.sent.length;
      const lead = await handleLead(client, correct, landing, leadConfig, [leadConfig], {});
      assert.equal(lead.status, 200, await lead.text());
      const enrolled = await readContact();
      assert.equal(enrolled.pbadmin_user_id, leadCustomer, 'the exact signed first message can establish its own acquisition');
      assert.equal(enrolled.pbadmin_administration_id, ids.pbadmin_administration_id);
      assert.equal(enrolled.pbadmin_contact_has_ad_origin, true);
      assert.equal(enrolled.estado, before.estado, 'a delayed first message must preserve a paid row');
      assert.equal(enrolled.purchase_event_id, before.purchase_event_id);
      assert.equal(enrolled.valor, before.valor);
      assert.equal(enrolled.purchase_status_capi, before.purchase_status_capi);
      assert.deepEqual(eventTypes(sent), hasTimestampLead ? [] : ['Lead'], preliminary);
      if (hasPurchase) {
        assert.equal(enrolled.purchase_pbadmin_user_id, ids.pbadmin_user_id);
        assert.equal(enrolled.purchase_pbadmin_administration_id, ids.pbadmin_administration_id);
        for (const key of ['pixel_id', 'pixel_attribution_conversion_id', 'purchase_player_username',
          'purchase_payload_raw', 'purchase_event_time', 'purchase_type', 'purchase_journey_start_id']) {
          assert.equal(enrolled[key], before[key], 'preserve the original payment ' + key);
        }
        const priorPurchase = await runtime.modules.conversions.buyerLineageResolver(
          client, owner, contactPhone, 'ARS', {purchase_gerencia_id:1,purchase_player_username:'cuenta'}, now, correct,
        )(enrolled);
        if (sameCustomer) {
          assert.equal(enrolled.purchase_journey_start_id, contactId);
          assert.equal(enrolled.purchase_pbadmin_journey_id, null, 'the late Lead does not modify the paid event');
          assert.equal(priorPurchase?.id, contactId);
        } else {
          assert.equal(priorPurchase, null, 'the Contact owner cannot inherit another customer’s purchase lineage');
        }
        const sentBeforeRepeat = runtime.sent.length;
        const repeat = await pay(handlePurchase, 'paid-by-original-sender-' + index, 'cuenta', 160,
          {...incoming, promo_code:contactCode}, true);
        assert.equal(repeat.purchase_type, 'repeat');
        assert.equal(repeat.purchase_journey_start_id, contactId);
        assert.equal(repeat.purchase_status_capi, 'enviado');
        assert.equal(repeat.pixel_id, pixelId);
        assert.deepEqual(eventTypes(sentBeforeRepeat), ['Purchase']);
      }
      if (hasTimestampLead) {
        assert.equal(enrolled.lead_event_id, before.lead_event_id);
      }
    }
    const scoped = {...ids, phone:acquiredPhone};
    const original = await pay(handlePurchase,'commercial-in-original-agency','original_login',310,
      {...scoped,agency_id:147,promo_code:'SOCIAL-acquired01',pbadmin_user_name:'Pepito'}, true);
    assert.equal(original.purchase_type,'first');
    assert.equal(original.purchase_pbadmin_user_name,'Pepito');
    assert.equal(original.purchase_pbadmin_journey_id,newRoot);
    const fallbackEmail = `${'a'.repeat(64)}@${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(59)}.invalid`;
    assert.equal(fallbackEmail.length,254);
    const verified = await pay(handlePurchase,'commercial-continued','new_login',250,
      {...scoped,agency_id:222,pbadmin_user_name:fallbackEmail}, true);
    assert.equal(verified.pbadmin_attribution_conversion_id,newRoot);
    assert.equal(verified.pbadmin_contact_has_ad_origin,true);
    assert.equal(verified.purchase_gerencia_id,2);
    assert.equal(verified.purchase_player_username,'new_login');
    assert.equal(verified.purchase_type,'repeat');
    assert.equal(verified.purchase_pbadmin_journey_id,newRoot);
    assert.equal(verified.purchase_pbadmin_user_name,fallbackEmail);
    assert.ok(!verified.promo_code && !verified.purchase_journey_start_id);
    assert.equal(verified.pixel_id,pixelId);
    assert.equal(verified.purchase_status_capi,'enviado');
    const beforeDisabled = runtime.sent.length;
    const disabled = await pay(handlePurchase,'commercial-repeat-disabled','new_login',240,
      {...scoped,agency_id:222}, true, {...config,send_repeat_purchase_capi:false});
    assert.equal(disabled.purchase_type,'repeat');
    assert.equal(disabled.purchase_status_capi,'skipped_repeat_purchase_capi_disabled');
    assert.equal(runtime.sent.length,beforeDisabled,'Meta must respect the repeat switch after an agency change');
    const repeat = await pay(handleSimplePurchase,'commercial-repeat','new_login',225,{...scoped,agency_id:222}, true);
    assert.equal(repeat.purchase_type,'repeat');
    assert.equal(repeat.purchase_pbadmin_journey_id,newRoot);
    assert.equal(repeat.pbadmin_attribution_conversion_id,newRoot);
    assert.equal(repeat.purchase_status_capi,'enviado');
    const explicit = await pay(handlePurchase,'commercial-old-promo','new_login',210,
      {...scoped,agency_id:444,promo_code:'SOCIAL-acquired01'}, true);
    assert.equal(explicit.pbadmin_attribution_conversion_id,newRoot);
    assert.ok(!explicit.promo_code && !explicit.purchase_journey_start_id);
    const unsigned = await pay(handlePurchase,'commercial-unsigned','new_login',200,{...scoped,agency_id:222});
    assert.equal(unsigned.pbadmin_contact_has_ad_origin,null);
    assert.equal(unsigned.pbadmin_attribution_conversion_id,null);
    assert.ok(!unsigned.fbc);
    const foreign = await pay(handlePurchase,'commercial-foreign','new_login',190,
      {...scoped,pbadmin_user_id:77,agency_id:222}, true);
    assert.equal(foreign.pbadmin_contact_has_ad_origin,false);
    assert.equal(foreign.pbadmin_attribution_conversion_id,null);
    assert.ok(!foreign.fbc);
    const unknownPromo = await pay(handlePurchase,'commercial-unknown-promo','new_login',185,
      {...scoped,agency_id:333,promo_code:'OTHER-unmatched'}, true);
    assert.equal(unknownPromo.pbadmin_contact_has_ad_origin,true);
    assert.equal(unknownPromo.pbadmin_attribution_conversion_id,null);
    assert.ok(!unknownPromo.fbc);
    const prefix = await pay(handlePurchase,'commercial-prefix-only','new_login',180,
      {...scoped,agency_id:333,promo_code:'SOCIAL'}, true);
    assert.equal(prefix.purchase_pbadmin_journey_id,null);
    assert.equal(prefix.pbadmin_attribution_conversion_id,null);
    assert.notEqual(prefix.promo_code,'SOCIAL-acquired01');
    await recordLead(secondRoot,'SOCIAL-newpromo01',150);
    const ambiguous = await pay(handlePurchase,'commercial-now-ambiguous','new_login',120,
      {...scoped,agency_id:222}, true);
    assert.equal(ambiguous.pbadmin_contact_has_ad_origin,true);
    assert.equal(ambiguous.pbadmin_attribution_conversion_id,null);
    assert.ok(!ambiguous.fbc);
    const ownJourney = await pay(handlePurchase,'commercial-explicit-new','first_login',70,
      {...scoped,agency_id:147,promo_code:'SOCIAL-newpromo01'}, true);
    assert.equal(ownJourney.id,secondRoot);
    assert.equal(ownJourney.purchase_type,'first');
    assert.equal(ownJourney.purchase_pbadmin_journey_id,secondRoot);
    assert.equal(ownJourney.purchase_journey_start_id,secondRoot);
    assert.equal(ownJourney.pbadmin_contact_has_ad_origin,true);
    assert.equal(ownJourney.purchase_status_capi,'enviado');
    const {buyerLineageResolver} = runtime.modules.conversions;
    const candidate = {...ownJourney, id:'19000000-0000-4000-8000-000000000030', pbadmin_user_id:null, pbadmin_administration_id:null};
    for(const [payload,compatible] of [[foreignFirst,false],[replay,true]]) {
      const lookup = buyerLineageResolver(client,owner,acquiredPhone,'ARS',
        {purchase_gerencia_id:1,purchase_player_username:'first_login'},now,payload);
      const resolved = await lookup(candidate);
      assert.equal(Boolean(resolved),compatible,'intermediate history must verify the actual root owner in PostgreSQL');
    }
    await recordLead('19000000-0000-4000-8000-000000000035','SOCIAL-recovery01',40,true);
    for (const [suffix, fail] of [['36',false], ['37',true]]) {
      delayedOrigin = { fail, started:Promise.withResolvers(), release:Promise.withResolvers(), pixelRead:Promise.withResolvers() };
      await recordLead('19000000-0000-4000-8000-0000000000'+suffix,'SOCIAL-delayed'+suffix,30);
    }
    const wireEvents=runtime.sent.flatMap(request=>request.events);
    for(const type of ['Lead','Purchase']) assert.ok(wireEvents.some(event=>event.event_name===type),type+' reached the transport');
    assert.doesNotMatch(JSON.stringify(wireEvents),/pbadmin_(administration|user)_id/);
    const commercialEvents = wireEvents.filter(event => [original.purchase_event_id, verified.purchase_event_id,
      repeat.purchase_event_id, ownJourney.purchase_event_id].includes(event.event_id));
    assert.deepEqual(commercialEvents.map(event => event.custom_data.purchase_type), ['first','repeat','repeat','first']);
    assert.doesNotMatch(JSON.stringify(commercialEvents),/Pepito|pbadmin_user_name/);
    assert.ok(!JSON.stringify(commercialEvents).includes(fallbackEmail));
    assert.equal(runtime.blocked.length,0);
    assert.deepEqual(dbErrors,[]);
    console.log('PASS signed commercial origin: direct Leads, reassigned agencies, classic fallback, buyer isolation, campaigns and duplicate-free purchase delivery');
    console.log('PASS purchase handlers through PostgREST: verified first, late repeat, missing agency with conflicting casino username, three completed claims');
  } finally {
    if (runtime) await runtime.close();
    await api.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await localDatabase();
  try { await verifyPurchaseReceiver(db); } finally { await db.close(); }
}
