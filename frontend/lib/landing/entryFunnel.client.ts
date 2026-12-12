import type { EntryFunnelContext, EntryFunnelProvenance, EntryFunnelTemplate } from "./entryFunnel";
export type EntryFunnelClient = { flowId: string; beginAttempt(): void; emit(name: string, details?: Record<string, unknown>): void; flush(beacon?: boolean): void; context(): EntryFunnelContext; peekContext(): EntryFunnelContext; timings(header: string | null, details?: Record<string, unknown>): void; adopt(context: EntryFunnelContext): void; stop(): void };

/** Self-contained to embed into the existing public runtime; no additional blocking request. */
export function installEntryFunnel(config: {
  navigationKind?: "preparation" | "gateway"; landingId?: string; template?: number; entryTemplate?: number; template8?: boolean; targetProvider?: string; skinCode?: string;
  telemetry?: EntryFunnelProvenance; componentRelease?: string; diagnosticProof?: () => string | undefined;
  apiBase?: string;
  whatsappPilotDiagnostics?: boolean;
}, suppliedContext?: EntryFunnelContext, endpoint = "/api/entry-funnel"): EntryFunnelClient | undefined {
  const browser = window as typeof window & { __entryFunnel?: EntryFunnelClient; __ENTRY_FUNNEL_NAVIGATION__?: { id: string; started_at: number }; __ENTRY_FUNNEL_METADATA__?: EntryFunnelProvenance; __ENTRY_FUNNEL_EARLY__?: { started_at?: number; context?: EntryFunnelContext; timings?: string[]; events?: Array<{ name: string; at: number; id?: string; error_code?: string; navigation_id?: string; navigation_started_at?: number; attempt_id?: string; attempt_number?: number }> } };
  if (browser.__entryFunnel) {
    if (!suppliedContext || browser.__entryFunnel.flowId === suppliedContext.flow_id) {
      if (suppliedContext) browser.__entryFunnel.adopt(suppliedContext);
      return browser.__entryFunnel;
    }
    browser.__entryFunnel.stop();
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const template = suppliedContext?.template || config.entryTemplate || (config.template8 || config.template === 8 ? 8 : config.template);
  const landing = suppliedContext?.landing_id || config.landingId;
  if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].includes(Number(template)) || !uuid.test(String(landing))) return;
  const provenance = (value: EntryFunnelProvenance = {}): EntryFunnelProvenance => ({
    ...(typeof value.engine === "string" && ["classic", "constructor", "nexobet", "gateway"].includes(value.engine) ? { engine: value.engine } : {}),
    ...(typeof value.release === "string" && /^[0-9a-f]{7,40}$/.test(value.release) ? { release: value.release } : {}),
    ...(typeof value.environment === "string" && ["production", "preview", "development", "unknown"].includes(value.environment) ? { environment: value.environment } : {}),
    ...(typeof value.source === "string" && ["synthetic", "unknown"].includes(value.source) ? { source: value.source } : {}),
    ...(typeof value.entry_strategy === "string" && ["sequential", "combined_login"].includes(value.entry_strategy) ? { entry_strategy: value.entry_strategy } : {}),
  });
  const metadata = provenance(suppliedContext || config.telemetry || browser.__ENTRY_FUNNEL_METADATA__);
  if (!suppliedContext) {
    metadata.engine ||= location.origin === "https://landing.panelbotadmin.com" ? "classic" : ["https://mkt.panelbotadmin.com", "https://constructor.panelbotadmin.com"].includes(location.origin) ? "constructor" : undefined;
    metadata.environment ||= "unknown";
    metadata.source = navigator.webdriver === true ? "synthetic" : metadata.source || "unknown";
  }
  const gatewayPath = /^\/l\/(?:nexobet\/)?[A-Za-z0-9][A-Za-z0-9_-]{0,79}\/_api\/entry-funnel$/;
  const configuredPath = config.apiBase && config.apiBase !== "/api" ? config.apiBase + "/entry-funnel" : undefined;
  const telemetryPath = suppliedContext?.telemetry_path || configuredPath || browser.__ENTRY_FUNNEL_EARLY__?.context?.telemetry_path;
  if (metadata.engine === "gateway" && (!telemetryPath || !gatewayPath.test(telemetryPath)) ||
      metadata.engine !== "gateway" && telemetryPath !== undefined) return;
  // A supplied context can run after a cross-origin handoff: its caller owns the
  // authenticated proxy endpoint. Only the landing itself selects this local path.
  if (!suppliedContext && telemetryPath) endpoint = telemetryPath;
  const allowed = ["navigation_started", "phone_at_click", "phone_wait_completed", "wallet_result", "welcome_visible", "wallet_visible", "wallet_copy_ready", "early_bank_visible", "early_bank_copied", "safari_open_attempt", "external_browser_arrived", "telemetry_loss", "page_visible", "form_visible", "name_focus", "name_started", "name_valid", "skin_selected", "cta_clicked", "destination_ready", "account_ready", "login_confirmed", "gateway_loaded", "iframe_loaded", "chat_bootstrap_ready", "welcome_ready", "wallet_ready", "chat_usable", "chat_ready", "entry_error", "visibility_hidden", "resumed", "stage_timing", "casino_account_ready", "entry_retry", "attempt_started", "cta_available", "outbound_requested", "credentials_visible", "continue_clicked", "access_ready"];
  const whatsappStages = ["whatsapp_field_visible", "whatsapp_field_focus", "whatsapp_field_started", "whatsapp_form_submitted"];
  if (!suppliedContext && [7, 9].includes(Number(template)) && (metadata.engine === "constructor" || metadata.engine === "classic")) allowed.push(...whatsappStages);
  if (!suppliedContext && config.whatsappPilotDiagnostics === true && [1, 2, 3, 4, 5, 6, 10, 11].includes(Number(template))) {
    allowed.push("wa_cta_tapped", "wa_form_opened", "wa_form_submitted", "wa_form_skipped", "wa_form_invalid",
      "wa_name_focus", "wa_name_valid", "wa_phone_focus", "wa_phone_valid", "wa_email_focus", "wa_email_valid");
  }
  const provisionDetails = ["manager_lookup", "provider_configuration", "manager_authentication", "player_create"];
  const phases = [...provisionDetails, "phone_owner", "phone_plan", "phone_cache", "phone_select", "phone_total", "landing_dns", "landing_connect", "landing_tls", "landing_ttfb", "landing_download", "landing_navigation",
    "gateway_dns", "gateway_connect", "gateway_tls", "gateway_ttfb", "gateway_download", "gateway_navigation",
    "casino_ttfb", "casino_download", "casino_navigation",
  "preparation_dns", "preparation_connect", "preparation_tls", "preparation_ttfb", "preparation_download", "preparation_navigation",
    "destination_scope", "destination_resolve", "destination_fallback", "destination_total", "identity_bootstrap",
  "builder_context", "atrio_identity", "casino_account", "atrio_link", "gateway_handoff", "entry_finalize", "entry_total",
    "account_lookup", "provider_create", "provider_verify", "account_finalize", "provider_login", "session_confirm",
    "landing_dom", "landing_load", "landing_fcp", "landing_lcp", "landing_blocked", "landing_runtime",
    "gateway_dom", "gateway_load", "gateway_fcp", "gateway_lcp", "gateway_blocked", "gateway_runtime",
    "preparation_dom", "preparation_load", "preparation_fcp", "preparation_lcp", "preparation_blocked", "preparation_runtime",
    "identity_request", "destination_request", "account_request", "prepare_request", "login_request", "session_request", "chat_session_request",
    "chat_dns", "chat_connect", "chat_tls", "chat_ttfb", "chat_download", "chat_navigation", "chat_dom", "chat_load", "chat_fcp", "chat_hydration", "chat_visible_to_usable"];
  const stages = ["runtime", "destination", "account", "login", "session", "chat_iframe", "chat_bootstrap", "welcome", "wallet", "chat"];
  const errors = ["destination_unavailable", "account_unavailable", "prepare_rejected", "prepare_unavailable", "login_unavailable", "session_unavailable", "chat_unavailable", "request_timeout", "network_error", "rate_limited", "invalid_entry", "unknown"];
  const providers = ["rey_de_ases", "ases_del_norte", "ganamos_net", "multi_skin"];
  const skins = ["jugamos", "ganamos_plus", "casino_zeus", "bet30", "gana_en_casa", "celu_apuestas", "casino_zeta", "oro_puro", "fortu_bet", "gran_poseidon", "kona_bet", "mega_faraon", "camel_bet", "rhino_play"];
  const key = "entry-funnel:v1:" + landing;
  const now = Date.now();
  function id() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }
  const navigationStarts = new Map<string, number>();
  function newNavigation(resumed = false) {
    const existing = !resumed && browser.__ENTRY_FUNNEL_NAVIGATION__;
    const started = resumed ? Date.now() : Math.round(performance.timeOrigin || Date.now());
    const nav = existing && uuid.test(existing.id) && Number.isSafeInteger(existing.started_at) ? existing : { id: id(), started_at: started };
    browser.__ENTRY_FUNNEL_NAVIGATION__ = nav; navigationStarts.set(nav.id, nav.started_at);
    if (navigationStarts.size > 4) navigationStarts.delete(navigationStarts.keys().next().value!);
    return nav;
  }
  let navigation = newNavigation(), restored = false;
  const early = browser.__ENTRY_FUNNEL_EARLY__;
  let context: EntryFunnelContext | undefined = suppliedContext;
  try {
    if (!context) {
      const stored = early?.context || JSON.parse(sessionStorage.getItem(key) || "null");
      if (stored && uuid.test(stored.flow_id) && stored.landing_id === landing && stored.template === template &&
        (!stored.engine || !metadata.engine || stored.engine === metadata.engine) &&
        (stored.release === undefined || metadata.release === undefined || stored.release === metadata.release) &&
        stored.telemetry_path === telemetryPath &&
        stored.telemetry_origin === location.origin && Number.isSafeInteger(stored.started_at) &&
        stored.started_at <= now && stored.started_at > now - 86400000) context = stored;
    }
  } catch { /* Storage can be unavailable in embedded/private browsers. */ }
  const earlyStart = Number(early?.started_at);
  if (!context) context = { landing_id: String(landing), flow_id: id(), template: template as EntryFunnelTemplate, telemetry_origin: location.origin, started_at: Number.isSafeInteger(earlyStart) && earlyStart <= now && earlyStart > now - 86400000 ? earlyStart : now };
  const flow: EntryFunnelContext = { ...metadata, landing_id: context.landing_id, flow_id: context.flow_id, template: context.template,
    telemetry_origin: context.telemetry_origin, started_at: context.started_at,
    ...(telemetryPath ? { telemetry_path: telemetryPath } : {}) };
  if (uuid.test(String(context.attempt_id)) && Number.isInteger(context.attempt_number) && Number(context.attempt_number) >= 1 && Number(context.attempt_number) <= 1000) {
    flow.attempt_id = context.attempt_id; flow.attempt_number = context.attempt_number;
    if (context.account_kind === "new" || context.account_kind === "existing") flow.account_kind = context.account_kind;
  }
  function persistContext() { try { sessionStorage.setItem(key, JSON.stringify(flow)); } catch { /* best effort */ } }
  function beginAttempt() {
    attemptStartedAt = performance.now();
    flow.attempt_id = id(); flow.attempt_number = Math.min(1000, (flow.attempt_number || 0) + 1);
    delete flow.account_kind; delete flow.entry_strategy; persistContext();
    emit("attempt_started");
  }
  function adopt(value: EntryFunnelContext) {
    if (value.flow_id !== flow.flow_id || !uuid.test(String(value.attempt_id)) ||
      !Number.isInteger(value.attempt_number) || Number(value.attempt_number) < 1 || Number(value.attempt_number) > 1000) return;
    flow.attempt_id = value.attempt_id; flow.attempt_number = value.attempt_number;
    Object.assign(flow, provenance(value));
    if (value.account_kind === "new" || value.account_kind === "existing") flow.account_kind = value.account_kind;
    else delete flow.account_kind;
    persistContext();
  }
  try { sessionStorage.setItem(key, JSON.stringify(flow)); } catch { /* diagnostics must never block entry */ }
  let queue: Array<Record<string, unknown>> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight = false;
  let count = 0;
  let active = true;
  let attemptStartedAt = 0;
  let retries = 0;
  const seen = new Set<string>();
  const losses = new Map<string, number>();
  const recordedLosses = new Set<string>();
  function loss(reason: string, amount = 1) { if (amount < 1) return; losses.set(reason, Math.min(10000, (losses.get(reason) || 0) + amount)); }
  function queueLosses() {
    for (const [reason, amount] of losses) {
      if (queue.length >= 80 || count >= 300 || recordedLosses.has(reason)) continue;
      losses.delete(reason); recordedLosses.add(reason);
      emit("telemetry_loss", { loss_reason: reason, loss_count: amount, flow_scoped: true });
    }
  }
  function body(events: Array<Record<string, unknown>>) {
    const proof = config.diagnosticProof?.();
    return JSON.stringify({ landing_id: flow.landing_id, flow_id: flow.flow_id, template: flow.template, events,
      ...(flow.template === 9 && browser ? { experiment_cohort: (browser as Window & { __T9_ENTRY_COHORT__?: string }).__T9_ENTRY_COHORT__ } : {}),
      ...(typeof proof === "string" && /^e1\.[A-Za-z0-9_-]{1,2000}$/.test(proof) ? { diagnostic_proof: proof } : {}) });
  }
  const pendingKey = key + ":pending";
  function storedEvent(e: Record<string, unknown>): Record<string, unknown> | null {
    if (!e || !uuid.test(String(e.id)) || !allowed.includes(String(e.name)) || !Number.isSafeInteger(e.elapsed_ms) || Number(e.elapsed_ms) < 0 || Number(e.elapsed_ms) > 86400000) return null;
    const out: Record<string, unknown> = { ...provenance(e), id: e.id, name: e.name, elapsed_ms: e.elapsed_ms };
    for (const field of ["navigation_id", "request_id"]) if (typeof e[field] === "string" && uuid.test(e[field] as string)) out[field] = e[field];
    for (const [field, values] of Object.entries({ provider: providers, skin: skins, error_code: errors, error_stage: stages, component: ["landing", "gateway", "chat"], phone_readiness: ["ready", "pending", "failed", "unknown"], phone_outcome: ["ready", "empty", "http_error", "network_error", "invalid_response", "legacy_unknown", "unconfigured", "timeout"], wallet_outcome: ["available", "not_applicable", "unavailable", "error"], loss_reason: ["overflow", "invalid_batch", "context_mismatch", "rate_limited", "collector_rejected", "delivery_failed"], account_kind: ["new", "existing"] })) {
      if (typeof e[field] === "string" && values.includes(e[field] as string)) out[field] = e[field];
    }
    for (const [field, min, max] of [["navigation_elapsed_ms", 0, 86400000], ["duration_ms", 0, 86400000], ["loss_count", 1, 10000], ["status", 100, 599]] as const) if (Number.isSafeInteger(e[field]) && Number(e[field]) >= min && Number(e[field]) <= max) out[field] = e[field];
    if (typeof e.component_release === "string" && /^[0-9a-f]{7,40}$/.test(e.component_release)) out.component_release = e.component_release;
    if (typeof e.attempt_id === "string" && uuid.test(e.attempt_id) && Number.isInteger(e.attempt_number) && Number(e.attempt_number) >= 1 && Number(e.attempt_number) <= 1000) { out.attempt_id = e.attempt_id; out.attempt_number = e.attempt_number; }
    if (e.name === "stage_timing") { if (!phases.includes(String(e.phase)) || out.duration_ms === undefined) return null; out.phase = e.phase; }
    if (e.name === "wallet_result" && !out.wallet_outcome || e.name === "telemetry_loss" && (!out.loss_reason || !out.loss_count)) return null;
    return out;
  }
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
    if (pending?.flow_id === flow.flow_id && Array.isArray(pending.events)) {
      queue = pending.events.slice(0, 80).map(storedEvent).filter((e: Record<string, unknown> | null): e is Record<string, unknown> => !!e);
    }
  } catch { /* best effort */ }
  function saveQueue() {
    try { sessionStorage.setItem(pendingKey, JSON.stringify({ flow_id: flow.flow_id, events: queue })); } catch { /* best effort */ }
  }
  function flush(beacon = false) {
    if (!active) return;
    queueLosses();
    if (timer) { clearTimeout(timer); timer = undefined; }
    if (!queue.length || inflight && !beacon) return;
    // An older collector rejects an entire batch if it sees an unknown phase.
    // Keep optional provider timings separate so all business milestones still arrive.
    const isDetail = (event: Record<string, unknown>) => event.name === "stage_timing" && provisionDetails.includes(String(event.phase));
    const batches: typeof queue[] = [];
    for (const group of [queue.filter(event => !isDetail(event)), queue.filter(isDetail)]) {
      for (let offset = 0; offset < group.length; offset += 20) batches.push(group.slice(offset, offset + 20));
    }
    if (!beacon) batches.length = 1;
    if (beacon && navigator.sendBeacon) {
      try {
        // Retain until an acknowledged fetch. Replays carry the same IDs and SQL deduplicates.
        let accepted = true;
        // WebKit can omit the origin of a text/plain beacon under no-referrer.
        // Local collectors require the matching Origin; remote collectors keep their simple request.
        const mime = new URL(endpoint, location.href).origin === location.origin ? "application/json" : "text/plain";
        for (const batch of batches) {
          if (!navigator.sendBeacon(endpoint, new Blob([body(batch)], { type: mime }))) { accepted = false; break; }
        }
        if (accepted) return;
      } catch { /* fallback to keepalive */ }
    }
    inflight = true;
    Promise.all(batches.map(batch => fetch(endpoint, {
      method: "POST", body: body(batch),
      headers: { "Content-Type": "application/json" }, credentials: "same-origin", keepalive: true, cache: "no-store"
    }).then(async response => {
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.accepted !== true || !Array.isArray(result.event_ids)) {
          if (batch.every(isDetail) && ((response.status === 400 && result?.reason === "invalid_batch") ||
              (response.status === 422 && result?.reason === "collector_rejected"))) {
            const rejected = new Set(batch.map(event => event.id));
            queue = queue.filter(event => !rejected.has(event.id));
            saveQueue();
            return;
          }
          throw new Error(["collector_rejected", "invalid_batch", "context_mismatch", "rate_limited", "delivery_failed"].includes(result?.reason) ? result.reason : response.status === 429 ? "rate_limited" : response.status === 409 ? "context_mismatch" : response.status === 400 ? "invalid_batch" : "delivery_failed");
        }
        const sent = new Set(batch.map(e => e.id));
        const acknowledged = new Set(result.event_ids.filter((value: unknown) => typeof value === "string" && sent.has(value)));
        if (!acknowledged.size) throw new Error("unacknowledged");
        queue = queue.filter(e => !acknowledged.has(e.id)); saveQueue();
      }))).then(() => { retries = 0; queueLosses(); }).catch(error => { retries += 1; if (batches.some(batch => batch.some(event => event.name !== "telemetry_loss"))) loss(["rate_limited", "context_mismatch", "invalid_batch", "collector_rejected"].includes(error?.message) ? error.message : "delivery_failed"); })
      .finally(() => {
        inflight = false;
        if (active && queue.length && retries <= 1 && document.visibilityState !== "hidden") timer = setTimeout(() => flush(), 1800);
      });
  }
  function emit(name: string, details: Record<string, unknown> = {}) {
    if (!active || !allowed.includes(name) || count >= 300) return;
    if (name !== "telemetry_loss") queueLosses();
    if (name === "stage_timing" && (!phases.includes(String(details.phase)) || !Number.isSafeInteger(details.duration_ms) || Number(details.duration_ms) < 0 || Number(details.duration_ms) > 86400000)) return;
    if (name === "cta_clicked") {
      reportVisual();
      if (uuid.test(String(details.replay_attempt_id)) && Number.isInteger(details.replay_attempt_number) && Number(details.replay_attempt_number) >= 1 && Number(details.replay_attempt_number) <= 1000) {
        flow.attempt_id = String(details.replay_attempt_id); flow.attempt_number = Number(details.replay_attempt_number); persistContext(); emit("attempt_started");
      } else beginAttempt();
    }
    if (name === "outbound_requested" && !flow.attempt_id) beginAttempt();
    if (name === "chat_usable") reportVisual();
    if (details.account_kind === "new" || details.account_kind === "existing") { flow.account_kind = details.account_kind; persistContext(); }
    const provider = details.provider || config.targetProvider;
    const skin = details.skin || config.skinCode;
    const once = !["cta_clicked", "entry_retry", "entry_error", "visibility_hidden", "resumed", "telemetry_loss",
      "wa_cta_tapped", "wa_form_opened", "wa_form_submitted", "wa_form_skipped", "wa_form_invalid"].includes(name);
    const attemptScoped = details.flow_scoped !== true && !whatsappStages.includes(name) && !(name === 'stage_timing' && String(details.phase).startsWith('landing_')) && !["navigation_started", "telemetry_loss", "page_visible", "form_visible", "cta_available", "name_focus", "name_started", "name_valid", "skin_selected"].includes(name);
    const navId = uuid.test(String(details.navigation_id)) ? String(details.navigation_id) : navigation.id;
    const component = ["landing", "gateway", "chat"].includes(String(details.component)) ? String(details.component) : suppliedContext ? "gateway" : "landing";
    const occurred = Number.isSafeInteger(details.occurred_at_ms) && Number(details.occurred_at_ms) <= Date.now() ? Number(details.occurred_at_ms) : Date.now();
    const stageKey = navId + ":" + component + ":" + String(details.request_id || "") + ":" + name + ":" + String(provider || "") + ":" + String(skin || "") + ":" + (attemptScoped ? flow.attempt_id || "" : "") + ":" + String(details.phase || "") + ":" + String(details.resource_key || "");
    if (once && seen.has(stageKey)) return;
    seen.add(stageKey); count += 1;
    const event: Record<string, unknown> = {
      ...provenance(flow),
      id: uuid.test(String(details.event_id)) ? details.event_id : id(), name, elapsed_ms: Math.max(0, Math.min(86400000, Number.isSafeInteger(details.elapsed_ms) ? Number(details.elapsed_ms) : occurred - flow.started_at)),
      navigation_id: navId, component,
    };
    const navStart = navigationStarts.get(navId);
    if (Number.isSafeInteger(details.navigation_elapsed_ms) && Number(details.navigation_elapsed_ms) >= 0 && Number(details.navigation_elapsed_ms) <= 86400000) event.navigation_elapsed_ms = details.navigation_elapsed_ms;
    else if (navStart !== undefined) event.navigation_elapsed_ms = Math.max(0, Math.min(86400000, occurred - navStart));
    const componentRelease = details.component_release || (component === "landing" ? flow.release : component === "gateway" ? config.componentRelease : undefined);
    if (typeof componentRelease === "string" && /^[0-9a-f]{7,40}$/.test(componentRelease)) event.component_release = componentRelease;
    if (uuid.test(String(details.request_id))) event.request_id = details.request_id;
    for (const [field, values] of Object.entries({ phone_readiness: ["ready", "pending", "failed", "unknown"], phone_outcome: ["ready", "empty", "http_error", "network_error", "invalid_response", "legacy_unknown", "unconfigured", "timeout"], wallet_outcome: ["available", "not_applicable", "unavailable", "error"], loss_reason: ["overflow", "invalid_batch", "context_mismatch", "rate_limited", "collector_rejected", "delivery_failed"] })) {
      if (values.includes(String(details[field]))) event[field] = details[field];
    }
    if (Number.isInteger(details.loss_count) && Number(details.loss_count) >= 1 && Number(details.loss_count) <= 10000) event.loss_count = details.loss_count;
    if (name === "wallet_result" && !event.wallet_outcome || name === "telemetry_loss" && (!event.loss_reason || !event.loss_count)) return;
    if (attemptScoped && flow.attempt_id && uuid.test(flow.attempt_id)) { event.attempt_id = flow.attempt_id; event.attempt_number = flow.attempt_number; }
    if (flow.account_kind) event.account_kind = flow.account_kind;
    if (name === "stage_timing") event.phase = details.phase;
    if (providers.includes(String(provider))) event.provider = provider;
    if (skins.includes(String(skin))) event.skin = skin;
    if (name === "entry_error") event.error_code = errors.includes(String(details.error_code)) ? details.error_code : "unknown";
    if (["entry_error", "entry_retry"].includes(name) && stages.includes(String(details.error_stage))) event.error_stage = details.error_stage;
    if (Number.isSafeInteger(details.duration_ms) && Number(details.duration_ms) >= 0 && Number(details.duration_ms) <= 86400000) event.duration_ms = details.duration_ms;
    if (Number.isInteger(details.status) && Number(details.status) >= 100 && Number(details.status) <= 599) event.status = details.status;
    queue.push(event); if (queue.length > 80) { const removed = queue.splice(0, queue.length - 80); loss("overflow", removed.filter(e => e.name !== "telemetry_loss").length); } saveQueue();
    if (!timer) timer = setTimeout(() => flush(), 500);
  }
  function timings(header: string | null, details: Record<string, unknown> = {}) {
    if (!header || header.length > 2048) return;
    const account = /(?:^|,\s*)t7-account;dur=[0-9]+;desc="(created|recovered)"/.exec(header);
    if (account) { flow.account_kind = account[1] === "created" ? "new" : "existing"; persistContext(); emit("casino_account_ready"); }
    const map: Record<string, string> = { "phone-owner": "phone_owner", "phone-plan": "phone_plan", "phone-cache": "phone_cache", "phone-select": "phone_select", "phone-total": "phone_total", "t7-destination-scope": "destination_scope", "t7-destination-resolve": "destination_resolve", "t7-destination-fallback": "destination_fallback", "t7-destination-total": "destination_total", "t7-identity-bootstrap": "identity_bootstrap", "t7-context": "builder_context", "t7-identity": "atrio_identity", "t7-account": "casino_account",
      "t7-link": "atrio_link", "t7-handoff": "gateway_handoff", "t7-finalize": "entry_finalize", "t7-total": "entry_total",
      "atrio_database_lookup": "account_lookup", "atrio_provider_create": "provider_create", "atrio_provider_verify": "provider_verify", "atrio_local_finalize": "account_finalize" };
    for (const phase of provisionDetails) map["atrio_" + phase] = phase;
    for (const part of header.split(",")) {
      const match = /^\s*([a-z0-9_-]+);dur=([0-9]+)(?:;desc="(?:created|recovered)")?\s*$/.exec(part);
      if (match && map[match[1]]) emit("stage_timing", { ...details, phase: map[match[1]], duration_ms: Number(match[2]) });
    }
  }
  function navigationTiming() {
    if (restored) return;
    try {
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!navigation || !navigation.responseEnd) return;
      const prefix = !suppliedContext ? "landing_" : config.navigationKind === "preparation" ? "preparation_" : "gateway_";
      for (const [phase, start, end] of [
        ["dns", navigation.domainLookupStart, navigation.domainLookupEnd], ["connect", navigation.connectStart, navigation.connectEnd],
        ["tls", navigation.secureConnectionStart, navigation.secureConnectionStart > 0 ? navigation.connectEnd : 0],
        ["ttfb", navigation.requestStart, navigation.responseStart], ["download", navigation.responseStart, navigation.responseEnd],
        ["navigation", navigation.startTime, navigation.responseEnd],
        ["dom", navigation.startTime, navigation.domContentLoadedEventEnd],
        ["load", navigation.startTime, navigation.loadEventEnd],
      ] as Array<[string, number, number]>) {
        if (Number.isFinite(start) && Number.isFinite(end) && end >= start && (!['dom', 'load'].includes(phase) || end > 0) && (phase !== "tls" || start > 0))
          emit("stage_timing", { phase: prefix + phase, duration_ms: Math.round(end - start) });
      }
    } catch { /* Unsupported/restricted performance APIs do not affect entry. */ }
  }
  // Only closed phase names and durations leave the browser, never resource URLs,
  // names, credentials or DOM contents. Buffered entries include work before hydration.
  const prefix = !suppliedContext ? "landing_" : config.navigationKind === "preparation" ? "preparation_" : "gateway_";
  const observers: PerformanceObserver[] = [];
  let lcp: number | undefined, blocked = 0, observesLongTasks = false;
  const metric = (phase: string, value: number, details: Record<string, unknown> = {}) => {
    if (active && Number.isFinite(value) && value >= 0 && value <= 86400000) emit('stage_timing', { ...details, phase, duration_ms: Math.round(value) });
  };
  function reportVisual() {
    if (typeof lcp === 'number') metric(prefix + 'lcp', lcp);
    if (observesLongTasks) metric(prefix + 'blocked', blocked);
  }
  function observe(type: string, callback: (entries: PerformanceEntry[]) => void) {
    try {
      if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes(type)) return false;
      const observer = new PerformanceObserver(list => { if (active) callback(list.getEntries()); });
      observer.observe({ type, buffered: true }); observers.push(observer); return true;
    } catch { return false; }
  }
  function resourceTimings(entries: PerformanceEntry[]) {
    const paths: Record<string, string> = {
      '/api/client-identity/bootstrap': 'identity_request', '/api/template7/destination': 'destination_request',
      '/api/template7/start': 'account_request', '/api/template7/prepare': 'prepare_request',
      '/api/preparations/complete': 'account_request', '/start': 'login_request',
      '/api/session/recover': 'session_request', '/api/internal-chat/session': 'chat_session_request',
    };
    for (const entry of entries) {
      try {
        const url = new URL(entry.name, location.origin);
        if (url.origin !== location.origin || !paths[url.pathname]) continue;
        // Attribute late buffered records to their real attempt only; pre-CTA warmup
        // remains flow scoped. Resource URLs are discarded here.
        const resource = entry as PerformanceResourceTiming;
        if (resource.responseEnd > 0 && performance.timeOrigin + resource.startTime >= navigation.started_at) metric(paths[url.pathname], resource.responseEnd - resource.startTime, {
          resource_key: resource.startTime,
          elapsed_ms: Math.max(0, Math.round(performance.timeOrigin + resource.responseEnd - flow.started_at)),
          flow_scoped: !suppliedContext && (!attemptStartedAt || resource.startTime < attemptStartedAt),
        });
      } catch { /* Unsupported resource records are omitted. */ }
    }
  }
  const api = { flowId: flow.flow_id, beginAttempt, emit, flush, timings, adopt, peekContext: () => ({ ...flow, navigation_id: navigation.id }), context: () => { if (!flow.attempt_id) beginAttempt(); return { ...flow, navigation_id: navigation.id }; }, stop: () => { active = false; if (timer) clearTimeout(timer); observers.forEach(observer => observer.disconnect()); } };
  browser.__entryFunnel = api;
  emit("navigation_started", { flow_scoped: true });
  if (!suppliedContext) {
    if (Array.isArray(early?.events)) early.events.slice(0, 12).forEach(event => {
      if (["page_visible", "form_visible", "name_focus", "name_started", "name_valid", "cta_clicked", "entry_error", ...whatsappStages].includes(event.name) &&
        Number.isSafeInteger(event.at) && event.at >= flow.started_at && event.at <= Date.now()) emit(event.name, { occurred_at_ms: event.at, replay_attempt_id: event.attempt_id, replay_attempt_number: event.attempt_number, navigation_id: event.navigation_id, navigation_elapsed_ms: Number.isSafeInteger(event.navigation_started_at) ? Math.max(0, event.at - Number(event.navigation_started_at)) : undefined, elapsed_ms: event.at - flow.started_at, event_id: event.id, error_code: event.error_code });
    });
    early?.timings?.slice(0, 8).forEach(header => timings(header));
    delete browser.__ENTRY_FUNNEL_EARLY__;
  }
  // Gateway renderers emit their own milestones and do not install landing observers.
  if (!suppliedContext) {
    const visibleForm = () => {
      if (document.visibilityState === "hidden") return;
      emit("page_visible");
      const form = document.querySelector("[data-template7-form], [data-entry-funnel-form]");
      if (form && form.getClientRects().length) emit("form_visible");
      const cta = document.querySelector<HTMLButtonElement>("[data-public-landing-cta], [data-entry-funnel-cta]");
      if (cta && !cta.disabled && cta.getAttribute("aria-disabled") !== "true" && cta.getClientRects().length &&
        getComputedStyle(cta).visibility !== "hidden" && Number(getComputedStyle(cta).opacity) > 0) emit("cta_available");
    };
    document.addEventListener("focusin", event => {
      if ((event.target as Element)?.matches?.("[data-template7-name], [data-entry-funnel-name]")) { visibleForm(); emit("name_focus"); }
    });
    document.addEventListener("input", event => {
      const target = event.target as HTMLInputElement;
      if (!target?.matches?.("[data-template7-name], [data-entry-funnel-name]")) return;
      if (target.value.length > 0) emit("name_started");
      if (target.value.trim() && target.checkValidity()) emit("name_valid");
    });
    const begin = () => {
      requestAnimationFrame(visibleForm);
      const observer = new MutationObserver(visibleForm);
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "class", "disabled", "aria-disabled", "style"] });
      setTimeout(() => observer.disconnect(), 120000);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin, { once: true });
    else begin();
    if (Number(template) <= 6 || Number(template) === 10) document.addEventListener("click", event => {
      const cta = (event.target as Element)?.closest?.<HTMLButtonElement>("[data-public-landing-cta], [data-entry-funnel-cta]");
      if (cta && !cta.disabled && cta.getAttribute("aria-disabled") !== "true") emit("cta_clicked");
    }, { capture: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { reportVisual(); emit("visibility_hidden"); flush(true); }
    else { emit("resumed"); if (!suppliedContext) emit("page_visible"); flush(); }
  });
  window.addEventListener("pagehide", () => { reportVisual(); flush(true); });
  window.addEventListener("pageshow", event => { if (event.persisted) { restored = true; navigation = newNavigation(true); count = 0; seen.clear(); recordedLosses.clear(); lcp = undefined; blocked = 0; emit("navigation_started", { flow_scoped: true }); emit("resumed"); flush(); } });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", navigationTiming, { once: true });
  else navigationTiming();
  window.addEventListener('load', () => setTimeout(navigationTiming, 0), { once: true });
  try { metric(prefix + 'runtime', performance.now()); } catch { /* optional performance API */ }
  observe('paint', entries => { for (const entry of entries) if (entry.name === 'first-contentful-paint') metric(prefix + 'fcp', entry.startTime); });
  observe('largest-contentful-paint', entries => { for (const entry of entries) lcp = entry.startTime; });
  observesLongTasks = observe('longtask', entries => { for (const entry of entries) blocked += Math.max(0, entry.duration - 50); });
  try { resourceTimings(performance.getEntriesByType('resource')); } catch { /* optional */ }
  observe('resource', resourceTimings);
  // Diagnostics end after two minutes. A late pagehide may still flush the bounded queue.
  setTimeout(() => { reportVisual(); observers.forEach(observer => observer.disconnect()); }, 120000);
  return api;
}

export function buildEntryFunnelFactoryScript() {
  // tsx/esbuild development builds can annotate nested names. Keep that helper local and harmless.
  return "(function(){var __name=function(fn){return fn;};return (" + installEntryFunnel.toString() + ");})()";
}
export function buildEntryFunnelRuntimeScript() { return "try { (" + buildEntryFunnelFactoryScript() + ")(cfg); } catch (_) {}"; }
