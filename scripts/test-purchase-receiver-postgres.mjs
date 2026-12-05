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
    drop column conversation_started_event_id, drop column meta_origin_evidence;
    alter table public.gerencias add column nombre text;`);
  for (const file of [
    '20260610203000_conversions_main_promo_unique.sql',
    '20261114185220_internal_journey_and_meta_origin_evidence.sql',
    '20261116160158_meta_transport_log_metadata.sql',
    '20261125193655_atrio_meta_journey_events.sql',
    '20261205010809_scope_purchase_to_player_agency.sql',
    '20261205012707_serialize_phone_purchase_fallback.sql',
    '20261205043657_classify_purchases_by_promotion_journey.sql',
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
    const extraExports = '\nexport {handlePurchase,handleSimplePurchase,completePurchaseEventClaim};';
    runtime = await handlerRuntime(api, { sourceOverrides: new Map([[join(root, entry), read(entry) + extraExports]]) });
    const { handlePurchase, handleSimplePurchase, completePurchaseEventClaim } = runtime.modules.conversions;
    const dbErrors = [];
    const client = createClient(api.url, api.jwt, {
      auth: { persistSession: false }, global: { async fetch(input, init) {
        const url = new URL(input);
        assert.equal(url.origin, api.url);
        assert.ok(url.pathname.startsWith('/rest/v1/'));
        url.pathname = url.pathname.slice('/rest/v1'.length);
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
    async function pay(handler, operation, login, secondsAgo, info) {
      const ctx = {};
      const input = { action: 'PURCHASE', phone, player_username: login, amount: 1000, currency: 'ARS',
        action_event_id: operation, transaction_id: operation, event_time: now-secondsAgo, ...info };
      const response = await handler(client, input, landing, config, [config], ctx);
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
