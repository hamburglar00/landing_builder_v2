import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

// Against the public HTTP entrypoint, the receipt must be created by Builder.
// The constraint makes only this contact's enrollment fail in real PostgreSQL.
export async function verifySignedLeadRedelivery({ db, client, runtime, owner, landingId, pixelId, pbadminTrackingSecret }) {
  const profile = 'synthetic-client';
  const phone = '00000722';
  const promo = 'REPAIR-00722';
  const id = '19000000-0000-4000-8000-000000000072';
  const time = Math.floor(Date.now() / 1000) - 30;
  await db.sql(`insert into public.profiles(id,role,nombre) values ('${owner}','client','${profile}');
    update public.landings set landing_tag='REPAIR' where id='${landingId}';
    insert into public.conversions_config(user_id,pixel_id,meta_access_token,send_lead_capi,meta_ads_only_capi,send_geo_capi)
      values ('${owner}','${pixelId}','synthetic-only',true,true,false);`);
  const { error } = await client.from('conversions').insert({
    id, user_id: owner, landing_id: landingId, phone, promo_code: promo, estado: 'contact', currency: 'ARS',
    assigned_gerencia_id: 1, pixel_id: pixelId, meta_pixel_id: pixelId, contact_event_id: 'repair-contact',
    contact_event_time: time - 30, from_meta_ads: true, fbc: 'fb.1.' + ((time - 30) * 1000) + '.SyntheticPaid',
    meta_origin_evidence: {version: 1, classification: 'meta_ads', method: 'fbc', observed_at: new Date((time - 30) * 1000).toISOString()},
  });
  assert.ifError(error);
  const actionId = 'http-repair-722';
  const raw = JSON.stringify({action: 'FIRST_CUSTOMER_MESSAGE', action_event_id: actionId, agency_id: 147,
    manager_id: 555, pbadmin_administration_id: 25, pbadmin_user_id: 76, phone, promo_code: promo, event_time: time});
  const signature = createHmac('sha256', pbadminTrackingSecret).update(`pbadmin-tracking-v1\n${profile}\n${raw}`).digest('hex');
  const post = () => fetch(`${runtime.base}/functions/v1/conversions?name=${profile}`, {method: 'POST', body: raw,
    headers: {'content-type': 'application/json', 'x-pbadmin-tracking-signature': 'v1=' + signature}});
  async function receipt() {
    const {data, error} = await client.from('conversion_inbox')
      .select('id,status,http_status,response_body,conversion_id,pbadmin_tracking_verified')
      .eq('user_id',owner).eq('action_event_id',actionId).single();
    assert.ifError(error);
    return data;
  }
  const transportStart = runtime.sent.length;
  await db.sql(`alter table private.pbadmin_contact_journeys add constraint test_enrollment_failure
    check (conversion_id <> '${id}') not valid;`);
  let pending;
  try {
    const first = await post();
    const body = await first.text();
    assert.equal(first.status, 503, body);
    pending = await receipt();
    assert.equal(pending.status, 'error');
    assert.equal(pending.http_status, 503);
    assert.equal(pending.response_body, body);
    assert.equal(pending.pbadmin_tracking_verified, true);
    assert.equal(pending.conversion_id, id);
    assert.deepEqual(runtime.sent.slice(transportStart).flatMap(batch => batch.events.map(event => event.event_name)), ['Lead']);
  } finally {
    await db.sql('alter table private.pbadmin_contact_journeys drop constraint test_enrollment_failure');
  }
  const second = await post();
  assert.equal(second.status, 200, await second.text());
  const repaired = await receipt();
  assert.equal(repaired.id, pending.id);
  assert.equal(repaired.status, 'processed');
  assert.equal(repaired.http_status, 200);
  const origin = await client.from('conversions').select('pbadmin_contact_has_ad_origin').eq('id',id).single();
  assert.ifError(origin.error);
  assert.equal(origin.data.pbadmin_contact_has_ad_origin, true);
  assert.equal(runtime.sent.length, transportStart + 1);
  assert.equal(runtime.blocked.length, 0);
  console.log('PASS signed first-message HTTP redelivery: one CAPI event, stored 503, same receipt recovered');
}
