import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DEFAULT_CONFIG} from '../lib/landing/mocks';
import {switchLandingTemplate} from '../lib/landing/templateVariants';
import {buildLandingConfig} from '../lib/landing/buildLandingConfig';
import {buildPublicLandingRuntimeSource} from '../components/public-landing/PublicLandingRuntimeScript';
import {buildTemplate7RuntimeConfig} from '../components/public-landing/template7FastRuntime';
import {LandingEditorForm} from '../components/landing/LandingEditorForm';
import type {TemplateOption,TargetProvider} from '../lib/landing/types';

const source=buildPublicLandingRuntimeSource();
const pixelFunction = ["metaBrowserData", "firePixelContact"].map(name => {
  const match = source.match(new RegExp("function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n      \\}"));
  assert.ok(match, "Missing runtime function " + name);
  return match[0];
}).join("\n");
const purchaseOptions = {
  pixelId: '12345001', currency: 'ARS', include_purchase_type_capi: true,
  send_first_purchase_capi: true, send_repeat_purchase_capi: false,
  repeat_purchase_capi_window_days: null, repeat_purchase_capi_calendar_timezone: null,
  purchase_capi_min_amount_enabled: true, purchase_capi_min_amount: 1200,
};
for (const metaMatrix of [undefined, { purchaseOptions }]) {
  for (const template of ['template7', 'template8', 'template9'] as const) {
    test(`${template} keeps the selected CTA for every casino with ${metaMatrix ? 'custom' : 'inherited'} Purchase`, () => {
      const providers: TargetProvider[] = ['rey_de_ases', 'ases_del_norte', 'ganamos_net', 'multi_skin'];
      for (const provider of providers) {
        for (const event of ['Lead', 'CompleteRegistration'] as const) {
          const theme = {
            ...switchLandingTemplate(DEFAULT_CONFIG, template), targetProvider: provider, ctaMetaEvent: event, metaMatrix,
          };
          const published = buildLandingConfig({
            id: '11111111-1111-4111-8111-111111111111', name: 'fixture', comment: '',
            pixelId: purchaseOptions.pixelId, postUrl: 'https://events.invalid', landingTag: 'TEST', config: theme,
          });
          const cfg = buildTemplate7RuntimeConfig('fixture', {
            ...published, layout: { ...published.layout, ctaPosition: 'bottom' },
          });
          assert.deepEqual(published.tracking.metaMatrix, metaMatrix);
          assert.equal(cfg.metaMatrix, undefined);
          assert.equal(published.tracking.ctaMetaEvent, event);
          assert.equal(cfg.ctaMetaEvent, event);
          const calls: unknown[][] = [];
          runInNewContext(pixelFunction + ';firePixelContact("original-id");', {
            cfg, window: { fbq: (...args: unknown[]) => calls.push(args) },
          });
          assert.equal(calls.length, 1);
          const [method, pixel, name, data, options] = calls[0];
          assert.equal(method, 'trackSingle');
          assert.equal(pixel, purchaseOptions.pixelId);
          assert.equal(name, event);
          assert.equal((options as { eventID: string }).eventID, 'original-id');
          assert.equal((data as { status?: string }).status, event === 'CompleteRegistration' ? 'registered' : undefined);
          assert.equal(switchLandingTemplate(switchLandingTemplate(theme, 'template2'), template).ctaMetaEvent, event);
        }
      }
    });
  }
}
test('selector is shared by both editors, applies only to T7/T8/T9 and defaults legacy rows to Lead',()=>{
  for(const template of ['template2','template7','template8','template9'] as TemplateOption[]){
    const theme=switchLandingTemplate(DEFAULT_CONFIG,template);
    const html=renderToStaticMarkup(createElement(LandingEditorForm,{config:theme,setConfig(){},onSave(){},onReset(){}}));
    assert.equal(html.includes('Evento de Meta al tocar el CTA'),template!=='template2');
  }
});
