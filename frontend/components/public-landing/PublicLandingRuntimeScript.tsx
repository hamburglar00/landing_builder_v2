import { publicLandingMetaRules } from "../../../supabase/functions/_shared/landing-meta-matrix";
import type { PublicLandingConfig } from "./types";
import { buildPhoneNormalizerScript } from "./trackingScriptHelpers";
import { buildTemplate7HandoffRuntimeScript } from "./template7HandoffScript";
import { buildArgentinaWhatsappNormalizerScript } from "@/lib/landing/argentinaWhatsapp";
import { captureLandingResolution } from "@/lib/landing/resolution";
import { ENTRY_REQUEST_RECOVERY_SCRIPT } from "@/lib/reyDeAses/request-recovery";
import { buildEntryFunnelRuntimeScript } from "@/lib/landing/entryFunnel.client";
import { buildLandingFbcFactoryScript } from "@/lib/tracking/landingFbc";
import { META_EBP_COLLECTOR_URL } from "@/lib/meta/ebpAssetManifest";
import { buildLandingPhoneRequestFactoryScript } from "@/lib/landing/landingPhoneRequest.client";
import { fitTemplate4Messages } from "./template4Motion";
import { usesAtrioTemplate } from "../../lib/landing/template-classification";

type Props = {
  slug: string;
  config: PublicLandingConfig;
  engine?: 'classic' | 'constructor' | 'gateway';
  apiBase?: string;
  assetBase?: string;
};

const SOCIAL_PROOF_ITEMS = [
  { quote: "Muy buena atencion, me respondieron al toque 🙌", name: "Nico R." },
  { quote: "Me guiaron con paciencia y buena onda ✅", name: "Juan P." },
  { quote: "Todo super claro, sin vueltas y rapido 💬", name: "Mica F." },
  { quote: "Atencion de diez, se nota que estan atentos 🤝", name: "Seba L." },
  { quote: "Respondieron enseguida y me ayudaron con todo ⚡", name: "Romi D." },
  { quote: "Muy buena predisposicion desde el primer mensaje 🙏", name: "Lau T." },
  { quote: "Me explicaron todo facil y con mucha claridad ✨", name: "Dario C." },
  { quote: "Da confianza cuando te responden tan rapido 📲", name: "Cami V." },
  { quote: "Excelente trato, muy humanos para atender 😊", name: "Pablo M." },
  { quote: "Me senti bien acompañado en todo momento 🙌", name: "Gise A." },
  { quote: "Rapidos, claros y muy atentos ✅", name: "Fede L." },
  { quote: "La atencion fue simple y re amable 💬", name: "Sofi B." },
  { quote: "Siempre contestan con buena onda 🤝", name: "Tomi A." },
  { quote: "Me resolvieron la consulta en minutos ⚡", name: "Vale M." },
  { quote: "Muy prolijos para explicar cada paso ✨", name: "Leo C." },
  { quote: "Atencion cercana, nada robotica 😊", name: "Flor G." },
  { quote: "Te responden rapido y van al punto 📲", name: "Maxi N." },
  { quote: "Buena energia y mucha predisposicion 🙏", name: "Agus R." },
  { quote: "Todo facil desde el primer WhatsApp ✅", name: "Dani P." },
  { quote: "Me gusto la claridad con la que atienden 💬", name: "Juli S." },
  { quote: "Super atentos, se nota el compromiso 🙌", name: "Mati V." },
  { quote: "Muy buena respuesta, cero vueltas ⚡", name: "Carla D." },
  { quote: "Atencion amable y bien organizada 🤝", name: "Lucas E." },
  { quote: "Me ayudaron rapido y con paciencia 😊", name: "Meli Q." },
  { quote: "Siempre atentos a cada mensaje 📲", name: "Nacho T." },
  { quote: "Muy claro todo, excelente predisposicion ✨", name: "Ana K." },
  { quote: "Se nota que hay equipo atras respondiendo 🙌", name: "Bruno F." },
  { quote: "Buena atencion y seguimiento constante ✅", name: "Rocio L." },
  { quote: "Responden rapido y con trato cordial 💬", name: "Marcos H." },
  { quote: "Todo ordenado, claro y muy humano 🤝", name: "Pau M." },
];

const META_PARAM_BUILDER_PUBLIC_PATH =
  "/vendor/meta-capi-param-builder/1.3.1/clientParamBuilder.bundle.js";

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

export function buildRuntimeConfig({ slug, config, engine = 'constructor', apiBase = '/api', assetBase = '' }: Props) {
  const runtimeConfig = {
    slug,
    engine,
    apiBase,
    assetBase,
    automaticLandingSelection: engine === 'classic',
    landingId: config.id,
    landingName: config.name,
    ...(config.whatsappPilotDiagnostics === true ? { whatsappPilotDiagnostics: true } : {}),
    ...(config.whatsappPilotDiagnostics === true ? { metaMatrix: publicLandingMetaRules(config.tracking?.metaMatrix) } : {}),
    pixelId: String(config.tracking?.pixelId || "").trim(),
    storageNamespace: `landing-builder:${String(config.tracking?.pixelId || "").replace(/\D+/g, "") || "no-pixel"}:${slug}`,
    postUrl: config.tracking?.postUrl || "",
    landingTag: config.tracking?.landingTag || "LP",
    sendContactPixel: config.tracking?.sendContactPixel !== false,
    ctaMetaEvent: usesAtrioTemplate(Number(config.layout?.template)) || config.layout?.template === 11
      ? config.tracking?.ctaMetaEvent === "CompleteRegistration" ? "CompleteRegistration" : "Lead" : null,
    ctaDestination: config.layout?.template === 7 ? "atrio" : "whatsapp",
    targetProvider: config.tracking?.target_provider === "multi_skin"
      ? "multi_skin"
      : config.tracking?.target_provider === "ases_del_norte"
        ? "ases_del_norte"
        : config.tracking?.target_provider === "ganamos_net"
          ? "ganamos_net"
        : "rey_de_ases",
    skinCode: config.tracking?.skin_code || "",
    atrioRedirectUrl: config.tracking?.atrioRedirectUrl || "",
    atrioClientId: config.tracking?.atrioClientId || "",
    atrioId: config.tracking?.atrioId || "",
    atrioSlug: config.tracking?.atrioSlug || "",
    phoneCountryCode: config.tracking?.phoneCountryCode || "54",
    workspaceCurrency: String(config.workspaceCurrency || config.tracking?.workspaceCurrency || config.tracking?.currency || "ARS").trim().toUpperCase(),
    ctaText: config.content?.ctaText || "¡Contactar ya!",
    template: config.layout?.template || 1,
    template7Whatsapp: config.template7Capture?.whatsapp === true,
    phoneSelectionMode: config.phoneSelection?.mode || "",
    backgroundMode: config.background?.mode || "",
    metaIpCollectorUrl: process.env.NEXT_PUBLIC_META_IP_COLLECTOR_URL || "",
    metaParamBuilderSrc: assetBase + META_PARAM_BUILDER_PUBLIC_PATH,
    metaEbpCollectorSrc: assetBase + META_EBP_COLLECTOR_URL,
    whatsappPrefillText:
      config.interactions?.enabled && config.interactions.whatsappPrefillText
        ? config.interactions.whatsappPrefillText
        : "",
    leadCapture: {
      enabled: config.layout?.template !== 10 && config.leadCapture?.enabled === true,
      title:
        config.leadCapture?.title ||
        "Desbloqueá atención personalizada",
      description:
        config.leadCapture?.description ||
        "Completá tus datos o seguí directo a WhatsApp.",
      fields: {
        firstName: config.leadCapture?.fields?.firstName === true,
        lastName: config.leadCapture?.fields?.lastName === true,
        phone: config.leadCapture?.fields?.phone === true,
        email: config.leadCapture?.fields?.email === true,
      },
    },
    emailCapture: { enabled: config.emailCapture?.enabled === true },
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
    socialProofItems: SOCIAL_PROOF_ITEMS,
  };

  return runtimeConfig;
}

export function buildPublicLandingRuntimeSource(includeEntryFunnel = false, accountPresentation = false) {
  const script = `
    (function () {
      var cfg = window.__PUBLIC_LANDING_RUNTIME_CONFIG__ || {};
      try { delete window.__PUBLIC_LANDING_RUNTIME_CONFIG__; } catch (e) {}
      ${includeEntryFunnel ? buildEntryFunnelRuntimeScript() : ""}
      var clickLocked = false;
      var template11Warmup = null;
      var template11ContactEventId = "";
      var template11Refresh = null;
      var template11SupportPhone = "";
      var landingResolution = (${captureLandingResolution.toString()})(cfg.slug, cfg.automaticLandingSelection === true);
      var template7ContactSent = false;
      var template7AttemptContext = null;
      var noPhoneTimer = null;
      var phoneRequests = null;
      var phoneVisualAttempt = 0;
      var phoneDiagnosticSequence = 0;
      var scopedFbc = (${buildLandingFbcFactoryScript()})({landingId:cfg.landingId,slug:cfg.slug,workspaceCurrency:cfg.workspaceCurrency,pixelId:cfg.pixelId});
      var metaTracking = {
        fbp: "",
        fbc: "",
        clientIpAddress: "",
        clientIpIssuedAt: null,
        clientIpProof: ""
      };
      var metaIpCollectorPromise = null;
      var metaParamBuilderPromise = null;
      var officialMetaTracking = null;
      var prearmedContact = null;
      var journeyStartInFlight = false;
      var leadCaptureModal = null;
      var pendingLeadCaptureButton = null;
      var CONTACT_DEDUP_TTL_MS = 5 * 60 * 1000;
      var JOURNEY_START_DEDUP_TTL_MS = CONTACT_DEDUP_TTL_MS;
      var SOCIAL_PROOF_INTERVAL_MS = 5000;

      function queryParams() {
        try { return new URLSearchParams(window.location.search); }
        catch (e) { return new URLSearchParams(); }
      }

      function deviceType() {
        var ua = (navigator.userAgent || "").toLowerCase();
        if (/tablet|ipad/.test(ua)) return "tablet";
        if (/mobi|iphone|android/.test(ua)) return "mobile";
        return "desktop";
      }

      ${buildPhoneNormalizerScript("normalizePhone")}
      ${buildArgentinaWhatsappNormalizerScript("normalizeArgentinaWhatsapp")}
      ${buildTemplate7HandoffRuntimeScript(accountPresentation)}
      ${ENTRY_REQUEST_RECOVERY_SCRIPT}
      function setTemplate7Error(message) {
        var error = document.querySelector("[data-template7-error]");
        if (!error) return;
        error.textContent = message || "";
        error.hidden = !message;
      }

      function accountRetryMessage(button) {
        var cta = button || document.querySelector("[data-public-landing-rest-label]");
        var label = String((cta && getRestButtonText(cta)) || cfg.ctaText || "").trim();
        var action = label ? 'Tocá «' + label + '» otra vez' : "Tocá el botón otra vez";
        return "Se cortó la conexión antes de terminar. " + action + ": seguimos desde donde quedó, sin volver a cargar tus datos.";
      }

      function failTemplate7(button) {
        if (window.__entryFunnel) window.__entryFunnel.emit("entry_error", { error_code: "account_unavailable" });
        clickLocked = false;
        button.disabled = false;
        setButtonText(button, getRestButtonText(button));
        setTemplate7Error(accountRetryMessage(button));
      }

      function startTemplate7Gateway(name, phone, promoCode, atrioData, tracking, params) {
        var advisorId = firstNonEmpty([atrioData && atrioData.atrioId, atrioData && atrioData.atrio_id]);
        var advisorSlug = firstNonEmpty([atrioData && atrioData.atrioSlug, atrioData && atrioData.atrio_slug]);
        var atrioClientId = firstNonEmpty([atrioData && atrioData.atrioClientId, atrioData && atrioData.atrio_client_id]);
        if (!advisorId || !advisorSlug || !atrioClientId) return Promise.reject(new Error("advisor unavailable"));
        return fetchWithEntryRecovery((cfg.apiBase || "/api") + "/template7/prepare", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            landing_id: cfg.landingId,
            landing_slug: cfg.slug,
            experiment_cohort: window.__T9_ENTRY_COHORT__,
            entry_funnel: window.__entryFunnel ? window.__entryFunnel.context() : undefined,
            name: name,
            phone: phone || undefined,
            atrio_client_id: atrioClientId,
            advisor_id: advisorId,
            advisor_slug: advisorSlug,
            promo_code: promoCode,
            attribution: {
              utm_source: params.get("utm_source") || "",
              utm_medium: params.get("utm_medium") || "",
              landing: cfg.slug,
              landing_resolution: landingResolution || "",
              facebook: params.get("facebook") || "",
              portofolio: params.get("portofolio") || "",
              cp: params.get("cp") || "",
              campana: params.get("campana") || "",
              conjunto: params.get("conjunto") || "",
              anuncio: params.get("anuncio") || "",
              utm_campaign: params.get("utm_campaign") || "",
              utm_content: params.get("utm_content") || "",
              utm_term: params.get("utm_term") || "",
              target_provider: cfg.targetProvider,
              skin_code: cfg.targetProvider === "multi_skin" ? cfg.skinCode : "",
              fbp: tracking.fbp || "",
              fbc: tracking.fbc || ""
            }
          })
        }).then(function (response) {
          try { if (window.__entryFunnel) window.__entryFunnel.timings(response.headers.get("server-timing")); } catch (_) {}
          if (!response.ok) throw new Error("gateway unavailable");
          return response.json();
        }).then(function (data) {
          if (!data || typeof data.handoff_url !== "string" || !data.handoff_url) throw new Error("handoff unavailable");
          return data.handoff_url;
        });
      }

      function generatePromoCode(tag) {
        return String(tag || "LP") + "-" + Math.random().toString(16).slice(2, 14);
      }

      function buildMessage(promoCode) {
        var baseMessage = ("Hola! quiero mas informacion por favor! " + promoCode + "\\nMi nombre es:").trim();
        var extraText = String(cfg.whatsappPrefillText || "").trim();
        return extraText ? baseMessage + "\\n\\n" + extraText : baseMessage;
      }

      function isAtrioDestination() {
        return cfg.template === 7;
      }

      function buildAtrioRedirectUrl(promoCode, atrioData) {
        try {
          var raw = firstNonEmpty([
            atrioData && atrioData.atrioRedirectUrl,
            atrioData && atrioData.atrio_redirect_url,
            cfg.atrioRedirectUrl
          ]);
          if (!raw) return "";
          var url = new URL(raw, window.location.href);
          if (url.protocol !== "http:" && url.protocol !== "https:") return "";
          url.searchParams.set("promo_code", promoCode);
          var atrioId = firstNonEmpty([
            atrioData && atrioData.atrioId,
            atrioData && atrioData.atrio_id,
            cfg.atrioId
          ]);
          if (atrioId) url.searchParams.set("atrio_id", atrioId);
          return url.toString();
        } catch (e) {
          return "";
        }
      }

      function safeUUID() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
          return window.crypto.randomUUID();
        }
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0;
          var v = c === "x" ? r : (r & 0x3 | 0x8);
          return v.toString(16);
        });
      }

      function storageKey(key) {
        return String(cfg.storageNamespace || ("landing-builder:no-pixel:" + cfg.slug)) + ":" + key;
      }

      function getLocalStorageValue(key) {
        try { return window.localStorage.getItem(storageKey(key)) || ""; }
        catch (e) { return ""; }
      }

      function setLocalStorageValue(key, value) {
        try { if (value) window.localStorage.setItem(storageKey(key), value); }
        catch (e) {}
      }

      function getOrCreateExternalId() {
        var existing = getLocalStorageValue("external_id");
        if (existing) return existing;
        var created = safeUUID();
        setLocalStorageValue("external_id", created);
        return created;
      }

      function firstNonEmpty(values) {
        for (var i = 0; i < values.length; i += 1) {
          var value = values[i];
          if (value == null) continue;
          var text = String(value).trim();
          if (text) return text;
        }
        return "";
      }

      function normalizeEmail(raw) {
        return String(raw || "").trim().toLowerCase();
      }

      function readMeta() {
        try { return window.__META || {}; }
        catch (e) { return {}; }
      }

      function resolveIdentity(params) {
        var meta = readMeta();
        function getParam(name) { return params.get(name) || ""; }

        var emailRaw = firstNonEmpty([
          getParam("email"),
          getParam("em"),
          getLocalStorageValue("em"),
          meta.userEmail || ""
        ]);
        var phoneRaw = firstNonEmpty([
          getParam("phone"),
          getParam("ph"),
          getLocalStorageValue("ph"),
          meta.userPhone || ""
        ]);
        var externalId = firstNonEmpty([
          meta.externalId || "",
          getLocalStorageValue("external_id"),
          cfg.engine === "classic" ? getParam("external_id") : "",
          cfg.engine === "classic" ? getParam("eid") : ""
        ]) || getOrCreateExternalId();
        var fn = firstNonEmpty([getParam("fn"), getLocalStorageValue("fn"), meta.userFn || ""]);
        var ln = firstNonEmpty([getParam("ln"), getLocalStorageValue("ln"), meta.userLn || ""]);
        var ct = firstNonEmpty([getParam("ct"), getLocalStorageValue("ct")]);
        var st = firstNonEmpty([getParam("st"), getLocalStorageValue("st")]);
        var zip = firstNonEmpty([getParam("zip"), getLocalStorageValue("zip")]);
        var country = firstNonEmpty([getParam("country"), getLocalStorageValue("country")]);

        setLocalStorageValue("external_id", externalId);
        if (emailRaw) setLocalStorageValue("em", normalizeEmail(emailRaw));
        if (phoneRaw) setLocalStorageValue("ph", normalizePhone(phoneRaw, cfg.phoneCountryCode));
        if (fn) setLocalStorageValue("fn", fn);
        if (ln) setLocalStorageValue("ln", ln);
        if (ct) setLocalStorageValue("ct", ct);
        if (st) setLocalStorageValue("st", st);
        if (zip) setLocalStorageValue("zip", zip);
        if (country) setLocalStorageValue("country", country);

        return {
          emailRaw: emailRaw,
          phoneRaw: phoneRaw,
          ct: ct,
          st: st,
          zip: zip,
          country: country,
          email: emailRaw ? normalizeEmail(emailRaw) : "",
          ph: phoneRaw ? normalizePhone(phoneRaw, cfg.phoneCountryCode) : "",
          fn: fn,
          ln: ln,
          externalId: externalId
        };
      }

      function applyLeadCaptureToIdentity(identity, capture) {
        if (!capture || typeof capture !== "object") return identity;
        var fields = (cfg.leadCapture && cfg.leadCapture.fields) || {};
        var firstName = (cfg.template === 7 || fields.firstName) ? String(capture.firstName || "").trim() : "";
        var lastName = fields.lastName ? String(capture.lastName || "").trim() : "";
        var emailRaw = fields.email ? String(capture.email || "").trim() : "";
        var phoneRaw = (fields.phone || (cfg.template === 7 && cfg.template7Whatsapp))
          ? String(capture.phone || "").trim()
          : "";
        var normalizedPhone = phoneRaw
          ? (cfg.template === 7 ? normalizeArgentinaWhatsapp(phoneRaw) : normalizePhone(phoneRaw, cfg.phoneCountryCode))
          : "";

        return {
          emailRaw: emailRaw || identity.emailRaw,
          phoneRaw: normalizedPhone ? phoneRaw : identity.phoneRaw,
          ct: identity.ct,
          st: identity.st,
          zip: identity.zip,
          country: identity.country,
          email: emailRaw ? normalizeEmail(emailRaw) : identity.email,
          ph: normalizedPhone || identity.ph,
          fn: firstName || identity.fn,
          ln: lastName || identity.ln,
          externalId: identity.externalId
        };
      }

      function readInlineEmail() {
        if (!cfg.emailCapture || cfg.emailCapture.enabled !== true) return "";
        var input = document.querySelector("[data-inline-email-input]");
        if (!input) return "";
        var value = String(input.value || "").trim();
        var valid = value.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(value);
        var error = document.querySelector("[data-inline-email-error]");
        if (error) error.textContent = value && !valid
          ? "Email inválido. Podés seguir a WhatsApp." : "";
        return valid ? value.toLowerCase() : "";
      }

      function initInlineEmail() {
        var input = document.querySelector("[data-inline-email-input]");
        if (!input) return;
        observePilotField(input, "email");
        input.addEventListener("input", function () {
          var error = document.querySelector("[data-inline-email-error]");
          if (error) error.textContent = "";
        });
        input.addEventListener("blur", readInlineEmail);
      }

      function cookieValue(name) {
        try {
          var parts = document.cookie ? document.cookie.split("; ") : [];
          for (var i = 0; i < parts.length; i += 1) {
            var part = parts[i];
            var eq = part.indexOf("=");
            var key = eq >= 0 ? part.slice(0, eq) : part;
            if (key === name) return decodeURIComponent(eq >= 0 ? part.slice(eq + 1) : "");
          }
        } catch (e) {}
        return "";
      }

      function collectMetaTrackingParams(params) {
        var fbp = cookieValue("_fbp");
        var attribution = scopedFbc.collect();
        metaTracking = {
          fbp: fbp || "",
          fbc: attribution.fbc,
          landing_attribution: attribution.landing_attribution,
          clientIpAddress: metaTracking.clientIpAddress || "",
          clientIpIssuedAt: metaTracking.clientIpIssuedAt || null,
          clientIpProof: metaTracking.clientIpProof || ""
        };
        return metaTracking;
      }

      function safeEventSourceUrl() {
        try {
          return window.location.origin + window.location.pathname;
        } catch (e) {
          return "";
        }
      }

      function sanitizeSensitiveQueryParams() {
        try {
          var url = new URL(window.location.href);
          var sensitiveKeys = ["email", "em", "phone", "ph", "fn", "ln", "external_id", "eid", "ct", "st", "zip", "country"];
          var changed = false;
          sensitiveKeys.forEach(function (key) {
            if (url.searchParams.has(key)) {
              url.searchParams.delete(key);
              changed = true;
            }
          });
          if (changed) {
            window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
          }
        } catch (e) {}
      }

      function mergeMetaTracking(base, incoming) {
        var next = incoming && typeof incoming === "object" ? incoming : {};
        var attribution = scopedFbc.collect();
        return {
          fbp: String(next.fbp || base.fbp || ""),
          fbc: attribution.fbc,
          landing_attribution: attribution.landing_attribution,
          clientIpAddress: String(next.clientIpAddress || base.clientIpAddress || ""),
          clientIpIssuedAt: Number(next.clientIpIssuedAt || base.clientIpIssuedAt) || null,
          clientIpProof: String(next.clientIpProof || base.clientIpProof || "")
        };
      }

      function getOfficialMetaParamBuilder() {
        try {
          var sdk = window.clientParamBuilder;
          if (
            sdk &&
            typeof sdk.processAndCollectAllParams === "function" &&
            typeof sdk.getFbc === "function" &&
            typeof sdk.getFbp === "function"
          ) {
            return sdk;
          }
        } catch (e) {}
        return null;
      }

      function loadOfficialMetaParamBuilder() {
        var available = getOfficialMetaParamBuilder();
        if (available) return Promise.resolve(available);
        if (metaParamBuilderPromise) return metaParamBuilderPromise;

        var source = String(cfg.metaParamBuilderSrc || "").trim();
        if (!source) return Promise.resolve(null);

        metaParamBuilderPromise = new Promise(function (resolve) {
          var existing = document.querySelector("script[data-meta-param-builder='official']");
          var script = existing || document.createElement("script");
          var settled = false;

          function finish(value) {
            if (settled) return;
            settled = true;
            resolve(value || null);
          }

          script.addEventListener("load", function () {
            finish(getOfficialMetaParamBuilder());
          }, { once: true });
          script.addEventListener("error", function () {
            finish(null);
          }, { once: true });

          if (!existing) {
            script.src = source;
            script.async = true;
            script.setAttribute("data-meta-param-builder", "official");
            document.head.appendChild(script);
          }
        }).finally(function () {
          metaParamBuilderPromise = null;
        });

        return metaParamBuilderPromise;
      }

      function readOfficialMetaParam(sdk, methodName) {
        try {
          var method = sdk && sdk[methodName];
          return typeof method === "function" ? String(method.call(sdk) || "") : "";
        } catch (e) {
          return "";
        }
      }

      function collectOfficialMetaTracking() {
        var sdk = getOfficialMetaParamBuilder();
        if (!sdk) return Promise.resolve(null);

        var trustedIp =
          metaTracking.clientIpAddress && metaTracking.clientIpProof
            ? metaTracking.clientIpAddress
            : "";
        var processResult;

        try {
          processResult = trustedIp
            ? sdk.processAndCollectAllParams(window.location.href, function () {
                return Promise.resolve(trustedIp);
              })
            : sdk.processAndCollectAllParams(window.location.href);
        } catch (e) {
          return Promise.resolve(null);
        }

        return Promise.resolve(processResult)
          .then(function () {
            officialMetaTracking = {
              fbp: readOfficialMetaParam(sdk, "getFbp"),
              fbc: scopedFbc.collect().fbc,
              clientIpAddress: trustedIp,
              clientIpIssuedAt: trustedIp ? metaTracking.clientIpIssuedAt : null,
              clientIpProof: trustedIp ? metaTracking.clientIpProof : ""
            };
            metaTracking = mergeMetaTracking(metaTracking, officialMetaTracking);
            return officialMetaTracking;
          })
          .catch(function () {
            return null;
          });
      }

      function collectMetaClientIpProof() {
        var collectorUrl = String(cfg.metaIpCollectorUrl || "").trim();
        if (!collectorUrl) return Promise.resolve(null);
        if (metaTracking.clientIpAddress && metaTracking.clientIpProof) {
          return Promise.resolve(metaTracking);
        }
        if (metaIpCollectorPromise) return metaIpCollectorPromise;

        metaIpCollectorPromise = new Promise(function (resolve) {
          var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
          var timeoutId = window.setTimeout(function () {
            if (controller) controller.abort();
            resolve(null);
          }, 800);

          fetch(collectorUrl, {
            method: "GET",
            mode: "cors",
            credentials: "omit",
            cache: "no-store",
            signal: controller ? controller.signal : undefined
          })
            .then(function (response) {
              if (!response.ok) return null;
              return response.json();
            })
            .then(function (value) {
              if (!value || typeof value !== "object") return null;
              var ip = String(value.ip || "").trim().toLowerCase();
              var issuedAt = Number(value.issued_at);
              var proof = String(value.proof || "").trim();
              var nowSeconds = Math.floor(Date.now() / 1000);
              if (
                !ip ||
                !proof ||
                !Number.isInteger(issuedAt) ||
                issuedAt > nowSeconds + 30 ||
                nowSeconds - issuedAt > 600
              ) {
                return null;
              }
              metaTracking = mergeMetaTracking(metaTracking, {
                clientIpAddress: ip,
                clientIpIssuedAt: issuedAt,
                clientIpProof: proof
              });
              return metaTracking;
            })
            .then(resolve)
            .catch(function () { resolve(null); })
            .finally(function () {
              window.clearTimeout(timeoutId);
              metaIpCollectorPromise = null;
            });
        });

        return metaIpCollectorPromise;
      }

      function scheduleMetaClientIpCollection() {
        var run = function () { void collectMetaClientIpProof(); };
        if (typeof window.requestIdleCallback === "function") {
          window.requestIdleCallback(run, { timeout: 800 });
        } else {
          window.setTimeout(run, 0);
        }
      }

      function scheduleOfficialMetaParamBuilder() {
        var run = function () {
          void scopedFbc.collectNative(String(cfg.metaEbpCollectorSrc || "")).then(submitAtrioMetaView);
          Promise.all([
            loadOfficialMetaParamBuilder(),
            collectMetaClientIpProof()
          ])
            .then(function (values) {
              if (!values[0]) return null;
              return collectOfficialMetaTracking();
            })
            .catch(function () {});
        };

        if (typeof window.requestIdleCallback === "function") {
          window.requestIdleCallback(run, { timeout: 1200 });
        } else {
          window.setTimeout(run, 0);
        }
      }

      window.__PUBLIC_META_COLLECT_PARAMS = function () {
        return officialMetaTracking;
      };

      function refreshMetaTracking(params, fallback) {
        var base = mergeMetaTracking(collectMetaTrackingParams(params), fallback || {});
        var collector = window.__PUBLIC_META_COLLECT_PARAMS;
        if (typeof collector !== "function") return Promise.resolve(base);
        return waitWithTimeout(Promise.resolve(collector()), 450)
          .then(function (value) {
            metaTracking = mergeMetaTracking(base, value || {});
            return metaTracking;
          })
          .catch(function () {
            metaTracking = base;
            return base;
          });
      }

      function waitWithTimeout(promise, timeoutMs) {
        var timeoutId;
        var timeout = new Promise(function (resolve) {
          timeoutId = window.setTimeout(function () { resolve(null); }, timeoutMs);
        });
        return Promise.race([promise, timeout]).then(function (value) {
          if (timeoutId) window.clearTimeout(timeoutId);
          return value;
        }, function () {
          if (timeoutId) window.clearTimeout(timeoutId);
          return null;
        });
      }

      function getPhoneRequests() {
        if (!phoneRequests) phoneRequests = (${buildLandingPhoneRequestFactoryScript()})();
        return phoneRequests;
      }

      function ensurePhoneRequest(retrySettledFailure) {
        var request = getPhoneRequests().request(cfg, retrySettledFailure === true);
        // Early prewarm can precede the telemetry bootstrap; bind it once to this navigation.
        if (!request.navigation_id && window.__ENTRY_FUNNEL_NAVIGATION__) request.navigation_id = window.__ENTRY_FUNNEL_NAVIGATION__.id;
        if (!request.reported && window.__entryFunnel) {
          request.reported = true;
          var sequence = ++phoneDiagnosticSequence;
          request.promise.then(function (result) {
            // The request may predate the click or finish after another attempt. Keep it flow scoped.
            try {
              var measured = { flow_scoped: true, resource_key: "phone-" + sequence, request_id: request.request_id,
                navigation_id: request.navigation_id, occurred_at_ms: result.completed_at };
              if (Number.isSafeInteger(result.duration_ms)) window.__entryFunnel?.emit("stage_timing", Object.assign({}, measured, {
                phase: "destination_request", duration_ms: result.duration_ms
              }));
              Object.keys(result.server_timings || {}).forEach(function (phase) {
                window.__entryFunnel?.emit("stage_timing", Object.assign({}, measured, { phase: phase, duration_ms: result.server_timings[phase] }));
              });
            } catch (e) {}
          });
        }
        return request;
      }

      function ensurePhonePromise() {
        if (isAtrioDestination()) return Promise.resolve(null);
        return ensurePhoneRequest(false).promise.then(function (result) { return result.outcome === "ready" ? result.data : null; });
      }

      function clearPrewarmedPhonePromise() {
        try { getPhoneRequests().reset(cfg.slug); } catch (e) {}
      }

      function ensureAtrioPromise() {
        if (!isAtrioDestination()) return Promise.resolve(null);
        window.__PUBLIC_LANDING_ATRIO_PROMISES = window.__PUBLIC_LANDING_ATRIO_PROMISES || {};
        var existing = window.__PUBLIC_LANDING_ATRIO_PROMISES[cfg.slug];
        if (existing) return existing;
        var baseUrl = cfg.supabaseUrl;
        var anonKey = cfg.supabaseAnonKey;
        if (!baseUrl || !anonKey) return Promise.resolve(null);
        var endpoint = baseUrl.replace(/\\/+$/, "") + "/functions/v1/landing-atrio?name=" + encodeURIComponent(cfg.slug);
        var promise = fetch(endpoint, {
          headers: { apikey: anonKey, Authorization: "Bearer " + anonKey },
          cache: "no-store",
          keepalive: true
        }).then(function (response) {
          if (!response.ok) return null;
          return response.json();
        }).catch(function () {
          return null;
        });
        window.__PUBLIC_LANDING_ATRIO_PROMISES[cfg.slug] = promise;
        return promise;
      }

      function clearPrewarmedAtrioPromise() {
        try {
          if (window.__PUBLIC_LANDING_ATRIO_PROMISES) {
            delete window.__PUBLIC_LANDING_ATRIO_PROMISES[cfg.slug];
          }
        } catch (e) {}
      }

      function sendTrackBestEffort(body) {
        if (navigator && "sendBeacon" in navigator) {
          try {
            var blob = new Blob([body], { type: "application/json" });
            if (navigator.sendBeacon((cfg.apiBase || "/api") + "/track", blob)) return Promise.resolve();
          } catch (e) {}
        }
        return fetch((cfg.apiBase || "/api") + "/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          keepalive: true
        }).catch(function () {});
      }

      function sendJourneyStartBestEffort(body) {
        if (navigator && "sendBeacon" in navigator) {
          try {
            var blob = new Blob([body], { type: "application/json" });
            if (navigator.sendBeacon((cfg.apiBase || "/api") + "/journey-start", blob)) return Promise.resolve(true);
          } catch (e) {}
        }
        return fetch((cfg.apiBase || "/api") + "/journey-start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body,
          keepalive: true
        }).then(function (response) {
          return !!(response && response.ok);
        }).catch(function () {
          return false;
        });
      }

      function contactDedupKey(slug, externalId) {
        return (cfg.engine === "classic" ? cfg.storageNamespace + ":" : "") + "contact_sent:" + slug + ":" + externalId;
      }

      function wasContactRecentlySent(slug, externalId) {
        if (!slug || !externalId) return false;
        try {
          var key = contactDedupKey(slug, externalId);
          var raw = window.localStorage.getItem(key);
          if (!raw) return false;
          var sentAt = Number(raw);
          if (!isFinite(sentAt)) {
            window.localStorage.removeItem(key);
            return false;
          }
          var isFresh = Date.now() - sentAt < CONTACT_DEDUP_TTL_MS;
          if (!isFresh) window.localStorage.removeItem(key);
          return isFresh;
        } catch (e) {
          return false;
        }
      }

      function markContactSent(slug, externalId) {
        if (!slug || !externalId) return;
        try {
          window.localStorage.setItem(contactDedupKey(slug, externalId), String(Date.now()));
        } catch (e) {}
      }

      function journeyStartDedupKey(slug, externalId) {
        return (cfg.engine === "classic" ? cfg.storageNamespace + ":" : "") + "journey_start_sent:" + slug + ":" + externalId;
      }

      function wasJourneyStartSent(slug, externalId) {
        if (!slug || !externalId) return false;
        try {
          var key = journeyStartDedupKey(slug, externalId);
          var raw = window.localStorage.getItem(key);
          if (!raw) return false;
          var sentAt = Number(raw);
          if (!isFinite(sentAt)) {
            window.localStorage.removeItem(key);
            return false;
          }
          var isFresh = Date.now() - sentAt < JOURNEY_START_DEDUP_TTL_MS;
          if (!isFresh) window.localStorage.removeItem(key);
          return isFresh;
        } catch (e) {
          return false;
        }
      }

      function markJourneyStartSent(slug, externalId) {
        if (!slug || !externalId) return;
        try {
          window.localStorage.setItem(journeyStartDedupKey(slug, externalId), String(Date.now()));
        } catch (e) {}
      }

      function extractPhoneId(phoneData) {
        if (!phoneData || typeof phoneData !== "object") return null;
        var direct = phoneData.phoneId != null ? phoneData.phoneId : phoneData.phone_id;
        if (direct != null && direct !== "") {
          var asNumber = Number(direct);
          return isFinite(asNumber) ? asNumber : direct;
        }
        return null;
      }

      function extractAssignedGerenciaSnapshot(phoneData) {
        if (!phoneData || typeof phoneData !== "object") return {};
        var gerencia = phoneData.gerencia && typeof phoneData.gerencia === "object"
          ? phoneData.gerencia
          : {};
        var internalId = gerencia.id != null ? Number(gerencia.id) : null;
        var externalId = firstNonEmpty([
          gerencia.externalId,
          gerencia.external_id,
          gerencia.gerencia_id,
          internalId
        ]);
        var name = firstNonEmpty([gerencia.name, gerencia.nombre]);
        var label = name && externalId ? name + " (ID " + externalId + ")" : (name || (externalId ? "Gerencia " + externalId : ""));
        return {
          assigned_gerencia_id: isFinite(internalId) && internalId > 0 ? internalId : undefined,
          assigned_gerencia_external_id: externalId || undefined,
          assigned_gerencia_name: name || undefined,
          assigned_gerencia_label: label || undefined
        };
      }

      function buildLandingJourneyStartPayload(params, identity, tracking, targetData) {
        var atrioMode = isAtrioDestination();
        var phoneData = atrioMode ? null : targetData;
        var assignedPhone = atrioMode ? "" : normalizePhone(
          (phoneData && phoneData.phone) || "",
          cfg.phoneCountryCode
        );
        var assignedGerenciaSnapshot = atrioMode ? {} : extractAssignedGerenciaSnapshot(phoneData);
        return {
          event_name: "LandingPageView",
          slug: cfg.slug,
          landing_id: cfg.landingId,
          landing_name: cfg.landingName,
          target_provider: cfg.template === 7 ? cfg.targetProvider : undefined,
          skin_code: cfg.template === 7 && cfg.targetProvider === "multi_skin" ? cfg.skinCode : undefined,
          workspace_currency: cfg.workspaceCurrency || undefined,
          external_id: identity.externalId,
          event_source_url: safeEventSourceUrl(),
          landing: cfg.slug,
              landing_resolution: landingResolution || "",
          facebook: params.get("facebook") || "",
          portofolio: params.get("portofolio") || "",
          cp: params.get("cp") || "",
          campana: params.get("campana") || "",
          conjunto: params.get("conjunto") || "",
          anuncio: params.get("anuncio") || "",
          utm_campaign: params.get("utm_campaign") || "",
          fbp: tracking.fbp,
          fbc: tracking.fbc,
          landing_attribution: tracking.landing_attribution,
          from_meta_ads: !!tracking.fbc,
          meta_pixel_id: String(cfg.pixelId || "").trim() || undefined,
          telefono_asignado: assignedPhone || undefined,
          assigned_gerencia_id: assignedGerenciaSnapshot.assigned_gerencia_id,
          assigned_gerencia_external_id: assignedGerenciaSnapshot.assigned_gerencia_external_id,
          assigned_gerencia_name: assignedGerenciaSnapshot.assigned_gerencia_name,
          assigned_gerencia_label: assignedGerenciaSnapshot.assigned_gerencia_label,
          device_type: deviceType(),
          client_ip_address: tracking.clientIpAddress || undefined,
          client_user_agent: navigator.userAgent || undefined
        };
      }

      // Each landing view belongs to at most the first Contact in the same tab.
      // The click can precede the Meta receipt. It carries only the visit nonce.
      function viewSessionForContact(eventId, tracking) {
        if (!tracking.fbc) return;
        var key = "atrio-meta-view-session:" + cfg.landingId;
        try {
          var session = sessionStorage.getItem(key);
          if (!session || sessionStorage.getItem(key + ":source") !== tracking.fbc) return;
          var first = sessionStorage.getItem(key + ":contact");
          if (first && first !== eventId) return;
          if (!first) sessionStorage.setItem(key + ":contact", eventId);
          return session;
        } catch (_) {}
      }

      function submitAtrioMetaView() {
        if (!cfg.pixelId || !cfg.landingId || !window.crypto || !crypto.randomUUID) return;
        var identityKey = "atrio-meta-view-session:" + cfg.landingId;
        try {
          var session = sessionStorage.getItem(identityKey);
          if (!session) { session = crypto.randomUUID(); sessionStorage.setItem(identityKey, session); }
          var sentKey = identityKey + ":pixel";
          if (sessionStorage.getItem(sentKey)) return;
          var tracking = collectMetaTrackingParams(queryParams());
          var scope = tracking.landing_attribution;
          if (!tracking.fbc || !scope || !["url", "referrer", "sdk_fresh"].includes(scope.fbc_source)) return;
          // Keep the original click when another campaign is opened in the same tab.
          try {
            if (!sessionStorage.getItem(identityKey + ":source")) sessionStorage.setItem(identityKey + ":source", tracking.fbc);
          } catch (_) {}
          fetch((cfg.apiBase || "/api") + "/journey-start", { method: "POST", keepalive: true,
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({
              event_name: "AtrioMetaView", landing_id: cfg.landingId, slug: cfg.slug, sessionId: session, fbc: tracking.fbc, fbp: tracking.fbp, provenance: scope
            })
          }).then(function (response) { return response.ok ? response.json() : null; }).then(function (event) {
            if (!event || !event.eventId || event.pixel !== cfg.pixelId ||
              typeof window.fbq !== "function" || sessionStorage.getItem(sentKey)) return;
            var name = event.eventName || "ViewContent";
            var expected = cfg.metaMatrix && cfg.metaMatrix.landing_view;
            if (name !== (expected ? expected.event : "ViewContent")) return;
            window.fbq("trackSingle", event.pixel, name, metaBrowserData(name), { eventID: event.eventId });
            sessionStorage.setItem(sentKey, event.eventId);
          }).catch(function () {});
        } catch (_) {}
      }

      function recordLandingJourneyStart() {
        submitAtrioMetaView();
        if (journeyStartInFlight || !cfg.landingId) return;
        var params = queryParams();
        var identity = resolveIdentity(params);
        if (wasJourneyStartSent(cfg.slug, identity.externalId)) return;
        journeyStartInFlight = true;
        var tracking = collectMetaTrackingParams(params);
        var immediateBody = JSON.stringify(
          buildLandingJourneyStartPayload(params, identity, tracking, null)
        );
        sendJourneyStartBestEffort(immediateBody).then(function (sent) {
          if (sent) markJourneyStartSent(cfg.slug, identity.externalId);
          if (isAtrioDestination() || cfg.template === 11) return sent;
          return ensurePhonePromise().then(function (phoneData) {
            if (!phoneData || !phoneData.phone) return sent;
            return sendJourneyStartBestEffort(JSON.stringify(
              buildLandingJourneyStartPayload(params, identity, tracking, phoneData)
            )).then(function (enrichedSent) {
              if (enrichedSent) markJourneyStartSent(cfg.slug, identity.externalId);
              return sent || enrichedSent;
            });
          });
        }).catch(function () {}).then(function () {
          journeyStartInFlight = false;
        });
      }

      function setButtonText(button, text) {
        var label = button.querySelector("[data-public-landing-cta-label]");
        if (label) label.textContent = text;
      }

      function getButtonLabel(button, attrName, fallback) {
        return button.getAttribute(attrName) || fallback;
      }

      function getRestButtonText(button) {
        return getButtonLabel(button, "data-public-landing-rest-label", cfg.ctaText);
      }

      function getLoadingButtonText(button) {
        return getButtonLabel(button, "data-public-landing-loading-label", "Abriendo...");
      }

      function getDisabledButtonText(button) {
        return getButtonLabel(button, "data-public-landing-disabled-label", "Sin numero disponible");
      }

      function setNoPhoneState(button) {
        try { window.__entryFunnel?.emit("entry_error", { error_stage: "destination", error_code: "destination_unavailable" }); } catch (e) {}
        button.disabled = true;
        setButtonText(button, getDisabledButtonText(button));
        if (noPhoneTimer) window.clearTimeout(noPhoneTimer);
        noPhoneTimer = window.setTimeout(function () {
          button.disabled = false;
          setButtonText(button, getRestButtonText(button));
          clickLocked = false;
          noPhoneTimer = null;
        }, 2000);
      }

      function showPhoneNotice(button, message) {
        var notice = button.__publicPhoneNotice;
        if (!notice && message) {
          notice = document.createElement("p");
          notice.id = "public-phone-notice-" + (++phoneDiagnosticSequence);
          notice.className = "public-phone-notice";
          notice.setAttribute("role", "status");
          notice.style.cssText = "margin:.5rem 0;font-size:.875rem;line-height:1.4;text-align:center;overflow-wrap:anywhere;max-width:100%";
          button.insertAdjacentElement("afterend", notice);
          button.setAttribute("aria-describedby", ((button.getAttribute("aria-describedby") || "") + " " + notice.id).trim());
          button.__publicPhoneNotice = notice;
        }
        if (notice) { notice.textContent = message || ""; notice.hidden = !message; }
      }

      function renderPhoneFailure(button, outcome) {
        setButtonText(button, outcome === "timeout" ? "Continuar" : "Reintentar");
        showPhoneNotice(button, outcome === "timeout"
          ? "La conexión está tardando. Tocá Continuar para seguir."
          : outcome === "empty" ? "No hay un número disponible en este momento. Podés volver a intentar."
          : "No pudimos completar la conexión. Tocá Reintentar.");
      }

      function failPhoneRequest(button, result, request, visualAttempt, tapStartedAt) {
        if (visualAttempt !== phoneVisualAttempt) return;
        var code = result.outcome === "timeout" ? "request_timeout"
          : result.outcome === "network_error" ? "network_error"
          : result.outcome === "legacy_unknown" ? "unknown"
          : result.outcome === "invalid_response" || result.outcome === "unconfigured" ? "invalid_entry"
          : result.status === 429 ? "rate_limited" : "destination_unavailable";
        var details = { error_stage: "destination", error_code: code, duration_ms: Math.max(0, Date.now() - tapStartedAt) };
        if (Number.isInteger(result.status)) details.status = result.status;
        try { window.__entryFunnel?.emit("entry_error", details); } catch (e) {}
        button.disabled = false;
        clickLocked = false;
        renderPhoneFailure(button, result.outcome);
        if (result.outcome === "timeout") request.promise.then(function (late) {
          // A late response can restore this idle CTA, never navigate or disturb a newer click.
          if (visualAttempt !== phoneVisualAttempt || clickLocked) return;
          if (late.outcome === "ready") { setButtonText(button, getRestButtonText(button)); showPhoneNotice(button, ""); }
          else renderPhoneFailure(button, late.outcome);
        });
      }

      function notifyPhoneClick(phoneData, phone) {
        try {
          var baseUrl = cfg.supabaseUrl;
          var anonKey = cfg.supabaseAnonKey;
          var effectivePhoneMode = phoneData && (phoneData.phoneMode || (phoneData.phoneSelection && phoneData.phoneSelection.mode) || "");
          var phoneId = extractPhoneId(phoneData);
          if ((effectivePhoneMode === "fair" || effectivePhoneMode === "random") && baseUrl && anonKey && phoneId != null) {
            var notifyUrl = baseUrl.replace(/\\/+$/, "") + "/functions/v1/phone-click";
            fetch(notifyUrl, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                apikey: anonKey,
                Authorization: "Bearer " + anonKey
              },
              body: JSON.stringify({
                landingName: (phoneData && phoneData.landingName) || cfg.landingName,
                phoneId: phoneId,
                phone: phone,
                reservationId: (phoneData && phoneData.assignmentReservationId) || undefined
              }),
              keepalive: true
            }).catch(function () {});
          }
        } catch (e) {}
      }

      function notifyTemplate6CardClick(button) {
        try {
          if (cfg.template !== 6 || !cfg.landingId || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return;
          var cardIndex = Number(button.getAttribute("data-template6-card-index"));
          if (!Number.isInteger(cardIndex) || cardIndex < 1 || cardIndex > 6) return;
          fetch(cfg.supabaseUrl.replace(/\\/+$/, "") + "/functions/v1/landing-card-click", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: cfg.supabaseAnonKey,
              Authorization: "Bearer " + cfg.supabaseAnonKey
            },
            body: JSON.stringify({ landingId: cfg.landingId, cardIndex: cardIndex, eventId: safeUUID() }),
            keepalive: true
          }).catch(function () {});
        } catch (e) {}
      }

      function notifyAtrioClick(atrioData) {
        try {
          var baseUrl = cfg.supabaseUrl;
          var anonKey = cfg.supabaseAnonKey;
          var atrioClientId = firstNonEmpty([
            atrioData && atrioData.atrioClientId,
            atrioData && atrioData.atrio_client_id,
            cfg.atrioClientId
          ]);
          if (!baseUrl || !anonKey || !atrioClientId) return;
          var notifyUrl = baseUrl.replace(/\\/+$/, "") + "/functions/v1/atrio-click";
          fetch(notifyUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: anonKey,
              Authorization: "Bearer " + anonKey
            },
            body: JSON.stringify({
              landingName: cfg.landingName || cfg.slug,
              atrioClientId: atrioClientId
            }),
            keepalive: true
          }).catch(function () {});
        } catch (e) {}
      }

      function metaBrowserData(eventName) {
        if (eventName === "Purchase") return { value: 0, currency: cfg.workspaceCurrency || "ARS" };
        if (eventName === "CompleteRegistration") return { status: "registered" };
        return {};
      }

      function firePixelContact(eventId) {
        try {
          var rule = cfg.metaMatrix && cfg.metaMatrix.landing_cta;
          if (!(rule ? rule.pixel : cfg.sendContactPixel) || !window.fbq) return;
          var pixelId = String(cfg.pixelId || "").replace(/\\D+/g, "");
          if (!pixelId) return;
          var eventName = rule ? rule.event : cfg.ctaMetaEvent || "Contact";
          var data = Object.assign({ source: "main_button" }, metaBrowserData(eventName));
          window.fbq("trackSingle", pixelId, eventName, data, { eventID: eventId });
        } catch (e) {}
      }

      function createContactPrearm() {
        var params = queryParams();
        var promoCode = generatePromoCode(cfg.landingTag || "LP");
        var identity = resolveIdentity(params);
        var tracking = collectMetaTrackingParams(params);
        var testEventCode = params.get("test_event_code") || "";
        sanitizeSensitiveQueryParams();

        return {
          params: params,
          promoCode: promoCode,
          message: buildMessage(promoCode),
          eventId: safeUUID(),
          identity: identity,
          tracking: tracking,
          testEventCode: testEventCode,
          shouldSkipContact: testEventCode ? false : wasContactRecentlySent(cfg.slug, identity.externalId),
          createdAt: Date.now()
        };
      }

      function requestTemplate11(payload) {
        var url = cfg.engine === "classic" ? "https://mkt.panelbotadmin.com/api/mkt-landing-account" : "/api/mkt-landing-account";
        return fetch(url, { method: "POST", cache: "no-store", redirect: "error",
          keepalive: payload.action === "milestone",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({slug: cfg.slug}, payload))
        }).then(async function(response) {
          if (!response.ok) {
            var error = await response.json().catch(function () { return null; });
            throw new Error(error && error.error || "template11_unavailable");
          }
          return response.json();
        });
      }

      function previouslyRequestedTemplate11(destination) {
        if (template11ContactEventId === destination.eventId) return true;
        try { return sessionStorage.getItem("t11:contact:" + cfg.landingId) === destination.eventId; }
        catch (_) { return true; }
      }

      function warmTemplate11() {
        if (template11Warmup) return template11Warmup;
        var key = "t11:assignment:" + cfg.landingId;
        var refresh = template11Refresh;
        if (!refresh) {
          try {
            var saved = JSON.parse(sessionStorage.getItem(key) || "null");
            if (saved && saved.assignment && saved.phone && saved.promoCode && saved.eventId)
              refresh = { destination: saved, reason: "restore", requested: previouslyRequestedTemplate11(saved) };
          } catch (_) {}
        }
        var payload = refresh ? { action: "prewarm", assignment: refresh.destination.assignment, refresh: refresh.reason } : { action: "prewarm" };
        template11Warmup = requestTemplate11(payload).catch(function (error) {
          if (!refresh || error.message !== "assignment_invalid") throw error;
          if (refresh.requested) {
            // An unrenewable proof is not evidence that API2 never created the account.
            template11SupportPhone = refresh.destination.phone;
            throw new Error("template11_recovery_needs_help");
          }
          template11Refresh = null;
          template11ContactEventId = "";
          try {
            sessionStorage.removeItem(key);
            sessionStorage.removeItem("t11:contact:" + cfg.landingId);
          } catch (_) {}
          return requestTemplate11({ action: "prewarm" });
        }).then(function (data) {
          if (!data.assignment || !data.phone || !data.promoCode || !data.eventId) throw new Error("template11_destination_missing");
          template11Refresh = null;
          template11SupportPhone = "";
          try { sessionStorage.setItem(key, JSON.stringify(data)); } catch (_) {}
          return data;
        }).catch(function (error) {
          if (error.message !== "template11_recovery_needs_help") template11Warmup = null;
          throw error;
        });
        return template11Warmup;
      }

      function sendTemplate11Milestone(accountTracking, milestone, attribution) {
        if (!accountTracking || accountTracking.pixel !== cfg.pixelId) return;
        var rule = accountTracking.events && accountTracking.events[milestone];
        if (!rule || !rule.eventId) return;
        var eventTime = Math.floor(Date.now() / 1000);
        try {
          if (rule.pixel && typeof window.fbq === "function")
            window.fbq("trackSingle", accountTracking.pixel, rule.event, metaBrowserData(rule.event), { eventID: rule.eventId });
        } catch (_) {}
        if (rule.capi) requestTemplate11({ action: "milestone", milestone: milestone,
          assignment: accountTracking.assignment, eventTime: eventTime, fbc: attribution.fbc, fbp: attribution.fbp,
          provenance: attribution.landing_attribution
        }).catch(function () {});
      }

      function showTemplate11Account(button, result, destination, attribution) {
        var url = new URL(result.url);
        if (url.protocol !== "https:" || url.username || url.password || !result.username || !result.password)
          throw new Error("template11_invalid_account");
        var form = button.closest("form");
        var card = form.closest(".template9__card");
        var credentials = card.querySelector("[data-template11-credentials]");
        var link = credentials.querySelector("[data-template11-whatsapp]");
        credentials.querySelector("#template11-user").value = result.username;
        credentials.querySelector("#template11-password").value = result.password;
        var message = ["Hola, ya creé mi cuenta.", "Usuario: " + result.username,
          "Clave: " + result.password, "Link: " + url.href, "Código: " + destination.promoCode].join("\\n");
        link.href = "https://wa.me/" + destination.phone + "?text=" + encodeURIComponent(message);
        link.addEventListener("click", function () {
          notifyPhoneClick(destination, destination.phone);
          sendTemplate11Milestone(result.tracking, "whatsapp_click", attribution);
          window.__entryFunnel?.emit("continue_clicked");
          window.__entryFunnel?.emit("outbound_requested");
          window.__entryFunnel?.flush(true);
        }, { once: true });
        Array.prototype.forEach.call(credentials.querySelectorAll("[data-template11-copy]"), function (copy) {
          copy.addEventListener("click", function () {
            var field = document.getElementById(copy.getAttribute("data-template11-copy"));
            if (!field) return;
            field.select();
            if (navigator.clipboard) navigator.clipboard.writeText(field.value).then(function () {
              copy.textContent = "Copiado";
              setTimeout(function () { copy.textContent = "Copiar"; }, 1400);
            }).catch(function () {});
          });
        });
        form.hidden = true;
        card.querySelector("h1").hidden = true;
        card.querySelector(".template9__subtitle").hidden = true;
        credentials.hidden = false;
        credentials.querySelector("h2").focus({ preventScroll: true });
        window.__entryFunnel?.emit("casino_account_ready");
        window.__entryFunnel?.emit("credentials_visible");
        sendTemplate11Milestone(result.tracking, "account_created", attribution);
      }

      function failTemplate11(button) {
        var error = button.closest("form").querySelector("[data-template7-error]");
        error.hidden = false;
        error.textContent = "No pudimos completar el alta. Volvé a intentarlo.";
        var canAskForHelp = /^\\d{7,15}$/.test(template11SupportPhone);
        if (canAskForHelp) {
          error.textContent = "Podés pedir ayuda con tu cuenta. ";
          var link = document.createElement("a");
          link.href = "https://wa.me/" + template11SupportPhone;
          link.target = "_blank";
          link.rel = "noreferrer noopener";
          link.textContent = "Hablar por WhatsApp";
          error.appendChild(link);
        }
        setButtonText(button, getRestButtonText(button));
        clickLocked = false;
        button.disabled = false;
        window.__entryFunnel?.emit("entry_error", { error_stage: "account", error_code: "account_unavailable" });
      }

      function prearmContactContext() {
        try {
          prearmedContact = createContactPrearm();
        } catch (e) {
          prearmedContact = null;
        }
      }

      function consumeContactContext() {
        if (cfg.template === 7 && template7AttemptContext) return template7AttemptContext;
        var context = prearmedContact || createContactPrearm();
        prearmedContact = null;
        window.setTimeout(prearmContactContext, 0);
        if (cfg.template === 7) template7AttemptContext = context;
        return context;
      }

      function hasLeadCaptureFields() {
        var leadCapture = cfg.leadCapture || {};
        var fields = leadCapture.fields || {};
        return leadCapture.enabled === true &&
          (fields.firstName === true || fields.lastName === true || fields.phone === true || fields.email === true);
      }

      function shouldShowLeadCapture(button) {
        if (cfg.template === 7) return false;
        if (!hasLeadCaptureFields()) return false;
        return button.getAttribute("data-public-landing-auto-start") !== "true";
      }

      function closeLeadCaptureModal() {
        if (!leadCaptureModal) return;
        leadCaptureModal.hidden = true;
        document.body.classList.remove("public-lead-capture-open");
        pendingLeadCaptureButton = null;
      }

      function pilotStage(name) {
        if (cfg.whatsappPilotDiagnostics === true && !isAtrioDestination()) {
          window.__entryFunnel?.emit(name, { flow_scoped: true });
        }
      }

      function validPilotField(kind, value) {
        if (kind === "email") return value.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(value);
        if (kind === "phone") return Boolean(normalizePhone(value, cfg.phoneCountryCode));
        return Boolean(value);
      }

      function observePilotField(input, kind) {
        if (cfg.whatsappPilotDiagnostics !== true) return;
        input.addEventListener("focus", function () { pilotStage("wa_" + kind + "_focus"); }, { once: true });
        function recordValid() {
          if (!validPilotField(kind, input.value.trim())) return;
          pilotStage("wa_" + kind + "_valid");
          input.removeEventListener("input", recordValid);
          input.removeEventListener("blur", recordValid);
        }
        input.addEventListener("input", recordValid);
        input.addEventListener("blur", recordValid);
      }

      function continueAfterLeadCapture(capture) {
        var button = pendingLeadCaptureButton;
        closeLeadCaptureModal();
        if (!button) return;
        pilotStage(capture ? "wa_form_submitted" : "wa_form_skipped");
        if (capture && cfg.whatsappPilotDiagnostics === true &&
            ["phone", "email"].some(function (kind) { return capture[kind] && !validPilotField(kind, capture[kind]); })) {
          pilotStage("wa_form_invalid");
        }
        processCtaClick(button, capture || null);
      }

      function createLeadCaptureInput(name, label, type, autocomplete) {
        var wrapper = document.createElement("label");
        wrapper.className = "public-lead-capture__field";
        var input = document.createElement("input");
        input.type = type;
        input.name = name;
        input.autocomplete = autocomplete;
        input.setAttribute("aria-label", label);
        input.placeholder = label;
        input.className = "public-lead-capture__input";
        observePilotField(input, name === "firstName" || name === "lastName" ? "name" : name);
        wrapper.appendChild(input);
        return wrapper;
      }

      function initLeadCaptureModal() {
        if (!hasLeadCaptureFields() || leadCaptureModal) return;
        var leadCapture = cfg.leadCapture || {};
        var fields = leadCapture.fields || {};
        var overlay = document.createElement("div");
        overlay.className = "public-lead-capture";
        overlay.hidden = true;
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-labelledby", "public-lead-capture-title");

        var card = document.createElement("form");
        card.className = "public-lead-capture__card";
        card.noValidate = true;

        var close = document.createElement("button");
        close.type = "button";
        close.className = "public-lead-capture__close";
        close.setAttribute("aria-label", "Omitir formulario e ir a WhatsApp");
        close.textContent = "×";

        var title = document.createElement("h2");
        title.id = "public-lead-capture-title";
        title.textContent = String(leadCapture.title || "Desbloqueá atención personalizada");

        var description = document.createElement("p");
        description.className = "public-lead-capture__description";
        description.textContent = String(leadCapture.description || "");

        var grid = document.createElement("div");
        grid.className = "public-lead-capture__grid";
        if (fields.firstName === true) grid.appendChild(createLeadCaptureInput("firstName", "Nombre", "text", "given-name"));
        if (fields.lastName === true) grid.appendChild(createLeadCaptureInput("lastName", "Apellido", "text", "family-name"));
        if (fields.phone === true) grid.appendChild(createLeadCaptureInput("phone", "Teléfono", "tel", "tel"));
        if (fields.email === true) grid.appendChild(createLeadCaptureInput("email", "Email", "email", "email"));

        var actions = document.createElement("div");
        actions.className = "public-lead-capture__actions";
        var skip = document.createElement("button");
        skip.type = "button";
        skip.className = "public-lead-capture__skip";
        skip.textContent = "OMITIR E IR A WHATSAPP";
        var submit = document.createElement("button");
        submit.type = "submit";
        submit.className = "public-lead-capture__submit";
        submit.textContent = "CONTINUAR A WHATSAPP →";
        actions.appendChild(skip);
        actions.appendChild(submit);

        card.appendChild(close);
        card.appendChild(title);
        if (description.textContent) card.appendChild(description);
        card.appendChild(grid);
        card.appendChild(actions);
        overlay.appendChild(card);
        document.body.appendChild(overlay);
        leadCaptureModal = overlay;

        function readCaptureValues() {
          var data = {};
          Array.prototype.slice.call(card.querySelectorAll("input[name]")).forEach(function (input) {
            data[input.name] = String(input.value || "").trim();
          });
          return data;
        }

        card.addEventListener("submit", function (event) {
          event.preventDefault();
          continueAfterLeadCapture(readCaptureValues());
        });
        skip.addEventListener("click", function () { continueAfterLeadCapture(null); });
        close.addEventListener("click", function () { continueAfterLeadCapture(null); });
        overlay.addEventListener("click", function (event) {
          if (event.target === overlay) continueAfterLeadCapture(null);
        });
        document.addEventListener("keydown", function (event) {
          if (!leadCaptureModal || leadCaptureModal.hidden) return;
          if (event.key === "Escape") continueAfterLeadCapture(null);
        });
      }

      function openLeadCaptureModal(button) {
        initLeadCaptureModal();
        if (!leadCaptureModal) {
          processCtaClick(button, null);
          return;
        }
        pendingLeadCaptureButton = button;
        var inlineEmail = readInlineEmail();
        var modalEmail = leadCaptureModal.querySelector('input[name="email"]');
        if (modalEmail && cfg.emailCapture && cfg.emailCapture.enabled === true) modalEmail.value = inlineEmail;
        leadCaptureModal.hidden = false;
        pilotStage("wa_form_opened");
        document.body.classList.add("public-lead-capture-open");
        window.setTimeout(function () {
          var first = leadCaptureModal.querySelector("input, button");
          if (first && typeof first.focus === "function") first.focus();
        }, 0);
      }

      function handleCtaClick(button) {
        if (clickLocked || button.disabled) return;
        pilotStage("wa_cta_tapped");
        if (cfg.template === 7 || cfg.template === 11) {
          var nameInput = document.querySelector("[data-template7-name]");
          var whatsappInput = document.querySelector("[data-template7-whatsapp]");
          var whatsappWarning = document.querySelector("[data-template7-phone-warning]");
          var firstName = nameInput ? String(nameInput.value || "").trim() : "";
          if (!firstName) {
            if (nameInput) nameInput.focus();
            button.disabled = button.type !== "submit";
            return;
          }
          var rawWhatsapp = whatsappInput ? String(whatsappInput.value || "").trim() : "";
          var normalizedWhatsapp = rawWhatsapp ? normalizeArgentinaWhatsapp(rawWhatsapp) : "";
          if (whatsappWarning) {
            whatsappWarning.textContent = rawWhatsapp && !normalizedWhatsapp
              ? "No parece un WhatsApp argentino válido. Continuaremos sin guardarlo."
              : "";
            whatsappWarning.hidden = !whatsappWarning.textContent;
          }
          processCtaClick(button, { firstName: firstName, phone: normalizedWhatsapp });
          return;
        }
        if (shouldShowLeadCapture(button)) {
          openLeadCaptureModal(button);
          return;
        }
        processCtaClick(button, null);
      }

      function processCtaClick(button, leadCaptureValues) {
        if (clickLocked || button.disabled) return;
        if ((cfg.template === 7 || cfg.template === 11) && !String(leadCaptureValues && leadCaptureValues.firstName || "").trim()) return;
        if (cfg.template === 7 && window.__entryFunnel) {
          if (!window.__T7_EARLY_CTA_RECORDED__) window.__entryFunnel.emit("cta_clicked");
          window.__T7_EARLY_CTA_RECORDED__ = false;
        }
        if (cfg.template === 7) setTemplate7Error("");
        if (cfg.template === 11) {
          var template11Error = button.closest("form").querySelector("[data-template7-error]");
          if (template11Error) template11Error.hidden = true;
        }
        clickLocked = true;
        button.disabled = true;
        var phoneAttempt = ++phoneVisualAttempt;
        if (!isAtrioDestination()) showPhoneNotice(button, "");
        setButtonText(button, getLoadingButtonText(button));
        notifyTemplate6CardClick(button);
        var tapStartedAt = Date.now();
        var phoneRequest = null;
        var phoneReadiness = "unknown";
        var phoneNavigationId = window.__ENTRY_FUNNEL_NAVIGATION__ && window.__ENTRY_FUNNEL_NAVIGATION__.id;
        if (!isAtrioDestination() && cfg.template !== 11) {
          var atClick = ensurePhoneRequest(false);
          phoneReadiness = atClick.settled ? (atClick.result.outcome === "ready" ? "ready" : "failed") : atClick.legacy ? "unknown" : "pending";
          phoneRequest = ensurePhoneRequest(true);
          window.__entryFunnel?.emit("phone_at_click", { phone_readiness: phoneReadiness, request_id: phoneRequest.request_id,
            navigation_id: phoneNavigationId, occurred_at_ms: tapStartedAt });
        }

        window.requestAnimationFrame(function () {
          var context = consumeContactContext();
          var params = context.params;
          var promoCode = context.promoCode;
          var message = context.message;
          var eventId = context.eventId;
          var inlineEmail = readInlineEmail();
          var safeCapture = leadCaptureValues;
          if (safeCapture && cfg.emailCapture && cfg.emailCapture.enabled === true) {
            var typedEmail = String(safeCapture.email || "").trim();
            safeCapture = Object.assign({}, safeCapture, {
              email: /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(typedEmail) ? typedEmail : ""
            });
          }
          var baseIdentity = inlineEmail
            ? Object.assign({}, context.identity, { emailRaw: inlineEmail, email: normalizeEmail(inlineEmail) })
            : context.identity;
          var identity = applyLeadCaptureToIdentity(baseIdentity, safeCapture);
          var captureFields = (cfg.leadCapture && cfg.leadCapture.fields) || {};
          var hasLeadCaptureForm = !!leadCaptureValues;
          var formFn = hasLeadCaptureForm && (cfg.template === 7 || cfg.template === 11 || captureFields.firstName)
            ? String(leadCaptureValues.firstName || "").trim()
            : "";
          var formLn = hasLeadCaptureForm && captureFields.lastName
            ? String(leadCaptureValues.lastName || "").trim()
            : "";
          var formEmail = hasLeadCaptureForm && captureFields.email
            ? normalizeEmail(safeCapture.email || "")
            : "";
          var formPhoneRaw = hasLeadCaptureForm && (captureFields.phone || ((cfg.template === 7 || cfg.template === 11) && cfg.template7Whatsapp))
            ? String(leadCaptureValues.phone || "").trim()
            : "";
          var formPhone = formPhoneRaw
            ? (cfg.template === 7 ? normalizeArgentinaWhatsapp(formPhoneRaw) : normalizePhone(formPhoneRaw, cfg.phoneCountryCode))
            : "";
          var tracking = context.tracking;
          var testEventCode = context.testEventCode;
          var shouldSkipContact = context.shouldSkipContact || (cfg.template === 7 && template7ContactSent);

          var phoneResult = null;
          Promise.all([
            refreshMetaTracking(params, tracking),
            cfg.template === 11 ? warmTemplate11() : isAtrioDestination()
              ? waitWithTimeout(ensureAtrioPromise(), 1500)
              : getPhoneRequests().wait(phoneRequest, Math.max(0, 15000 - (Date.now() - tapStartedAt))).then(function (result) {
                var completedAt = Date.now();
                if (phoneAttempt === phoneVisualAttempt) window.__entryFunnel?.emit("phone_wait_completed", { phone_readiness: phoneReadiness, phone_outcome: result.outcome,
                  request_id: phoneRequest.request_id, status: result.status, navigation_id: phoneNavigationId,
                  occurred_at_ms: completedAt, duration_ms: phoneReadiness === "ready" ? 0 : Math.max(0, completedAt - tapStartedAt) });
                return result;
              })
          ])
            .then(function (resolved) {
              tracking = resolved[0];
              if (phoneRequest) { phoneResult = resolved[1]; return phoneResult.data; }
              return resolved[1];
            })
            .then(function (targetData) {
              if (isAtrioDestination()) {
                if (targetData && (cfg.template === 7
                  ? firstNonEmpty([targetData.atrioClientId, targetData.atrio_client_id]) && firstNonEmpty([targetData.atrioId, targetData.atrio_id]) && firstNonEmpty([targetData.atrioSlug, targetData.atrio_slug])
                  : (targetData.atrioRedirectUrl || targetData.atrio_redirect_url))) return targetData;
                clearPrewarmedAtrioPromise();
                return waitWithTimeout(ensureAtrioPromise(), 2500);
              }
              return targetData;
            })
            .then(function (targetData) {
              if (phoneRequest && phoneAttempt !== phoneVisualAttempt) return;
              if (phoneRequest && phoneResult.outcome !== "ready") {
                failPhoneRequest(button, phoneResult, phoneRequest, phoneAttempt, tapStartedAt);
                return;
              }
              var atrioMode = isAtrioDestination();
              var gatewayMode = cfg.template === 7;
              var atrioData = atrioMode ? (targetData || {}) : null;
              var phoneData = atrioMode ? null : targetData;
              if (cfg.template === 11) {
                promoCode = phoneData.promoCode;
                eventId = phoneData.eventId;
                window.__entryFunnel?.emit("cta_clicked", {
                  occurred_at_ms: tapStartedAt, replay_attempt_id: eventId, replay_attempt_number: 1
                });
                shouldSkipContact = template11ContactEventId === eventId;
                try { shouldSkipContact = shouldSkipContact || sessionStorage.getItem("t11:contact:" + cfg.landingId) === eventId; } catch (_) {}
              }
              var phone = atrioMode ? "" : normalizePhone(
                (phoneData && phoneData.phone) || "",
                cfg.phoneCountryCode
              );
              var redirectUrl = gatewayMode ? "" : atrioMode
                ? buildAtrioRedirectUrl(promoCode, atrioData)
                : "https://wa.me/" + phone + "?text=" + encodeURIComponent(message);
              if (gatewayMode && (!firstNonEmpty([atrioData.atrioClientId, atrioData.atrio_client_id]) || !firstNonEmpty([atrioData.atrioId, atrioData.atrio_id]) || !firstNonEmpty([atrioData.atrioSlug, atrioData.atrio_slug]))) {
                if (window.__entryFunnel) window.__entryFunnel.emit("entry_error", { error_code: "destination_unavailable" });
                failTemplate7(button);
                return;
              }
              if (gatewayMode && window.__entryFunnel) window.__entryFunnel.emit("destination_ready");
              if ((!atrioMode && !phone) || (atrioMode && !gatewayMode && !redirectUrl)) {
                if (phoneRequest) {
                  // Preserve the existing normalizer: malformed returned numbers cannot become destinations.
                  clearPrewarmedPhonePromise();
                  failPhoneRequest(button, { outcome: "invalid_response", status: phoneResult.status }, phoneRequest, phoneAttempt, tapStartedAt);
                } else setNoPhoneState(button);
                return;
              }

              var contactEventTime = Math.floor(Date.now() / 1000);
              if (!shouldSkipContact) {
                firePixelContact(eventId);
              }

              if (!atrioMode && cfg.template !== 11) {
                notifyPhoneClick(phoneData, phone);
              } else if (atrioMode) {
                notifyAtrioClick(atrioData);
              }

              // A prewarmed T11 destination is provisional. The linked WhatsApp
              // message can attribute the conversion to the final gerencia.
              var assignedGerenciaSnapshot = atrioMode || cfg.template === 11 ? {} : extractAssignedGerenciaSnapshot(phoneData);
              var ctaRule = cfg.metaMatrix && cfg.metaMatrix.landing_cta;
              var payload = {
                event_name: "Contact",
                cta_meta_event: gatewayMode || cfg.template === 11 ? cfg.ctaMetaEvent : undefined,
                landing_meta_cta_event: ctaRule ? ctaRule.event : undefined,
                target_provider: gatewayMode ? cfg.targetProvider : undefined,
                skin_code: gatewayMode && cfg.targetProvider === "multi_skin" ? cfg.skinCode : undefined,
                meta_pixel_id: String(cfg.pixelId || "").trim() || undefined,
                sendContactPixel: ctaRule ? ctaRule.pixel : cfg.sendContactPixel,
                event_id: eventId,
                ...(ctaRule || cfg.template === 11 ? { event_time: contactEventTime } : {}),
                meta_view_session_id: shouldSkipContact ? undefined : viewSessionForContact(eventId, tracking),
                external_id: identity.externalId,
                event_source_url: safeEventSourceUrl(),
                email: identity.emailRaw,
                phone: identity.ph || identity.phoneRaw,
                phone_country_code: cfg.phoneCountryCode || undefined,
                currency: cfg.workspaceCurrency || undefined,
                workspace_currency: cfg.workspaceCurrency || undefined,
                lead_capture_form: hasLeadCaptureForm || undefined,
                form_fn: formFn || undefined,
                form_ln: formLn || undefined,
                form_email: formEmail || undefined,
                form_phone: formPhone || undefined,
                fn: identity.fn || undefined,
                ln: identity.ln || undefined,
                ct: identity.ct || undefined,
                st: identity.st || undefined,
                zip: identity.zip || undefined,
                country: identity.country || undefined,
                landing: cfg.slug,
              landing_resolution: landingResolution || "",
                facebook: params.get("facebook") || "",
                portofolio: params.get("portofolio") || "",
                cp: params.get("cp") || "",
                campana: params.get("campana") || "",
                conjunto: params.get("conjunto") || "",
                anuncio: params.get("anuncio") || "",
                utm_campaign: params.get("utm_campaign") || "",
                test_event_code: testEventCode || undefined,
                fbp: tracking.fbp,
                fbc: tracking.fbc,
                landing_attribution: tracking.landing_attribution,
                client_ip_address: tracking.clientIpAddress || undefined,
                client_ip_issued_at: tracking.clientIpIssuedAt || undefined,
                client_ip_proof: tracking.clientIpProof || undefined,
                client_user_agent: navigator.userAgent || undefined,
                telefono_asignado: atrioMode || cfg.template === 11 ? "" : phone,
                assigned_gerencia_id: assignedGerenciaSnapshot.assigned_gerencia_id,
                assigned_gerencia_external_id: assignedGerenciaSnapshot.assigned_gerencia_external_id,
                assigned_gerencia_name: assignedGerenciaSnapshot.assigned_gerencia_name,
                assigned_gerencia_label: assignedGerenciaSnapshot.assigned_gerencia_label,
                promo_code: promoCode,
                source: "main_button",
                source_platform: "landing",
                cta_destination: atrioMode ? "atrio" : "whatsapp",
                redirect_channel: gatewayMode
                  ? cfg.targetProvider === "multi_skin"
                    ? "multi_skin_gateway"
                    : cfg.targetProvider === "ases_del_norte"
                      ? "ases_del_norte_gateway"
                      : cfg.targetProvider === "ganamos_net"
                        ? "ganamos_net_gateway"
                      : "rey_de_ases_gateway"
                  : atrioMode ? "atrio" : "whatsapp",
                gateway_app_id: gatewayMode
                  ? cfg.targetProvider === "multi_skin"
                    ? "multi_skin_gateway"
                    : cfg.targetProvider === "ases_del_norte"
                      ? "ases_del_norte_gateway"
                      : cfg.targetProvider === "ganamos_net"
                        ? "ganamos_net_gateway"
                      : "reydeases_gateway"
                  : undefined,
                atrio_redirect_url: atrioMode ? firstNonEmpty([atrioData && atrioData.atrioRedirectUrl, atrioData && atrioData.atrio_redirect_url, cfg.atrioRedirectUrl]) : undefined,
                atrio_client_id: atrioMode ? firstNonEmpty([atrioData && atrioData.atrioClientId, atrioData && atrioData.atrio_client_id, cfg.atrioClientId]) : undefined,
                atrio_id: atrioMode ? firstNonEmpty([atrioData && atrioData.atrioId, atrioData && atrioData.atrio_id, cfg.atrioId]) : undefined,
                atrio_slug: atrioMode ? firstNonEmpty([atrioData && atrioData.atrioSlug, atrioData && atrioData.atrio_slug, cfg.atrioSlug]) : undefined,
                brand: cfg.landingName,
                landing_id: cfg.landingId,
                landing_name: cfg.landingName,
                device_type: deviceType(),
                cta_tap_to_redirect_ms: Date.now() - tapStartedAt,
                mode: cfg.backgroundMode,
                api_meta: null
              };

              try {
                if (!shouldSkipContact) {
                  sendTrackBestEffort(JSON.stringify({
                    postUrl: cfg.postUrl,
                    payload: payload
                  }));
                }
              } catch (e) {}

              if (!shouldSkipContact) markContactSent(cfg.slug, identity.externalId);
              if (gatewayMode && !shouldSkipContact) template7ContactSent = true;
              if (cfg.template === 11 && !shouldSkipContact) {
                template11ContactEventId = eventId;
                try { sessionStorage.setItem("t11:contact:" + cfg.landingId, eventId); } catch (_) {}
              }

              if (cfg.template === 11) {
                return requestTemplate11({ action: "create", assignment: phoneData.assignment, name: formFn, phone: formPhone || undefined })
                  .then(function (result) { showTemplate11Account(button, result, phoneData, tracking); })
                  .catch(function (error) {
                    if (["assignment_expired", "assignment_invalid", "destination_changed"].includes(error.message)) {
                      template11Warmup = null;
                      template11Refresh = { destination: phoneData, reason: error.message,
                        requested: error.message !== "destination_changed" && shouldSkipContact };
                      return warmTemplate11().then(function () { throw error; });
                    }
                    throw error;
                  });
              } else if (gatewayMode) {
                startTemplate7Gateway(formFn, formPhone, promoCode, atrioData, tracking, params)
                  .then(function (handoffUrl) { navigateTemplate7Handoff(handoffUrl); })
                  .catch(function () { failTemplate7(button); });
              } else {
                window.setTimeout(function () {
                  try { window.__entryFunnel?.emit("outbound_requested"); window.__entryFunnel?.flush(true); } catch (e) {}
                  window.location.assign(redirectUrl);
                }, 180);
              }
            })
            .catch(function () {
              if (cfg.template === 7) failTemplate7(button);
              else if (cfg.template === 11) failTemplate11(button);
              else {
                try { window.__entryFunnel?.emit("entry_error", { error_stage: "destination", error_code: "network_error" }); } catch (e) {}
                clickLocked = false;
                button.disabled = false;
                setButtonText(button, getRestButtonText(button));
              }
            });
        });
      }

      function initCtas() {
        var ctas = Array.prototype.slice.call(document.querySelectorAll("[data-public-landing-cta]"));
        ctas.forEach(function (button) {
          button.addEventListener("click", function (event) { if (button.type === "submit") event.preventDefault(); handleCtaClick(button); });
        });

        // Al volver de WhatsApp con la pagina restaurada desde bfcache, un CTA nuevo
        // necesita una asignacion nueva; la deduplicacion de Contact sigue en storage.
        window.addEventListener("pageshow", function (event) {
          if (!event.persisted || cfg.template !== 6) return;
          phoneVisualAttempt++;
          clickLocked = false;
          ctas.forEach(function (button) {
            button.disabled = false;
            showPhoneNotice(button, "");
            setButtonText(button, getRestButtonText(button));
          });
          clearPrewarmedPhonePromise();
          if (!isAtrioDestination()) ensurePhonePromise();
          prearmContactContext();
        });

        Array.prototype.slice.call(document.querySelectorAll("[data-public-landing-trigger]")).forEach(function (trigger) {
          trigger.addEventListener("click", function () {
            var firstCta = document.querySelector("[data-public-landing-cta]");
            if (firstCta) firstCta.click();
          });
        });

        var autoCta = document.querySelector("[data-public-landing-cta][data-public-landing-auto-start='true']");
        if (autoCta) {
          window.setTimeout(function () { autoCta.click(); }, 40);
        }
      }

      function initTemplate7Name() {
        if (cfg.template !== 7 && cfg.template !== 11) return;
        var input = document.querySelector("[data-template7-name]");
        var whatsappInput = document.querySelector("[data-template7-whatsapp]");
        var whatsappWarning = document.querySelector("[data-template7-phone-warning]");
        var button = document.querySelector("[data-template7-form] [data-public-landing-cta]");
        var form = document.querySelector("[data-template7-form]");
        if (!input || !button || !form) return;
        function sync() {
          if (clickLocked) return;
          button.disabled = button.type !== "submit" && !String(input.value || "").trim();
        }
        input.addEventListener("input", sync);
        if (whatsappInput && whatsappWarning) {
          function updateWhatsappWarning() {
            var raw = String(whatsappInput.value || "").trim();
            whatsappWarning.textContent = raw && !normalizeArgentinaWhatsapp(raw)
              ? "No parece un WhatsApp argentino válido. Continuaremos sin guardarlo."
              : "";
            whatsappWarning.hidden = !whatsappWarning.textContent;
          }
          whatsappInput.addEventListener("input", function () {
            if (cfg.template === 11) {
              updateWhatsappWarning();
            } else if (!String(whatsappInput.value || "").trim() || normalizeArgentinaWhatsapp(whatsappInput.value)) {
              whatsappWarning.textContent = "";
              whatsappWarning.hidden = true;
            }
          });
          whatsappInput.addEventListener("blur", updateWhatsappWarning);
        }
        form.addEventListener("submit", function (event) {
          event.preventDefault();
          sync();
          if (!button.disabled) button.click();
          else input.focus();
        });
        window.addEventListener("pageshow", sync);
        sync();
      }

      function initPrivacyDialog() {
        var dialog = document.querySelector("[data-public-privacy-dialog]");
        var openButton = document.querySelector("[data-public-privacy-open]");
        if (!dialog || !openButton) return;

        function openDialog() {
          if (typeof dialog.showModal === "function") dialog.showModal();
          else dialog.setAttribute("open", "");
        }

        function closeDialog() {
          if (typeof dialog.close === "function") dialog.close();
          else dialog.removeAttribute("open");
        }

        openButton.addEventListener("click", openDialog);
        Array.prototype.slice.call(dialog.querySelectorAll("[data-public-privacy-close]")).forEach(function (button) {
          button.addEventListener("click", closeDialog);
        });
        dialog.addEventListener("click", function (event) {
          if (event.target === dialog) closeDialog();
        });
      }

      function parseImages(value) {
        try {
          var parsed = JSON.parse(value || "[]");
          return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
        } catch (e) {
          return [];
        }
      }

      function initialRotatingIndex(images, rotateEveryHours) {
        if (images.length <= 1) return 0;
        var everyMs = Math.max(1, Number(rotateEveryHours) || 24) * 60 * 60 * 1000;
        return Math.floor(Date.now() / everyMs) % images.length;
      }

      function initRotatingBackgrounds() {
        Array.prototype.slice.call(document.querySelectorAll("[data-public-landing-rotating-background]")).forEach(function (node) {
          var images = parseImages(node.getAttribute("data-public-landing-images"));
          if (!images.length) return;
          var hours = node.getAttribute("data-public-landing-rotate-hours") || "24";
          var index = initialRotatingIndex(images, hours);
          node.style.backgroundImage = "url(" + images[index] + ")";
          if (images.length <= 1) return;
          var everyMs = Math.max(1, Number(hours) || 24) * 60 * 60 * 1000;
          window.setInterval(function () {
            index = (index + 1) % images.length;
            node.style.backgroundImage = "url(" + images[index] + ")";
          }, everyMs);
        });

        Array.prototype.slice.call(document.querySelectorAll("[data-public-landing-rotating-image]")).forEach(function (node) {
          var images = parseImages(node.getAttribute("data-public-landing-images"));
          if (!images.length) return;
          var hours = node.getAttribute("data-public-landing-rotate-hours") || "24";
          var index = initialRotatingIndex(images, hours);
          var mobileSource = node.parentElement && node.parentElement.querySelector("[data-template7-mobile-background]");
          var variants = parseImages(node.getAttribute("data-template7-background-variants"));
          var initialIndex = index;
          var initialFallback = node.getAttribute("data-image-fallback") || "";
          var failedImages = Object.create(null);
          function showImage() {
            var source = images[index];
            var fallback = variants[index] ? variants[index].original || "" : index === initialIndex ? initialFallback : "";
            // An inline handler may already have recovered before this asset
            // downloaded. Do not select the same failed derivative again.
            if (fallback && fallback !== source && node.getAttribute("src") === fallback) failedImages[source] = true;
            function showOriginal() {
              // The original gets one attempt, without recursive error retries.
              node.onerror = null;
              node.removeAttribute("srcset");
              if (mobileSource) mobileSource.removeAttribute("srcset");
              if (fallback && fallback !== source) {
                failedImages[source] = true;
                if (node.getAttribute("src") !== fallback) node.setAttribute("src", fallback);
              }
            }
            node.setAttribute("data-image-fallback", fallback);
            node.onerror = showOriginal;
            if (failedImages[source]) { showOriginal(); return; }
            if (mobileSource) mobileSource.setAttribute("srcset", images[index]);
            if (variants[index]) {
              node.setAttribute("srcset", variants[index].srcSet || "");
            }
            node.setAttribute("src", source);
          }
          showImage();
          if (images.length <= 1) return;
          var everyMs = Math.max(1, Number(hours) || 24) * 60 * 60 * 1000;
          window.setInterval(function () {
            index = (index + 1) % images.length;
            showImage();
          }, everyMs);
        });
      }

      function renderSocialProof(section, index) {
        var items = cfg.socialProofItems || [];
        if (!items.length) return;
        var item = items[index % items.length];
        var quote = section.querySelector("[data-public-landing-social-quote]");
        var meta = section.querySelector("[data-public-landing-social-meta]");
        var progress = section.querySelector("[data-public-landing-social-progress]");
        if (quote) quote.textContent = '"' + item.quote + '"';
        if (meta) meta.innerHTML = item.name + ' <span aria-hidden="true">-</span> <span class="social-proof__stars">★★★★★</span>';
        if (progress) {
          progress.style.animation = "none";
          void progress.offsetHeight;
          progress.style.animation = "";
        }
      }

      function initSocialProof() {
        Array.prototype.slice.call(document.querySelectorAll("[data-public-landing-social-proof]")).forEach(function (section) {
          var index = 0;
          renderSocialProof(section, index);
          window.setInterval(function () {
            index = (index + 1) % (cfg.socialProofItems || []).length;
            renderSocialProof(section, index);
          }, SOCIAL_PROOF_INTERVAL_MS);
        });
      }

      function formatLiveTime(offsetMinutes) {
        var date = new Date(Date.now() + (offsetMinutes || 0) * 60 * 1000);
        var hours = String(date.getHours()).padStart(2, "0");
        var minutes = String(date.getMinutes()).padStart(2, "0");
        return hours + ":" + minutes;
      }

      function initTemplate4LiveDetails() {
        var thread = document.querySelector(".template4__thread");
        if (thread) {
          var fitMessages = ${fitTemplate4Messages.toString()};
          var fit = function () { fitMessages(thread); };
          fit();
          new ResizeObserver(fit).observe(thread);
          if (document.fonts) document.fonts.ready.then(fit);
        }
        var count = document.querySelector("[data-template4-live-count]");
        if (count) {
          var current = Number(count.textContent) || 14;
          window.setInterval(function () {
            var delta = Math.random() > 0.5 ? 1 : -1;
            current = Math.max(9, Math.min(24, current + delta));
            count.textContent = String(current);
            if (thread) fit();
          }, 2600 + Math.floor(Math.random() * 1800));
        }

        var currentTime = document.querySelector("[data-template4-current-time]");
        if (currentTime) {
          currentTime.innerHTML = formatLiveTime(0) + "<br><i>24/7</i>";
        }
        Array.prototype.slice.call(document.querySelectorAll("[data-template4-message-time]")).forEach(function (node, index, nodes) {
          node.textContent = formatLiveTime(index - nodes.length + 1);
        });
      }

      function initTemplate5LiveDetails() {
        var currentTime = document.querySelector("[data-template5-current-time]");
        if (currentTime) currentTime.textContent = formatLiveTime(0);

        var viewerCount = document.querySelector("[data-template5-viewer-count]");
        if (viewerCount) {
          var current = Number(String(viewerCount.textContent || "").replace(/\\D/g, "")) || 1278;
          window.setInterval(function () {
            var delta = Math.floor(Math.random() * 23) - 9;
            current = Math.max(1160, Math.min(1420, current + delta));
            viewerCount.textContent = current.toLocaleString("es-AR");
          }, 2200);
        }

        var createdCount = document.querySelector("[data-template5-created-count]");
        if (createdCount) {
          var created = Number(String(createdCount.textContent || "").replace(/\\D/g, "")) || 1323;
          window.setInterval(function () {
            created += 1 + Math.floor(Math.random() * 3);
            createdCount.textContent = created.toLocaleString("es-AR");
          }, 4300);
        }

        var advisorCount = document.querySelector("[data-template5-advisor-count]");
        if (advisorCount) {
          window.setInterval(function () {
            advisorCount.textContent = String(2 + Math.floor(Math.random() * 9));
          }, 2700);
        }

        var feedRows = Array.prototype.slice.call(document.querySelectorAll("[data-template5-feed-row]"));
        var feedItems = [
          ["Camilo A.", "hace 5 s", "$ 1.150.000"],
          ["Sebastian G.", "hace 17 s", "$ 260.000"],
          ["Laura P.", "hace 29 s", "$ 780.000"],
          ["Mica R.", "hace 34 s", "$ 540.000"],
          ["Tomas D.", "hace 42 s", "$ 1.320.000"],
          ["Rocio M.", "hace 51 s", "$ 690.000"],
          ["Daniela T.", "hace 8 s", "$ 980.000"],
          ["Lucas F.", "hace 14 s", "$ 420.000"],
          ["Valen S.", "hace 23 s", "$ 1.760.000"],
          ["Nico P.", "hace 31 s", "$ 315.000"],
          ["Flor V.", "hace 38 s", "$ 890.000"],
          ["Agus M.", "hace 46 s", "$ 2.100.000"],
          ["Sofi L.", "hace 57 s", "$ 610.000"],
          ["Juan C.", "hace 12 s", "$ 1.480.000"],
          ["Pablo R.", "hace 19 s", "$ 730.000"],
          ["Lau G.", "hace 27 s", "$ 560.000"],
          ["Dario B.", "hace 36 s", "$ 1.250.000"],
          ["Cami N.", "hace 44 s", "$ 340.000"],
          ["Fede H.", "hace 52 s", "$ 1.690.000"],
          ["Maru D.", "hace 9 s", "$ 770.000"],
          ["Eze Q.", "hace 16 s", "$ 450.000"],
          ["Juli A.", "hace 24 s", "$ 1.030.000"],
          ["Bruno K.", "hace 33 s", "$ 640.000"],
          ["Meli F.", "hace 41 s", "$ 1.870.000"],
          ["Lean T.", "hace 49 s", "$ 520.000"],
          ["Ari B.", "hace 55 s", "$ 930.000"],
          ["Belen C.", "hace 11 s", "$ 1.410.000"],
          ["Rama J.", "hace 21 s", "$ 680.000"],
          ["Luli P.", "hace 30 s", "$ 2.350.000"],
          ["Gonza V.", "hace 39 s", "$ 810.000"]
        ];
        var feedIndex = feedRows.length;
        var visibleFeed = feedItems.slice(0, Math.max(feedRows.length, 1));

        function renderFeed() {
          feedRows.forEach(function (row, index) {
            var item = visibleFeed[index] || feedItems[index % feedItems.length];
            var name = row.querySelector("b");
            var time = row.querySelector("[data-template5-feed-time]");
            var amount = row.querySelector(":scope > strong") || row.lastElementChild;
            if (name) name.textContent = item[0];
            if (time) time.textContent = item[1];
            if (amount) amount.textContent = item[2];
            row.classList.remove("template5__feed-row--pulse");
            void row.offsetHeight;
            row.classList.add("template5__feed-row--pulse");
          });
        }

        if (feedRows.length) {
          window.setInterval(function () {
            visibleFeed.unshift(feedItems[feedIndex % feedItems.length]);
            visibleFeed = visibleFeed.slice(0, feedRows.length);
            feedIndex = (feedIndex + 1) % feedItems.length;
            renderFeed();
          }, 3600);
        }
      }

      function init() {
        if (cfg.template === 7 && window.__LB_IDENTITY_READY__) {
          window.__LB_IDENTITY_READY__.then(function () {
            recordLandingJourneyStart();
            prearmContactContext();
            window.setTimeout(prearmContactContext, 700);
          });
        } else {
          recordLandingJourneyStart();
          prearmContactContext();
          window.setTimeout(prearmContactContext, 700);
        }
        if (cfg.template === 11) void warmTemplate11().catch(function () {});
        else if (isAtrioDestination()) ensureAtrioPromise();
        else ensurePhonePromise();
        scheduleMetaClientIpCollection();
        scheduleOfficialMetaParamBuilder();
        initRotatingBackgrounds();
        initCtas();
        initTemplate7Name();
        initInlineEmail();
        initSocialProof();
        initTemplate4LiveDetails();
        initTemplate5LiveDetails();
        initPrivacyDialog();
      }

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
      } else {
        init();
      }
    })();
  `;

  return script;
}

export default function PublicLandingRuntimeScript(props: Props) {
  const runtimeConfig = buildRuntimeConfig(props);
  const bootstrap = `window.__PUBLIC_LANDING_RUNTIME_CONFIG__=${escapeScriptJson(runtimeConfig)};`;
  return <script dangerouslySetInnerHTML={{ __html: bootstrap }} />;
}
