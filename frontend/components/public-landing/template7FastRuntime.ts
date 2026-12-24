import { buildPublicLandingRuntimeSource, buildRuntimeConfig } from "./PublicLandingRuntimeScript";
import type { PublicLandingConfig } from "./types";
import { GATEWAY_ENTRY_TRANSITION_RUNTIME, resolveGatewayEntryBrand } from "../../lib/gateway-entry-transition";
import { gatewayOriginFor } from "../../lib/reyDeAses/gatewayOrigins";
import { gatewayEntryWait } from "../../lib/landing/gatewayEntry";
import { adaptTemplate8Runtime } from "./template8Runtime";
import { getMultiSkinBrand } from "../../lib/skin-branding";
import { landingEntryBrand } from "../../lib/landing/entryBrand";
import { MULTI_SKIN_CODES } from "../../lib/multi-skin-catalog";
import { buildTemplate7BoundedRequestScript } from './template7BoundedRequest';

function replaceOnce(source: string, from: string, to: string): string {
  if (source.split(from).length !== 2) throw new Error("Template 7 runtime contract changed");
  return source.replace(from, to);
}

export function buildTemplate7RuntimeConfig(
  slug: string,
  config: PublicLandingConfig,
  classicDeviceIdScript = "",
  transport: { apiBase?: string; assetBase?: string; engine?: "gateway" } = {},
) {
  const isTemplate8 = config.layout?.template === 8;
  return { ...buildRuntimeConfig({ slug, config, ...transport }), socialProofItems: [], automaticLandingSelection: !!classicDeviceIdScript,
    ...((config.layout?.template === 7 || config.layout?.template === 9) && gatewayEntryWait(config.gatewayEntry)?.continueButtonEnabled ? { creationScreen: true } : {}),
    ...(config.layout?.template === 9 ? { template: 7, entryTemplate: 9, ctaDestination: "atrio" } : {}),
    ...(isTemplate8 ? { template: 7, entryTemplate: 8, template8: true, ctaDestination: "atrio", targetProvider: "", cardIndex: null,
      template8Cards: (config.content?.template8?.cards || []).map((card, i) => {
        const skinCode = card.targetProvider === "multi_skin" ? card.multiSkinCode ?? "ganamos_plus" : null;
        const gatewayOrigin = gatewayOriginFor(card.targetProvider, skinCode) || "";
        const brand = resolveGatewayEntryBrand(card.targetProvider, skinCode ? getMultiSkinBrand(skinCode) : landingEntryBrand(card.targetProvider, skinCode, 8))!;
        return { ...card, index: i + 1, gatewayOrigin, transitionBrand: brand,
          transitionLogo: gatewayOrigin + brand.logo.replace(/\.avif$/, ".webp"),
          transitionLogoAvif: brand.logo.endsWith('.avif') ? gatewayOrigin + brand.logo : "",
        };
      }) } : {}),
  };
}

/** Reuses the proven tracking implementation; no second Contact/Pixel pipeline. */
export function buildTemplate7FastRuntime(
  slug: string,
  config: PublicLandingConfig,
  classicDeviceIdScript = "",
  includeConfig = true,
): string {
  const isTemplate8 = config.layout?.template === 8;
  const settings = buildTemplate7RuntimeConfig(slug, config, classicDeviceIdScript);
  const bootstrap = JSON.stringify(settings).replace(/[<>&\u2028\u2029]/g,
    value => `\\u${value.charCodeAt(0).toString(16).padStart(4, "0")}`);
  let source = buildPublicLandingRuntimeSource(true, !isTemplate8);
  source = replaceOnce(source, "    (function () {\n      var cfg", "    (function () {\n      if(window.__TEMPLATE7_REENTRY_PENDING__||window.__T7_RUNTIME_BOOTING__||window.__T7_RUNTIME_READY__)return;\n      window.__T7_RUNTIME_BOOTING__=true;\n      var cfg");
  source = replaceOnce(source, "      function failTemplate7(button) {", `${GATEWAY_ENTRY_TRANSITION_RUNTIME}
      ${buildTemplate7BoundedRequestScript()}
      var template7Transition = createGatewayEntryTransition(document.getElementById("gateway-entry-transition"));
      var template7EntryGeneration = 0;
      function template7TransitionUrl(raw) {
        var url = template7CheckedHandoff(raw);
        if (url.pathname === "/start") {
          url.pathname = "/prepare";
          if(cfg.targetProvider==="multi_skin"&&${JSON.stringify(MULTI_SKIN_CODES)}.indexOf(cfg.skinCode)!==-1)url.searchParams.set("skin",cfg.skinCode);
        }
        return url.href;
      }
      function failTemplate7(button, attempt) {
        if (attempt !== undefined && attempt !== template7EntryGeneration) return;
        if (window.__T7_SET_FORM_BUSY__) window.__T7_SET_FORM_BUSY__(button,false);
        if (template7Transition) template7Transition.finish();`);
  source = replaceOnce(source, "      function startTemplate7Gateway(name, phone, promoCode, atrioData, tracking, params, playerPassword) {", `      function startTemplate7Gateway(name, phone, promoCode, atrioData, tracking, params, playerPassword) {
        ${isTemplate8 ? "" : `var earlyAccountAttempt = cfg.entryTemplate === 9 && template7AttemptContext && !template7HasSavedName(atrioData) && typeof crypto.randomUUID === "function"
          ? (template7AttemptContext.earlyAccountAttempt || (template7AttemptContext.earlyAccountAttempt = crypto.randomUUID())) : undefined;
        `}if (template7HasSavedName(atrioData)) {
          name = atrioData.existingName; promoCode = atrioData.promoCode;
        }`);
  if (!isTemplate8) source = replaceOnce(source, "            experiment_cohort: window.__T9_ENTRY_COHORT__,", "            experiment_cohort: window.__T9_ENTRY_COHORT__,\n            early_account_attempt: earlyAccountAttempt,");
  source = replaceOnce(source, "      function processCtaClick(button, leadCaptureValues, playerPassword) {", `      function processCtaClick(button, leadCaptureValues, playerPassword) {
        if (template7UnavailableKey === template7DestinationKey()) return;
        var entryAttempt = template7EntryGeneration;`);
  source = replaceOnce(source, "                if (targetData && (cfg.template === 7", "                if (targetData && targetData.entryUnavailable === true) return targetData;\n                if (targetData && (cfg.template === 7");
  source = replaceOnce(source, "              var gatewayMode = cfg.template === 7;", "              if (targetData && targetData.entryUnavailable === true) { showTemplate7Unavailable(); return; }\n              var gatewayMode = cfg.template === 7;");
  // The busy state was already set by the click handler. Network discovery
  // can begin in the same turn, even when an embedded browser throttles frames.
  source = replaceOnce(source, "        window.requestAnimationFrame(function () {\n          var context = consumeContactContext();", "        Promise.resolve().then(function () {\n          if (entryAttempt !== template7EntryGeneration) return;\n          var context = consumeContactContext();");
  source = replaceOnce(source, "              var atrioMode = isAtrioDestination();", "              if (entryAttempt !== template7EntryGeneration) return;\n              var atrioMode = isAtrioDestination();");
  source = replaceOnce(source, "                  .then(function (handoffUrl) { navigateTemplate7Handoff(handoffUrl); })", "                  .then(function (handoffUrl) { if (entryAttempt === template7EntryGeneration) navigateTemplate7Handoff(handoffUrl, !template7HasSavedName(atrioData)); })");
  source = replaceOnce(source, "                    failTemplate7(button);\n                    if (error.code", "                    if (entryAttempt !== template7EntryGeneration) return;\n                    window.__T7_ENTRY_STARTED__ = false;\n                    failTemplate7(button, entryAttempt);\n                    if (error.code");
  source = replaceOnce(source, "              if (cfg.template === 7) failTemplate7(button);", "              if (cfg.template === 7) failTemplate7(button, entryAttempt);");
  source = replaceOnce(source, '        if (cfg.template === 7) setTemplate7Error("");', '        if (cfg.template === 7) { setTemplate7Error(""); if (!(window.__T7_SET_FORM_BUSY__ && window.__T7_SET_FORM_BUSY__(button,true)) && template7Transition) template7Transition.start(cfg.creationScreen ? "creating" : "preparing"); }');
  source = replaceOnce(source, "        setButtonText(button, getLoadingButtonText(button));", "        if (cfg.template !== 7) setButtonText(button, getLoadingButtonText(button));");
  source = replaceOnce(source, "           return data.handoff_url;".trimStart(), "return template7TransitionUrl(data.handoff_url);");
  source = replaceOnce(source, '      var panel = document.querySelector("[data-template7-handoff-panel]");', '      if(window.__T7_RETURN_CHECK__)window.__T7_RETURN_CHECK__.dismiss();\n      if (template7Transition) template7Transition.finish();\n      if(window.__T7_SET_FORM_BUSY__)window.__T7_SET_FORM_BUSY__(document.querySelector(\'[data-template7-form] [data-public-landing-cta]\'),false);\n      var panel = document.querySelector("[data-template7-handoff-panel]");');
  const selectionStart = source.indexOf("      function ensureAtrioPromise() {");
  const selectionEnd = source.indexOf("      function clearPrewarmedAtrioPromise() {", selectionStart);
  if (selectionStart < 0 || selectionEnd < 0) throw new Error("Template 7 destination selection changed");
  source = source.slice(0, selectionStart) + `
      function template7DestinationKey() { return cfg.slug; }
      function template7ReadyIdentity(retry) {
        return Promise.resolve(window.__LB_IDENTITY_READY__ || true).then(function(ready) {
          if (ready === true || !retry || !window.__LB_BOOTSTRAP_IDENTITY__) return ready;
          return window.__LB_BOOTSTRAP_IDENTITY__();
        }).then(function(ready) {
          if (typeof releaseTemplate7Identity === 'function') releaseTemplate7Identity(ready);
          return ready;
        });
      }
      function template7RequestDestination(body, retryIdentity) {
        var active = null, cancelled = false;
        var promise = template7ReadyIdentity(retryIdentity).then(function(ready) {
          if (cancelled || ready !== true) return null;
          active = window.__T7_FETCH_JSON__((cfg.apiBase || '/api') + '/template7/destination', {
            method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
          }, 12000);
          return active;
        }).catch(function(error) {
          if (!cancelled && window.__entryFunnel) window.__entryFunnel.emit('entry_error', {
            error_stage:'destination',error_code:error && error.code === 'request_timeout' ? 'request_timeout' : 'destination_unavailable',status:error && error.status
          });
          return null;
        });
        promise.cancel = function() { cancelled = true; if(active && active.cancel)active.cancel(); };
        return promise;
      }
      function ensureAtrioPromise() {
        window.__PUBLIC_LANDING_ATRIO_PROMISES = window.__PUBLIC_LANDING_ATRIO_PROMISES || {};
        clearPrewarmedAtrioPromise();
        var existing = window.__PUBLIC_LANDING_ATRIO_PROMISES[cfg.slug];
        if (existing) return observeTemplate7Destination(existing);
        var promise = template7RequestDestination({ landing_id: cfg.landingId, landing_slug: cfg.slug${classicDeviceIdScript ? ", device_id: getOrCreateDeviceId()" : ""} }, false);
        window.__PUBLIC_LANDING_ATRIO_PROMISES[cfg.slug] = promise;
        return observeTemplate7Destination(promise);
      }

      function cancelTemplate7Destination() {
        var map = window.__PUBLIC_LANDING_ATRIO_PROMISES || {};
        var promise = map[cfg.slug];
        if (promise && promise.cancel) promise.cancel();
        delete map[cfg.slug];
        if(window.__T7_DESTINATION_STATES__)delete window.__T7_DESTINATION_STATES__[cfg.slug];
      }

      function observeTemplate7Destination(promise) {
        window.__T7_DESTINATION_STATES__ = window.__T7_DESTINATION_STATES__ || {};
        var states = window.__T7_DESTINATION_STATES__;
        if (!states[cfg.slug] || states[cfg.slug].promise !== promise) {
          var state = { promise: promise, settled: false, value: null };
          states[cfg.slug] = state;
          promise.then(function(value) { state.settled = true; state.value = value; }, function() { state.settled = true; });
        }
        return promise;
      }

` + source.slice(selectionEnd);
  source = replaceOnce(source, "      function clearPrewarmedAtrioPromise() {", `      function clearPrewarmedAtrioPromise() {
        var existing = window.__PUBLIC_LANDING_ATRIO_PROMISES && window.__PUBLIC_LANDING_ATRIO_PROMISES[cfg.slug];
        if(existing)observeTemplate7Destination(existing);
        var state = window.__T7_DESTINATION_STATES__ && window.__T7_DESTINATION_STATES__[cfg.slug];
        if (state && (!state.settled || (state.value && state.value.entryUnavailable === true) || (state.value && (state.value.atrioClientId || state.value.atrio_client_id) &&
            (state.value.atrioId || state.value.atrio_id) && (state.value.atrioSlug || state.value.atrio_slug)))) return;`);
  // One bounded destination attempt replaces the old four-second soft timeout.
  source = replaceOnce(source, '? waitWithTimeout(ensureAtrioPromise(), 1500)', '? ensureAtrioPromise()');
  source = replaceOnce(source, '                return waitWithTimeout(ensureAtrioPromise(), 2500);', '                return null;');
  source = replaceOnce(source, '                failTemplate7(button);', '                window.__T7_ENTRY_STARTED__ = false;\n                failTemplate7(button, entryAttempt);');
  {
    source = replaceOnce(source, '      function init() {', `
      function template7RecoveryAttribution() {
        var params=queryParams(),tracking=collectMetaTrackingParams(params);
        var result={landing:cfg.slug,landing_resolution:landingResolution||'',target_provider:cfg.targetProvider,
          external_id:getOrCreateExternalId(),landing_attribution:tracking.landing_attribution,
          skin_code:cfg.targetProvider==='multi_skin'?cfg.skinCode:'',fbp:tracking.fbp||'',fbc:tracking.fbc||''};
        ['facebook','portofolio','cp','campana','conjunto','anuncio','utm_source','utm_medium','utm_campaign','utm_content','utm_term'].forEach(function(key){var value=params.get(key);if(value)result[key]=value;});
        if(cfg.template8&&cfg.cardIndex)result.card_index=String(cfg.cardIndex);
        return result;
      }
      function template7HasSavedName(advisor) {
        // A new visitor can already have an advisor reserved by a manager pool.
        return !!(advisor && advisor.preparationReady && advisor.existingName && advisor.promoCode);
      }
      var template7UnavailableKey = null;
      function clearTemplate7Unavailable() {
        template7UnavailableKey = null;
        var form = document.querySelector('[data-template7-form]');
        if (!form || !form.hasAttribute('data-entry-unavailable')) return;
        form.removeAttribute('data-entry-unavailable');
        form.style.removeProperty('display');
        var notice = document.querySelector('[data-retired-entry-notice]');
        if (notice) notice.remove();
      }
      function showTemplate7Unavailable() {
        template7UnavailableKey = template7DestinationKey();
        window.__T7_ENTRY_STARTED__ = false;
        clickLocked = false;
        if (window.__T7_RETURN_CHECK__) window.__T7_RETURN_CHECK__.dismiss();
        if (template7Transition) template7Transition.finish();
        var form = document.querySelector('[data-template7-form]');
        if (!form || form.hasAttribute('data-entry-unavailable')) return;
        form.setAttribute('data-entry-unavailable','');
        form.style.display = 'none';
        var notice = document.createElement('p');
        notice.setAttribute('data-retired-entry-notice','');
        notice.setAttribute('role','status');
        notice.textContent = 'Tu acceso está temporalmente fuera de servicio.';
        form.after(notice);
      }
      function warmTemplate7Entry() {
        var destinationKey = template7DestinationKey();
        var warmGeneration = template7EntryGeneration;
        function isCurrent() { return destinationKey === template7DestinationKey() && warmGeneration === template7EntryGeneration; }
        function resume(advisor, name, promo) {
          // The server still reuses this identity on submit. A late background
          // response must never pull an actively typing visitor off the form.
          if (!isCurrent() || window.__T7_ENTRY_STARTED__ || window.__T7_FORM_INTERACTED__) return;
          try { if(window.__entryFunnel)window.__entryFunnel.beginAttempt(); } catch (_) {}
          var entryAttempt = ++template7EntryGeneration;
          window.__T7_ENTRY_STARTED__ = true; clickLocked = true;
          if (window.__T7_RETURN_CHECK__) window.__T7_RETURN_CHECK__.claim();
          else if (template7Transition) template7Transition.start(cfg.creationScreen ? 'verifying' : 'preparing');
          return fetchWithEntryRecovery((cfg.apiBase || '/api') + '/template7/prepare', {
            method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
            body:serializeTemplate7Entry({${classicDeviceIdScript ? "device_id:getOrCreateDeviceId()," : ""}landing_id:cfg.landingId,landing_slug:cfg.slug,
              experiment_cohort: window.__T9_ENTRY_COHORT__, entry_funnel:window.__entryFunnel?window.__entryFunnel.context():undefined,
              atrio_client_id:advisor.atrioClientId || advisor.atrio_client_id,advisor_id:advisor.atrioId || advisor.atrio_id,
              advisor_slug:advisor.atrioSlug || advisor.atrio_slug,name:name,promo_code:promo,attribution:template7RecoveryAttribution()})
          }).then(readTemplate7EntryResponse).then(function(result){
            if (entryAttempt !== template7EntryGeneration) return;
            if(!result || typeof result.handoff_url !== 'string')throw new Error('entry pending');
            navigateTemplate7Handoff(template7TransitionUrl(result.handoff_url), false);
          }).catch(function(error){
            if (entryAttempt !== template7EntryGeneration) return;
            if(window.__entryFunnel)window.__entryFunnel.emit('entry_error',{error_stage:'account',error_code:error&&error.status===429?'rate_limited':error&&error.name==='AbortError'?'request_timeout':error&&error.status?'account_unavailable':'network_error',status:error&&error.status});
            window.__T7_ENTRY_STARTED__ = false; clickLocked = false;
            if(window.__T7_RETURN_CHECK__)window.__T7_RETURN_CHECK__.dismiss();
            if(template7Transition)template7Transition.finish();
            var nameField=document.querySelector('[data-template7-name]');if(nameField)nameField.value=name;
            if (error.code === 'player_password_required') showTemplate9PasswordRequired();
            else setTemplate7Error(accountRetryMessage());
          });
        }
        Promise.all([window.__LB_IDENTITY_READY__ || Promise.resolve(), ensureAtrioPromise()]).then(function (values) {
          var advisor = values[1];
          if (isCurrent() && advisor && advisor.entryUnavailable === true) { showTemplate7Unavailable(); return; }
          if (!isCurrent() || !advisor || window.__T7_ENTRY_STARTED__ || (window.__LB_IDENTITY_READY__ && values[0] !== true)) return;
          if (advisor.preparationReady) {
            if (!template7HasSavedName(advisor) || window.__T7_ENTRY_STARTED__) return;
            return resume(advisor,advisor.existingName,advisor.promoCode);
          }
          return fetch((cfg.apiBase || '/api') + '/template7/warm', {
            method: 'POST', credentials: 'same-origin', cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ${classicDeviceIdScript ? "device_id: getOrCreateDeviceId(), " : "experiment_cohort: window.__T9_ENTRY_COHORT__, "}landing_id: cfg.landingId, landing_slug: cfg.slug,
              atrio_client_id: advisor.atrioClientId || advisor.atrio_client_id,
              advisor_id: advisor.atrioId || advisor.atrio_id,
              advisor_slug: advisor.atrioSlug || advisor.atrio_slug })
          }).then(function (response) { return response.ok ? response.json() : null; }).then(function (result) {
            if(!isCurrent())return;
            if(result && typeof result.existing_name === 'string' && typeof result.promo_code === 'string') {
              advisor.preparationReady=true;advisor.existingName=result.existing_name;advisor.promoCode=result.promo_code;
              return resume(advisor,result.existing_name,result.promo_code);
            }
            if (result && typeof result.handoff_url === 'string' && !window.__T7_ENTRY_STARTED__ && !window.__T7_FORM_INTERACTED__) {
              var restored = new URL(result.handoff_url);
              if (restored.protocol === 'https:' && restored.pathname === '/prepare' && restored.searchParams.has('t')) {
                window.__T7_ENTRY_STARTED__ = true;
                navigateTemplate7Handoff(template7TransitionUrl(restored.href), false);
                return;
              }
            }
            if (window.__T7_RETURN_CHECK__) window.__T7_RETURN_CHECK__.dismiss();
            if (!result || !result.gateway_origin) return;
            var destination = new URL(result.gateway_origin);
            if (destination.protocol !== 'https:') return;
            var link = document.createElement('link'); link.rel = 'preconnect'; link.href = destination.origin;
            document.head.appendChild(link);
            window.__T7_GATEWAY_WARM__ = window.__T7_GATEWAY_WARM__ || {};
            if (!window.__T7_GATEWAY_WARM__[destination.origin]) window.__T7_GATEWAY_WARM__[destination.origin] = fetch(destination.origin + '/api/preparations/warm', { mode: 'no-cors', credentials: 'omit', cache: 'no-store' }).catch(function () {});
            return window.__T7_GATEWAY_WARM__[destination.origin];
          });
        }).catch(function () {}).finally(function(){
          if(!window.__T7_ENTRY_STARTED__ && window.__T7_RETURN_CHECK__)window.__T7_RETURN_CHECK__.dismiss();
        });
      }
      var template9PasswordReturn = cfg.entryTemplate === 9 && queryParams().has('__t9_choose_password');
      function init() {
        window.addEventListener('pageshow',function(event) {
          if(!event.persisted)return;
          template7EntryGeneration++;
          window.__T7_ENTRY_STARTED__=false;clickLocked=false;
          if(typeof template7PendingIdentityClick!=='undefined')template7PendingIdentityClick=null;
          if(template7Transition)template7Transition.finish();
          if(window.__T7_SET_FORM_BUSY__)window.__T7_SET_FORM_BUSY__(document.querySelector('[data-template7-form] [data-public-landing-cta]'),false);
          var state=window.__T7_DESTINATION_STATES__&&window.__T7_DESTINATION_STATES__[cfg.slug];
          if(state&&!state.settled)cancelTemplate7Destination();
          var name=document.querySelector('[data-template7-name]');
          document.querySelectorAll('[data-public-landing-cta]').forEach(function(button) {
            button.disabled=button.type!=='submit'&&(!name||!String(name.value||'').trim());
            setButtonText(button,getRestButtonText(button));
          });
          setTemplate7Error('');
        });
        function markFormIntent(event) {
          var target=event.target;
          if(!window.__T7_PROGRAMMATIC_FOCUS__&&target&&target.closest&&target.closest('[data-template7-form]'))window.__T7_FORM_INTERACTED__=true;
        }
        document.addEventListener('focusin',markFormIntent,{passive:true});
        document.addEventListener('input',markFormIntent,{passive:true});
        document.addEventListener('pointerdown',markFormIntent,{passive:true});
        if (!template9PasswordReturn) warmTemplate7Entry();`);
  }
  if (!classicDeviceIdScript) {
    // A very early click must not race the HttpOnly identity bootstrap. The
    // visitor can type immediately; only submission waits for the existing promise.
    source = replaceOnce(source, "      var clickLocked = false;", `
      var template7IdentityReady = !window.__LB_IDENTITY_READY__;
      var template7IdentityWaiting = !!window.__LB_IDENTITY_READY__;
      var template7PendingIdentityClick = null;
      function releaseTemplate7Identity(ok) {
        template7IdentityWaiting = false;
        template7IdentityReady = ok === true;
        if (template7PendingIdentityClick) {
          var pending = template7PendingIdentityClick;
          template7PendingIdentityClick = null;
          pending.disabled = false;
          window.__T7_ENTRY_STARTED__ = false;
          if(window.__T7_SET_FORM_BUSY__)window.__T7_SET_FORM_BUSY__(pending,false);
          if (template7Transition) template7Transition.finish();
          if (template7IdentityReady) handleCtaClick(pending);
          else setTemplate7Error(accountRetryMessage(pending));
        }
      }
      if (!template7IdentityReady) window.__LB_IDENTITY_READY__.then(releaseTemplate7Identity, function () { releaseTemplate7Identity(false); });
      var clickLocked = false;`);
    const validatedForm = '          var rawWhatsapp = whatsappInput ? String(whatsappInput.value || "").trim() : "";';
    source = replaceOnce(source, validatedForm, `          if (!template7IdentityReady) {
            window.__T7_ENTRY_STARTED__ = true;
            if (!template7PendingIdentityClick) { template7PendingIdentityClick = button; button.disabled = true; if (!(window.__T7_SET_FORM_BUSY__ && window.__T7_SET_FORM_BUSY__(button,true)) && template7Transition) template7Transition.start("preparing"); }
            if (!template7IdentityWaiting && window.__LB_BOOTSTRAP_IDENTITY__) {
              template7IdentityWaiting = true;
              window.__LB_BOOTSTRAP_IDENTITY__().then(releaseTemplate7Identity, function () { releaseTemplate7Identity(false); });
            }
            return;
          }
${validatedForm}`);
  }
  // These functions only decorate templates 2/4/5. Leave attribution, identity,
  // phone normalization, retry and deduplication byte-for-byte unchanged.
  const decorationStart = source.indexOf("      function initSocialProof() {");
  const warmStart = source.indexOf("      function template7RecoveryAttribution() {", decorationStart);
  const decorationEnd = warmStart >= 0 ? warmStart : source.indexOf("      function init() {", decorationStart);
  if (decorationStart < 0 || decorationEnd < 0) throw new Error("Template 7 decorations changed");
  source = source.slice(0, decorationStart) + source.slice(decorationEnd);
  for (const call of ["        initSocialProof();", "        initTemplate4LiveDetails();", "        initTemplate5LiveDetails();"]) {
    source = replaceOnce(source, call, "");
  }
  source = replaceOnce(source,
    '      if (document.readyState === "loading") {\n        document.addEventListener("DOMContentLoaded", init, { once: true });\n      } else {\n        init();\n      }',
    // Placed after the form: do not wait for unrelated deferred scripts/hydration.
    `      init();
      window.__T7_RUNTIME_READY__=true;
      if(window.__T7_ASSET_READY__)window.__T7_ASSET_READY__();
      if(template9PasswordReturn){
        if(window.__T7_RETURN_CHECK__)window.__T7_RETURN_CHECK__.dismiss();
        showTemplate9PasswordRequired();
      }
      var early=window.__T7_EARLY_ACTION__;
      window.__T7_EARLY_ACTION__=null;
      if(early&&early.isConnected&&!early.disabled)early.click();`,
  );
  if (classicDeviceIdScript) {
    // React's document hydration root can stop early discrete events before
    // they reach native button listeners. Capture above that root; the existing
    // click lock and Contact deduplication still own submission.
    source = replaceOnce(source,
      '          button.addEventListener("click", function (event) { if (button.type === "submit") event.preventDefault(); handleCtaClick(button); });',
      `          window.addEventListener("click", function (event) {
            if (event.target && event.target.nodeType && button.contains(event.target)) {
              if (button.type === "submit") event.preventDefault();
              handleCtaClick(button);
            }
          }, true);`,
    );
    source = replaceOnce(source, "body: serializeTemplate7Entry({\n            landing_id: cfg.landingId,",
      "body: serializeTemplate7Entry({\n            device_id: getOrCreateDeviceId(),\n            landing_id: cfg.landingId,");
    source = replaceOnce(source, "      var clickLocked = false;", classicDeviceIdScript + "\n      var clickLocked = false;");
  }
  const readWhatsapp = '          var rawWhatsapp = whatsappInput ? String(whatsappInput.value || "").trim() : "";';
  source = replaceOnce(source, readWhatsapp, `          if (window.__T7_WHATSAPP_FORM_SUBMITTED__) window.__T7_WHATSAPP_FORM_SUBMITTED__();
          template7EntryGeneration++;
          window.__T7_ENTRY_STARTED__ = true;
${readWhatsapp}`);
  if (isTemplate8) source = adaptTemplate8Runtime(source, !!classicDeviceIdScript);
  return includeConfig ? `window.__PUBLIC_LANDING_RUNTIME_CONFIG__=${bootstrap};${source}` : source;
}
