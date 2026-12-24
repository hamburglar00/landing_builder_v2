import { buildPhoneNormalizerScript } from "./trackingScriptHelpers";
import { buildMetaBrowserHelpers } from "../../lib/tracking/metaBrowser";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeScriptJson(value: unknown) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => {
    switch (character) {
      case "<":
        return "\\u003c";
      case ">":
        return "\\u003e";
      case "&":
        return "\\u0026";
      case "\u2028":
        return "\\u2028";
      case "\u2029":
        return "\\u2029";
      default:
        return character;
    }
  });
}

export function buildPixelInitScript(
  pixelId: string,
  slug: string,
  phoneCountryCode = "54",
) {
  const safePixelId = pixelId.replace(/\D+/g, "");
  if (!safePixelId) return "";
  const storageNamespace = `landing-builder:${safePixelId}:${slug}`;

  return `<script>
    (function () {
      !function(f,b,e,v,n,t,s){
        if(f.fbq) return;
        n=f.fbq=function(){
          n.callMethod
            ? n.callMethod.apply(n, arguments)
            : n.queue.push(arguments);
        };
        if(!f._fbq) f._fbq=n;
        n.push=n;
        n.loaded=!0;
        n.version='2.0';
        n.queue=[];
        t=b.createElement(e);
        t.async=!0;
        t.src=v;
        s=b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t,s);
      }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');

      try {
        ${buildMetaBrowserHelpers()}
        var params = new URLSearchParams(window.location.search);
        var storageNamespace = ${escapeScriptJson(storageNamespace)};

        function sanitizeAddressBar(){
          try {
            var url = new URL(window.location.href);
            var sensitiveKeys = ['email', 'em', 'phone', 'ph', 'fn', 'ln', 'external_id', 'eid', 'ct', 'st', 'zip', 'country'];
            var changed = false;
            sensitiveKeys.forEach(function(key){
              if (url.searchParams.has(key)) {
                url.searchParams.delete(key);
                changed = true;
              }
            });
            if (changed) {
              window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
            }
          } catch (e) {}
        }

        ${buildPhoneNormalizerScript("normPhone")}

        function safeUUID(){
          if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
          }
          return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c){
            var r = Math.random() * 16 | 0;
            var v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
          });
        }

        var current = metaBrowser.identity(params, storageNamespace);
        var externalId;
        try { externalId = localStorage.getItem(storageNamespace + ':external_id'); } catch (_) {}
        // Only reuse our own opaque UUID. Older Classic URLs could supply arbitrary identifiers.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(externalId || '')) {
          externalId = safeUUID();
          try { localStorage.setItem(storageNamespace + ':external_id', externalId); } catch (_) {}
        }
        // The current document can still pass its form identity to the runtime after URL cleanup.
        window.__META = {
          PIXEL_ID: ${escapeScriptJson(safePixelId)}, scope: storageNamespace,
          current: current, externalId: externalId, safeUUID: safeUUID
        };
        sanitizeAddressBar();

        fbq('init', ${escapeScriptJson(safePixelId)}, {
          em: current.email || undefined,
          ph: normPhone(current.phone, ${escapeScriptJson(phoneCountryCode)}) || undefined,
          fn: current.fn || undefined,
          ln: current.ln || undefined,
          external_id: externalId
        });

        fbq('trackSingle', ${escapeScriptJson(safePixelId)}, 'PageView');
      } catch (e) {
        console.error('Meta Pixel init error', e);
      }
    })();
  </script>`;
}

export function buildPixelNoscript(pixelId: string) {
  const safePixelId = pixelId.replace(/\D+/g, "");
  if (!safePixelId) return "";

  return `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${escapeHtml(
    safePixelId,
  )}&amp;ev=PageView&amp;noscript=1" alt=""></noscript>`;
}
