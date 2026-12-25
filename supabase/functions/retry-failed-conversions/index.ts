import { META_CAPI_DELIVERY, metaDeliveryExpired, requiresMetaReceiptReview } from "../conversions/meta_receipt.ts";
import { claimAtrioPurchase, duePurchaseFilter, isAtrioWebPurchase } from "../conversions/atrio_purchase_delivery.ts";
import { postMetaCapi } from "../conversions/meta_capi_transport.ts";
import { retryWhatsappCapi } from "../conversions/whatsapp_meta_capi_delivery.ts";
import { metaTransportLog, type MetaTransportLogFields } from "../conversions/meta_transport_log.ts";
import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildBusinessMessagingUserData,
  buildMetaBusinessMessagingPurchaseRequest,
  buildMetaBusinessMessagingRequest,
  buildMetaRequest,
  type ConversionRow,
  type ConversionsConfig,
  findFirstPurchaseEventTime,
  purchasePlayerNames,
  purchaseHistoryQuery,
  normalizeCtwaClid,
  normalizeCurrencyCode,
  normalizePurchaseAmount,
  preparePurchaseCustomDataForMeta,
  resolvePurchaseCapiDecision,
  resolveLandingPurchaseMinimum,
  resolvePurchaseCapiRoute,
  resolveRepeatPurchaseCapiWindowDecision,
  repeatWindowRejection,
  resolvePurchaseRetryIdentity,
  shouldSkipCapiForNonMetaOrigin,
} from "../conversions/shared.ts";
import {
  resolvePurchasePixelAttribution,
} from "../conversions/pixel_attribution.ts";
import { workspaceCapiEnabled, WORKSPACE_CAPI_DISABLED_STATUS } from "../conversions/workspace_capi.ts";
import { resolvePurchaseEventSourceUrl, sourceUrlFromPayload } from "../conversions/purchase_source_url.ts";
import { landingCtaCapiEnabled, capiEventStorage, frozenLandingCtaEvent } from "../conversions/landing_cta_event.ts";
import { scopedLandingPurchaseOptions } from "../_shared/landing-meta-matrix.ts";
import { hasActivePurchaseIngestEvent } from "../conversions/purchase_ingest.ts";
import { pbadminReplayTenantHeader } from "../conversions/commercial_context.ts";
import { logRetryQueueSelectionFailure } from "./queue_diagnostics.ts";
import { metaOriginPatch } from "../conversions/meta_origin.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};
const BACKFILL_WINDOW_BEFORE_SECONDS = 90;
const BACKFILL_WINDOW_AFTER_SECONDS = 30;
const DUPLICATE_LEAD_LOG_BACKFILL_LIMIT = 75;
const META_CAPI_MAX_EVENT_AGE_SECONDS = META_CAPI_DELIVERY.standardTtlSeconds;
const MAX_CONTACT_LEAD_CAPI_RETRIES = META_CAPI_DELIVERY.leadRetries;
const MIN_CONTACT_LEAD_RETRY_INTERVAL_MS = META_CAPI_DELIVERY.leadRetryMs;
const PURCHASE_CAPI_RETRYABLE_STATUSES = ["", "error"];
const CONTACT_LEAD_CAPI_RETRY_SELECT = `
  id, landing_id, user_id, landing_name,
  phone, email, fn, ln, ct, st, zip, country,
  fbp, fbc, from_meta_ads, meta_origin_evidence, source_platform, ctwa_clid, pixel_id, dataset_id,
  meta_pixel_id, pixel_attribution_source, pixel_attribution_conversion_id,
  assigned_gerencia_id, lead_gerencia_id, registration_gerencia_id, purchase_gerencia_id, atrio_id, atrio_players_id,
  contact_event_id, contact_event_time, contact_payload_raw,
  lead_event_id, lead_event_time, lead_payload_raw,
  purchase_event_id, purchase_event_time, purchase_payload_raw,
  client_ip, agent_user, device_type, event_source_url,
  estado, valor, currency,
  contact_status_capi, lead_status_capi, registration_status_capi, purchase_status_capi,
  observaciones,
  external_id, utm_campaign, telefono_asignado, promo_code,
  geo_city, geo_region, geo_country,
  contact_capi_retry_count, lead_capi_retry_count,
  contact_capi_last_retry_at, lead_capi_last_retry_at
`.replace(/\s+/g, " ").trim();

/**
 * Cron de reintentos: busca purchases con status != 'enviado' y reintenta el envío a Meta CAPI.
 * Invocado por pg_cron o manualmente.
 *
 * POST /functions/v1/retry-failed-conversions
 * Body: { "cron_secret": "..." }
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Solo POST" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let whatsappRetry: Promise<void> | undefined;
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Config incompleta" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Validate cron secret
    const body = await req.json().catch(() => ({})) as { cron_secret?: string };
    const cronSecret = body.cron_secret ?? "";
    const envSecret = Deno.env.get("CRON_SECRET") ?? "";

    if (!cronSecret || cronSecret !== envSecret) {
      // Also check DB secret
      const dbCheck = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: row } = await dbCheck
        .from("cron_config")
        .select("value")
        .eq("key", "sync_phones_cron_secret")
        .maybeSingle();
      const dbSecret = row?.value ?? "";
      if (!cronSecret || cronSecret !== dbSecret) {
        return new Response(JSON.stringify({ error: "No autorizado" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const db = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    whatsappRetry = retryWhatsappCapi(db).catch(() => {
      // This queue can be unavailable during rollout without failing legacy retries.
      console.error("[retry-failed-conversions] WhatsApp CAPI queue unavailable");
    });

    const { data: contactRetryRowsData, error: contactRetryError } = await db
      .from("conversions")
      .select(CONTACT_LEAD_CAPI_RETRY_SELECT)
      .eq("contact_capi_retryable", true)
      .or("contact_status_capi.eq.error,lead_status_capi.eq.error,registration_status_capi.eq.error")
      .lt("contact_capi_retry_count", MAX_CONTACT_LEAD_CAPI_RETRIES)
      .order("created_at", { ascending: true })
      .limit(100);

    if (contactRetryError) {
      logRetryQueueSelectionFailure("contact_selection", contactRetryError);
      return new Response(
        JSON.stringify({ error: "Error al buscar Contact CAPI retry" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { data: leadRetryRowsData, error: leadRetryError } = await db
      .from("conversions")
      .select(CONTACT_LEAD_CAPI_RETRY_SELECT)
      .eq("lead_capi_retryable", true)
      .eq("lead_status_capi", "error")
      .lt("lead_capi_retry_count", MAX_CONTACT_LEAD_CAPI_RETRIES)
      .order("created_at", { ascending: true })
      .limit(100);

    if (leadRetryError) {
      logRetryQueueSelectionFailure("lead_selection", leadRetryError);
      return new Response(
        JSON.stringify({ error: "Error al buscar Lead CAPI retry" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const contactRetryRows =
      (contactRetryRowsData ?? []) as unknown as CapiRetryRow[];
    const leadRetryRows =
      (leadRetryRowsData ?? []) as unknown as CapiRetryRow[];

    // Find purchases that need retry
    const { data: rows, error } = await db
      .from("conversions")
      .select(
        "id, created_at, landing_id, landing_name, user_id, phone, source_platform, ctwa_clid, pixel_id, dataset_id, meta_pixel_id, pixel_attribution_source, pixel_attribution_conversion_id, purchase_attribution_conversion_id, contact_event_id, contact_event_time, contact_payload_raw, landing_meta_matrix, lead_event_time, lead_payload_raw, purchase_payload_raw, promo_code, purchase_event_id, purchase_event_time, atrio_purchase_capi_claims, atrio_purchase_capi_due_at, repeat_anchor_due_at, purchase_type, purchase_capi_route, purchase_capi_route_reason, valor, currency, event_source_url, email, fn, ln, ct, st, zip, country, fbp, fbc, from_meta_ads, meta_origin_evidence, assigned_gerencia_id, lead_gerencia_id, registration_gerencia_id, purchase_gerencia_id, purchase_player_username, purchase_journey_start_id, pbadmin_administration_id, pbadmin_user_id, pbadmin_attribution_conversion_id, purchase_pbadmin_administration_id, purchase_pbadmin_user_id, purchase_pbadmin_journey_id, atrio_id, atrio_client_id, atrio_players_id, lead_atrio_id, lead_atrio_players_id, registration_atrio_id, registration_atrio_players_id, purchase_atrio_id, purchase_atrio_players_id, form_fn, form_ln, client_ip, agent_user, external_id, observaciones",
      )
      .eq("estado", "purchase")
      .in("purchase_status_capi", PURCHASE_CAPI_RETRYABLE_STATUSES)
      .or(duePurchaseFilter())
      .gt("valor", 0)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) {
      logRetryQueueSelectionFailure("purchase_selection", error);
      return new Response(
        JSON.stringify({ error: "Error al buscar conversiones" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const purchaseRows = rows ?? [];

    // Group by user to get their legacy and per-pixel configs
    const userIds = [
      ...new Set([
        ...purchaseRows.map((r) => String(r.user_id)),
        ...contactRetryRows.map((r) => String(r.user_id)),
        ...leadRetryRows.map((r) => String(r.user_id)),
      ].filter(Boolean)),
    ];
    const { data: configs } = userIds.length > 0
      ? await db
        .from("conversions_config")
        .select("*")
        .in("user_id", userIds)
      : { data: [] };
    const { data: pixelConfigs } = userIds.length > 0
      ? await db
        .from("conversions_pixel_configs")
        .select(
          "user_id, pixel_id, meta_access_token, meta_currency, meta_api_version, send_contact_capi, send_lead_capi, send_complete_registration_capi, meta_ads_only_capi, send_purchase_capi, include_purchase_type_capi, send_first_purchase_capi, send_repeat_purchase_capi, repeat_purchase_capi_window_days, repeat_purchase_capi_calendar_timezone, purchase_capi_min_amount_enabled, purchase_capi_min_amount, send_geo_capi, is_default",
        )
        .in("user_id", userIds)
      : { data: [] };
    const { data: chatraceConfigs } = userIds.length > 0
      ? await db
        .from("chatrace_client_configs")
        .select(
          "user_id, active, send_meta_capi_events, send_business_messaging_purchase_capi, whatsapp_business_account_id, meta_messaging_dataset_id, meta_messaging_access_token",
        )
        .in("user_id", userIds)
      : { data: [] };
    const { data: whatsappCloudApiConfigs } = userIds.length > 0
      ? await db
        .from("whatsapp_cloud_api_configs")
        .select(
          "user_id, active, phone_number_id, whatsapp_business_account_id, meta_messaging_dataset_id, enrich_business_messaging_user_data, send_business_messaging_purchase_type_capi, meta_access_token, meta_api_version",
        )
        .in("user_id", userIds)
      : { data: [] };

    const configMap = new Map<string, Record<string, unknown>>();
    for (const c of configs ?? []) {
      configMap.set(c.user_id, c);
    }
    const pixelConfigMap = new Map<string, Array<Record<string, unknown>>>();
    for (const pc of pixelConfigs ?? []) {
      const list = pixelConfigMap.get(String(pc.user_id)) ?? [];
      list.push(pc as Record<string, unknown>);
      pixelConfigMap.set(String(pc.user_id), list);
    }
    const chatraceMetaCapiMap = new Map<string, boolean>();
    const chatraceConfigMap = new Map<string, Record<string, unknown>>();
    for (const cc of chatraceConfigs ?? []) {
      chatraceMetaCapiMap.set(
        String(cc.user_id),
        cc.active !== false && cc.send_meta_capi_events !== false,
      );
      chatraceConfigMap.set(String(cc.user_id), cc as Record<string, unknown>);
    }
    const whatsappCloudApiConfigMap = new Map<
      string,
      Array<Record<string, unknown>>
    >();
    for (const wc of whatsappCloudApiConfigs ?? []) {
      const list = whatsappCloudApiConfigMap.get(String(wc.user_id)) ?? [];
      list.push(wc as Record<string, unknown>);
      whatsappCloudApiConfigMap.set(String(wc.user_id), list);
    }

    const contactLeadRetryStats = await retryContactLeadCapiEvents(
      db,
      contactRetryRows,
      leadRetryRows,
      configMap,
      pixelConfigMap,
      chatraceMetaCapiMap,
      whatsappCloudApiConfigMap,
    );

    let retried = 0;
    let succeeded = 0;

    for (const row of purchaseRows) {
      // An ingestion worker can have persisted the row before its Meta request
      // finishes. Its leased job owns this attempt; check failures fail closed.
      if (await hasActivePurchaseIngestEvent(db, String(row.user_id), String(row.purchase_event_id ?? ""))) continue;
      if (!await purchaseRetryStillPending(db, row)) continue;
      const webPurchase = isAtrioWebPurchase(row);
      // Two cron workers can finish preparing the same candidate. Once a
      // worker claims it, stale preparation must not overwrite its outcome.
      const updateCandidate = (fields: Record<string, unknown>) => {
        const update = db.from("conversions").update({
          ...(row.repeat_anchor_due_at && fields.purchase_status_capi ? { repeat_anchor_due_at: null } : {}),
          ...fields,
        }).eq("id", row.id);
        if (!webPurchase && !row.repeat_anchor_due_at && !("repeat_anchor_due_at" in fields)) return update;
        const pending = update.eq("user_id", row.user_id)
          .in("purchase_status_capi", PURCHASE_CAPI_RETRYABLE_STATUSES);
        if (row.repeat_anchor_due_at == null) pending.is("repeat_anchor_due_at", null);
        else pending.eq("repeat_anchor_due_at", row.repeat_anchor_due_at);
        return row.atrio_purchase_capi_claims == null ? pending.is("atrio_purchase_capi_claims", null)
          : pending.eq("atrio_purchase_capi_claims", row.atrio_purchase_capi_claims)
            .lte("atrio_purchase_capi_due_at", new Date().toISOString());
      };
      // Close an expired lookup even if the pixel configuration is no longer available.
      if (row.repeat_anchor_due_at) {
        const expiry = repeatWindowRejection("missing_event_time", row);
        if (expiry.definitive) {
          await updateCandidate({
            purchase_status_capi: expiry.status,
            observaciones: appendObs(row.observaciones ?? "", expiry.note),
          });
          continue;
        }
      }
      if (webPurchase && row.purchase_event_time && metaDeliveryExpired("Purchase", Number(row.purchase_event_time))) {
        await updateCandidate({ purchase_status_capi: "skipped_old_event_time" });
        continue;
      }
      const cfg = configMap.get(row.user_id);
      if (!cfg) continue;
      if (!workspaceCapiEnabled(cfg, row.currency)) {
        await updateCandidate({ purchase_status_capi: WORKSPACE_CAPI_DISABLED_STATUS });
        await writeConversionLog(db, row.user_id, row.id, "INFO", "Meta CAPI retry Purchase omitido",
          JSON.stringify({ reason: "workspace_capi_disabled", workspace: row.currency }), "", "");
        continue;
      }
      if (isChatraceMetaCapiDisabled(row, chatraceMetaCapiMap)) {
        const obs = appendObs(
          row.observaciones ?? "",
          "PURCHASE CAPI OMITIDO CHATRACE DESACTIVADO",
        );
        await updateCandidate({
          purchase_status_capi: "skipped_chatrace_capi_disabled",
          observaciones: obs,
        });
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "INFO",
          "Meta CAPI retry Purchase omitido por config Chatrace",
          JSON.stringify({ source_platform: row.source_platform ?? "" }),
          "",
          "",
        );
        continue;
      }

      if ((row.meta_origin_evidence as {version?:number} | undefined)?.version !== 1) {
        const origin = metaOriginPatch({},row);
        const {error} = await updateCandidate(origin);
        if (error) throw error;
        Object.assign(row,origin);
      }
      const userPixelConfigs = pixelConfigMap.get(String(row.user_id)) ?? [];
      const chatraceCfg = chatraceConfigMap.get(String(row.user_id)) ?? null;
      const whatsappCloudApiCfg = resolveWhatsappCloudApiRetryConfig(
        row,
        whatsappCloudApiConfigMap,
      );
      const ctwaClid = normalizeCtwaClid(row.ctwa_clid);
      const sourcePlatform = normalizeText(row.source_platform).toLowerCase();
      const isWhatsappCloudApi = sourcePlatform === "whatsapp_cloud_api";
      let purchaseCapiRoute =
        row.purchase_capi_route === "business_messaging" ||
          row.purchase_capi_route === "website"
          ? row.purchase_capi_route
          : "";
      let purchaseCapiRouteReason = normalizeText(
        row.purchase_capi_route_reason,
      );

      const businessMessagingDatasetId = isWhatsappCloudApi
        ? normalizeText(whatsappCloudApiCfg?.meta_messaging_dataset_id)
        : normalizeText(chatraceCfg?.meta_messaging_dataset_id);
      const businessMessagingAccessToken = isWhatsappCloudApi
        ? normalizeText(whatsappCloudApiCfg?.meta_access_token)
        : normalizeText(chatraceCfg?.meta_messaging_access_token);
      const businessMessagingApiVersion = isWhatsappCloudApi
        ? normalizeText(whatsappCloudApiCfg?.meta_api_version) ||
          normalizeText(cfg.meta_api_version) ||
          "v26.0"
        : normalizeText(cfg.meta_api_version) || "v26.0";
      const businessMessagingWabaId = isWhatsappCloudApi
        ? normalizeText(whatsappCloudApiCfg?.whatsapp_business_account_id)
        : normalizeText(chatraceCfg?.whatsapp_business_account_id);
      const businessMessagingEnabled = isWhatsappCloudApi
        ? true
        : chatraceCfg?.send_business_messaging_purchase_capi === true;
      const businessMessagingConfigured = Boolean(
        businessMessagingWabaId &&
          businessMessagingDatasetId &&
          businessMessagingAccessToken,
      );

      const shouldReevaluateLegacyWhatsappCloudApiRoute = isWhatsappCloudApi &&
        purchaseCapiRoute === "website" &&
        Boolean(ctwaClid) &&
        (
          !purchaseCapiRouteReason ||
          purchaseCapiRouteReason === "source_not_chatrace" ||
          purchaseCapiRouteReason === "source_not_click_to_whatsapp"
        );

      if (!purchaseCapiRoute || shouldReevaluateLegacyWhatsappCloudApiRoute) {
        const decision = resolvePurchaseCapiRoute({
          source_platform: row.source_platform,
          business_messaging_enabled: businessMessagingEnabled,
          business_messaging_configured: businessMessagingConfigured,
          ctwa_clid: ctwaClid,
        });
        purchaseCapiRoute = decision.route;
        purchaseCapiRouteReason = decision.reason;
        await updateCandidate({
          purchase_capi_route: purchaseCapiRoute,
          purchase_capi_route_reason: purchaseCapiRouteReason,
          ...(purchaseCapiRoute === "business_messaging" &&
              businessMessagingDatasetId
            ? { dataset_id: businessMessagingDatasetId }
            : {}),
        });
      }
      const useBusinessMessaging = purchaseCapiRoute === "business_messaging";
      if (isWhatsappCloudApi && !useBusinessMessaging) {
        const reason = purchaseCapiRouteReason || "unknown";
        const skippedMsg = reason === "missing_ctwa_clid"
          ? "PURCHASE CAPI OMITIDO SIN CTWA_CLID"
          : "ERROR PURCHASE NO CONFIG";
        await updateCandidate({
          purchase_status_capi: reason === "missing_ctwa_clid"
            ? "skipped_missing_ctwa_clid"
            : "error",
          observaciones: appendObs(row.observaciones ?? "", skippedMsg),
        });
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          reason === "missing_ctwa_clid" ? "WARN" : "ERROR",
          "Meta CAPI retry Purchase WhatsApp Cloud API sin ruta Business Messaging",
          JSON.stringify({
            reason,
            has_ctwa_clid: Boolean(ctwaClid),
            has_waba: Boolean(businessMessagingWabaId),
            has_destination: Boolean(businessMessagingDatasetId),
            has_token: Boolean(businessMessagingAccessToken),
          }),
          "",
          "",
        );
        continue;
      }

      if (!useBusinessMessaging) {
        const attribution = await resolvePurchasePixelAttribution(db, {
          userId: String(row.user_id),
          currentRow: row,
          usePurchaseSender: true,
          eventTime: Number(row.purchase_event_time) > 0
            ? Number(row.purchase_event_time)
            : Math.floor(Date.parse(String(row.created_at)) / 1000),
          promoCode: row.promo_code,
          landingId: row.landing_id,
          configuredPixelIds: [
            cfg.pixel_id,
            ...userPixelConfigs.map((pixel) => pixel.pixel_id),
          ],
        });

        if (!attribution) {
          const obs = appendObs(
            row.observaciones ?? "",
            "PURCHASE CAPI OMITIDO SIN PIXEL CONFIABLE",
          );
          await updateCandidate({
            purchase_status_capi: "skipped_no_trusted_pixel",
            observaciones: obs,
          });
          await writeConversionLog(
            db,
            row.user_id,
            row.id,
            "WARN",
            "Meta CAPI retry Purchase omitido sin pixel confiable",
            JSON.stringify({
              promo_code: row.promo_code ?? "",
              landing_id: row.landing_id ?? "",
              configured_pixel_count: new Set([
                normalizeText(cfg.pixel_id),
                ...userPixelConfigs.map((pixel) =>
                  normalizeText(pixel.pixel_id)
                ),
              ].filter(Boolean)).size,
            }),
            "",
            "",
          );
          continue;
        }

        row.pixel_id = attribution.pixelId;
        row.meta_pixel_id = attribution.pixelId;
        row.pixel_attribution_source = attribution.source;
        row.pixel_attribution_conversion_id = attribution.sourceConversionId;
        await updateCandidate({
          pixel_id: attribution.pixelId,
          meta_pixel_id: attribution.pixelId,
          pixel_attribution_source: attribution.source,
          pixel_attribution_conversion_id: attribution.sourceConversionId,
        });
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "INFO",
          "Pixel Purchase resuelto para retry",
          JSON.stringify({
            pixel_id: attribution.pixelId,
            source: attribution.source,
            source_conversion_id: attribution.sourceConversionId,
            promo_code: row.promo_code ?? "",
          }),
          "",
          "",
        );
      }

      const rowPixel = String(row.pixel_id ?? "").trim();
      const matchedPixelCfg = rowPixel
        ? userPixelConfigs.find((pc) =>
          String(pc.pixel_id ?? "").trim() === rowPixel
        )
        : null;
      const defaultPixelCfg = userPixelConfigs.find((pc) =>
        Boolean(pc.is_default)
      );
      const selected = useBusinessMessaging
        ? matchedPixelCfg ?? defaultPixelCfg ?? null
        : matchedPixelCfg ?? null;
      const pixelId = selected
        ? String(selected.pixel_id ?? "")
        : String(cfg.pixel_id ?? "");
      const configuredCurrency = selected
        ? String(selected.meta_currency ?? "ARS")
        : String(cfg.meta_currency ?? "ARS");
      const currency = normalizeCurrencyCode(row.currency, configuredCurrency);
      const landingPurchase = !useBusinessMessaging && rowPixel === normalizeText(pixelId)
        ? scopedLandingPurchaseOptions(row, rowPixel) : undefined;
      const { decision: minimumDecision, currencyChange } = resolveLandingPurchaseMinimum(
        selected
          ? {
            meta_currency: String(selected.meta_currency ?? "ARS"),
            purchase_capi_min_amount_enabled:
              selected.purchase_capi_min_amount_enabled === true,
            purchase_capi_min_amount: Number(
              selected.purchase_capi_min_amount ?? 0,
            ),
          }
          : {
            meta_currency: String(cfg.meta_currency ?? "ARS"),
            purchase_capi_min_amount_enabled:
              cfg.purchase_capi_min_amount_enabled === true,
            purchase_capi_min_amounts:
              cfg.purchase_capi_min_amounts as Record<string, number>,
          },
        landingPurchase,
        row.valor,
        currency,
      );
      if (currencyChange) {
        await writeConversionLog(db, row.user_id, row.id, "WARN",
          "Meta CAPI retry Purchase usa el mínimo del píxel por cambio de moneda",
          JSON.stringify({ pixel_id: pixelId, ...currencyChange }), "", "");
      }
      if (!minimumDecision.enabled) {
        const skippedMsg = "PURCHASE CAPI OMITIDO POR MONTO MINIMO";
        await updateCandidate({
          purchase_status_capi: "skipped_purchase_below_min_amount",
          observaciones: appendObs(row.observaciones ?? "", skippedMsg),
        });
        await writeConversionLog(db, row.user_id, row.id, "INFO",
          "Meta CAPI retry Purchase omitido por monto minimo",
          JSON.stringify({
            pixel_id: selected?.pixel_id ?? cfg.pixel_id,
            amount: minimumDecision.amount,
            currency: minimumDecision.currency,
            threshold: minimumDecision.threshold,
            reason: minimumDecision.reason,
          }), row.purchase_payload_raw ?? "", skippedMsg);
        continue;
      }
      const metaAdsOnlyCapi = selected
        ? selected.meta_ads_only_capi === true
        : cfg.meta_ads_only_capi === true;

      if (
        shouldSkipCapiForNonMetaOrigin(
          { meta_ads_only_capi: metaAdsOnlyCapi },
          row,
        )
      ) {
        const skippedMsg = "PURCHASE CAPI OMITIDO ORIGEN NO META ADS";
        await updateCandidate({
          purchase_status_capi: "skipped_not_meta_ads",
          observaciones: appendObs(row.observaciones ?? "", skippedMsg),
        });
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "INFO",
          "Meta CAPI retry Purchase omitido por politica de origen",
          JSON.stringify({
            from_meta_ads: row.from_meta_ads === true,
            pixel_id: row.pixel_id ?? "",
            route: purchaseCapiRoute,
          }),
          "",
          "",
        );
        continue;
      }

      const accessToken = selected
        ? String(selected.meta_access_token ?? "")
        : String(cfg.meta_access_token ?? "");
      const apiVersion = selected
        ? String(selected.meta_api_version ?? "v26.0")
        : String(cfg.meta_api_version ?? "v26.0");
      let purchaseType: "first" | "repeat" | null =
        row.purchase_type === "repeat"
          ? "repeat"
          : row.purchase_type === "first"
          ? "first"
          : null;
      if (!purchaseType && row.purchase_journey_start_id === row.id) purchaseType = "first";
      if (!purchaseType) {
        let history = purchaseHistoryQuery(db, "id", row.user_id, row.phone, currency, row)
          .neq("id", row.id).lt("created_at", row.created_at);
        const paymentTime = Number(row.purchase_event_time) || Math.floor(Date.parse(row.created_at) / 1000);
        if (paymentTime > 0) {
          history = history.or(`purchase_event_time.lte.${paymentTime},and(purchase_event_time.is.null,created_at.lte.${new Date(paymentTime * 1000).toISOString()})`);
        }
        if (row.purchase_journey_start_id) {
          history = history.or(`id.eq.${row.purchase_journey_start_id},purchase_journey_start_id.eq.${row.purchase_journey_start_id}`);
        }
        const {data: previousPurchase, error: previousPurchaseError} = await history.limit(1).maybeSingle();
        if (previousPurchaseError) {
          await writeConversionLog(db, row.user_id, row.id, "ERROR",
            "No se pudo clasificar Purchase para retry",
            previousPurchaseError.message, "", "");
          continue;
        }
        purchaseType = previousPurchase ? "repeat" : "first";
      }

      const purchaseSettings = resolvePurchaseCapiSettings(
        landingPurchase ? { ...(selected ?? cfg), ...landingPurchase } : selected, cfg,
      );
      const purchaseDecision = resolvePurchaseCapiDecision(
        {
          send_purchase_capi: purchaseSettings.enabled,
          include_purchase_type_capi: useBusinessMessaging
            ? true
            : purchaseSettings.includePurchaseType,
          send_first_purchase_capi: purchaseSettings.first,
          send_repeat_purchase_capi: purchaseSettings.repeat,
        },
        purchaseType,
      );

      const windowDays = landingPurchase ? landingPurchase.repeat_purchase_capi_window_days : selected?.repeat_purchase_capi_window_days;
      const calendarTimezone = landingPurchase ? landingPurchase.repeat_purchase_capi_calendar_timezone : selected?.repeat_purchase_capi_calendar_timezone;
      const repeatWindowDays = windowDays == null ? null : Number(windowDays);
      const repeatCalendarTimezone = typeof calendarTimezone === "string" ? calendarTimezone : null;
      if (
        purchaseDecision.enabled && purchaseDecision.includePurchaseType &&
        purchaseSettings.includePurchaseType &&
        purchaseType === "repeat" && (repeatWindowDays !== null || repeatCalendarTimezone !== null)
      ) {
        let firstPurchaseEventTime: number | null = null;
        try {
          firstPurchaseEventTime = await findFirstPurchaseEventTime(
            db,
            row.user_id,
            row.phone,
            currency,
            row.id,
            row,
          );
        } catch (error) {
          await writeConversionLog(db, row.user_id, row.id, "ERROR",
            "No se pudo consultar la primera carga para Repeat CAPI",
            String(error), "", "");
          continue;
        }
        const originalEventTime = Number(row.purchase_event_time) > 0
          ? Number(row.purchase_event_time)
          : Math.floor(Date.parse(String(row.created_at ?? "")) / 1000);
        const windowDecision = resolveRepeatPurchaseCapiWindowDecision(
          repeatWindowDays,
          firstPurchaseEventTime,
          originalEventTime,
          repeatCalendarTimezone,
        );
        if (!windowDecision.enabled) {
          const rejection = repeatWindowRejection(windowDecision.reason, row);
          const { data: scheduled, error: scheduleError } = await updateCandidate({
            purchase_status_capi: rejection.status,
            repeat_anchor_due_at: rejection.retryAt ?? null,
            observaciones: appendObs(row.observaciones ?? "", rejection.note),
          }).select("id").maybeSingle();
          if (scheduleError) throw Error("Repeat Purchase schedule unavailable");
          if (scheduled?.id !== row.id) continue;
          await writeConversionLog(db, row.user_id, row.id,
            rejection.definitive ? "INFO" : "ERROR", rejection.note,
            JSON.stringify({
              pixel_id: selected?.pixel_id ?? cfg.pixel_id,
              window_days: repeatWindowDays,
              calendar_timezone: repeatCalendarTimezone,
              first_event_time: firstPurchaseEventTime,
              repeat_event_time: originalEventTime,
              retry_at: rejection.retryAt,
              reason: windowDecision.reason,
            }), "", "");
          continue;
        }
      }

      if (!purchaseDecision.enabled) {
        const masterDisabled = purchaseDecision.reason === "purchase_disabled";
        const typeLabel = purchaseType === "repeat" ? "REPEAT" : "FIRST";
        const skippedStatus = masterDisabled
          ? "skipped_purchase_capi_disabled"
          : purchaseType === "repeat"
          ? "skipped_repeat_purchase_capi_disabled"
          : "skipped_first_purchase_capi_disabled";
        const obs = appendObs(
          row.observaciones ?? "",
          masterDisabled
            ? "PURCHASE CAPI OMITIDO CONFIG DESACTIVADA"
            : `${typeLabel} PURCHASE CAPI OMITIDO CONFIG DESACTIVADA`,
        );
        await updateCandidate({
          purchase_status_capi: skippedStatus,
          observaciones: obs,
        });
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "INFO",
          "Meta CAPI retry Purchase omitido por config del pixel",
          JSON.stringify({
            pixel_id: pixelId,
            source_platform: row.source_platform ?? "",
            purchase_type: purchaseType,
            purchase_capi_mode: purchaseDecision.includePurchaseType
              ? "segmented"
              : "standard",
            reason: purchaseDecision.reason,
          }),
          "",
          "",
        );
        continue;
      }

      const missingRouteConfig = useBusinessMessaging
        ? (
          !ctwaClid ||
          !businessMessagingWabaId ||
          !businessMessagingDatasetId ||
          !businessMessagingAccessToken
        )
        : (!accessToken || !pixelId);
      if (missingRouteConfig) {
        const obs = appendObs(
          row.observaciones ?? "",
          "ERROR PURCHASE NO CONFIG",
        );
        await updateCandidate({
          purchase_status_capi: "error",
          observaciones: obs,
        });
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "ERROR",
          "Meta CAPI retry Purchase sin config de ruta",
          JSON.stringify({
            route: purchaseCapiRoute,
            reason: purchaseCapiRouteReason,
            has_ctwa_clid: Boolean(ctwaClid),
            has_waba: Boolean(businessMessagingWabaId),
            has_destination: useBusinessMessaging
              ? Boolean(businessMessagingDatasetId)
              : Boolean(pixelId),
            has_token: useBusinessMessaging
              ? Boolean(businessMessagingAccessToken)
              : Boolean(accessToken),
          }),
          "",
          "",
        );
        continue;
      }

      const normalizedAmount = normalizePurchaseAmount(row.valor);
      if (!normalizedAmount.ok) {
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "ERROR",
          "Meta CAPI retry Purchase omitido por monto invalido",
          JSON.stringify({
            reason: normalizedAmount.reason,
            amount_input_type: typeof row.valor,
          }),
          "",
          "",
        );
        continue;
      }
      const amount = normalizedAmount.value;

      const retryIdentity = resolvePurchaseRetryIdentity(
        row.purchase_event_id,
        row.purchase_event_time,
      );
      const { eventId, eventTime } = retryIdentity;

      if (retryIdentity.needsPersistence) {
        const { error: identityPersistError } = await updateCandidate({
          purchase_event_id: eventId,
          purchase_event_time: eventTime,
        });
        if (identityPersistError) {
          await writeConversionLog(
            db,
            row.user_id,
            row.id,
            "ERROR",
            "Meta CAPI retry Purchase cancelado: identidad no persistida",
            identityPersistError.message,
            "",
            "",
          );
          continue;
        }
      }

      if (isEventTimeTooOldForMetaCapi(Number(eventTime))) {
        const obs = appendObs(
          row.observaciones ?? "",
          "PURCHASE CAPI OMITIDO EVENT_TIME ANTIGUO",
        );
        await updateCandidate({
          purchase_status_capi: "skipped_old_event_time",
          purchase_event_id: eventId,
          purchase_event_time: eventTime,
          observaciones: obs,
        });
        continue;
      }

      const isRepeat = purchaseType === "repeat";

      const customData: Record<string, unknown> = {
        currency,
        value: amount,
        purchase_type: isRepeat ? "repeat" : "first",
      };
      const shouldSendBusinessMessagingPurchaseType = useBusinessMessaging &&
        isWhatsappCloudApi &&
        whatsappCloudApiCfg?.send_business_messaging_purchase_type_capi ===
          true;
      const metaCustomData = useBusinessMessaging
        ? {
          currency,
          value: amount,
          ...(shouldSendBusinessMessagingPurchaseType && purchaseType
            ? { purchase_type: purchaseType }
            : {}),
        }
        : preparePurchaseCustomDataForMeta(
          customData,
          purchaseDecision.includePurchaseType,
        );
      const conversionRow: ConversionRow = {
        landing_id: null,
        user_id: row.user_id,
        source_platform: row.source_platform ?? "",
        landing_name: "",
        phone: row.phone ?? "",
        email: row.email ?? "",
        ...purchasePlayerNames(row),
        ct: row.ct ?? "",
        st: row.st ?? "",
        zip: row.zip ?? "",
        country: row.country ?? "",
        fbp: row.fbp ?? "",
        fbc: row.fbc ?? "",
        from_meta_ads: row.from_meta_ads === true,
        pixel_id: row.pixel_id ?? "",
        contact_event_id: "",
        contact_event_time: null,
        contact_payload_raw: "",
        lead_event_id: "",
        lead_event_time: null,
        lead_payload_raw: "",
        purchase_event_id: eventId,
        purchase_event_time: eventTime,
        purchase_payload_raw: row.purchase_payload_raw ?? "",
        client_ip: row.client_ip ?? "",
        agent_user: row.agent_user ?? "",
        device_type: "",
        // Recover only for this already-selected, legitimate retry. No backfill
        // or change to the persisted event identity, time, route or policy.
        event_source_url: useBusinessMessaging ? row.event_source_url ?? ""
          : await resolvePurchaseEventSourceUrl(db, {
            userId: row.user_id,
            explicitUrl: sourceUrlFromPayload(row.purchase_payload_raw),
            matchedRow: row,
          }),
        estado: "purchase",
        valor: amount,
        currency,
        contact_status_capi: "",
        lead_status_capi: "",
        purchase_status_capi: "",
        observaciones: row.observaciones ?? "",
        external_id: row.external_id ?? "",
        utm_campaign: "",
        telefono_asignado: "",
        promo_code: "",
        geo_city: "",
        geo_region: "",
        geo_country: "",
      };

      const cfgObj: ConversionsConfig = {
        user_id: row.user_id,
        pixel_id: pixelId,
        meta_access_token: accessToken,
        meta_currency: currency,
        meta_api_version: apiVersion,
        send_contact_capi: false,
        send_lead_capi: true,
        meta_ads_only_capi: metaAdsOnlyCapi,
        send_purchase_capi: purchaseSettings.enabled,
        include_purchase_type_capi: purchaseSettings.includePurchaseType,
        send_first_purchase_capi: purchaseSettings.first,
        send_repeat_purchase_capi: purchaseSettings.repeat,
        send_geo_capi: selected
          ? selected.send_geo_capi !== false
          : cfg.send_geo_capi !== false,
        geo_use_ipapi: false,
        geo_fill_only_when_missing: false,
      };

      const businessMessagingUserData = useBusinessMessaging &&
          isWhatsappCloudApi &&
          whatsappCloudApiCfg?.enrich_business_messaging_user_data === true
        ? await buildBusinessMessagingUserData(
          conversionRow,
          cfgObj.send_geo_capi !== false,
        )
        : undefined;
      const metaReq = useBusinessMessaging
        ? buildMetaBusinessMessagingPurchaseRequest(
          {
            dataset_id: businessMessagingDatasetId,
            whatsapp_business_account_id: businessMessagingWabaId,
            meta_access_token: businessMessagingAccessToken,
            meta_api_version: businessMessagingApiVersion,
            meta_currency: currency,
          },
          ctwaClid,
          Number(eventTime),
          amount,
          businessMessagingUserData,
          shouldSendBusinessMessagingPurchaseType ? purchaseType : null,
        )
        : await buildMetaRequest(
          cfgObj,
          conversionRow,
          "Purchase",
          eventId,
          eventTime,
          metaCustomData,
        );

      // Selection/config work may overlap the completion of an ingestion worker.
      // Re-read after the active-job check: a completed job alone does not mean
      // its stale candidate still needs delivery. The webchat claim below
      // protects the actual send after all local lookups have succeeded.
      const retrySnapshot = retryIdentity.needsPersistence
        ? { ...row, purchase_event_id: eventId }
        : row;
      if (await hasActivePurchaseIngestEvent(db, String(row.user_id), eventId)) continue;
      if (!await purchaseRetryStillPending(db, retrySnapshot)) continue;

      const rawBody = JSON.stringify(metaReq.body);
      const atrioClaim = webPurchase && !useBusinessMessaging
        ? await claimAtrioPurchase(db, row, row.id, eventId, eventTime, false) : undefined;
      if (atrioClaim === null) continue;
      const finish = (fields: Record<string, unknown>, retryable: boolean, accessRejected = false) => atrioClaim
        ? atrioClaim.finish(fields, retryable, accessRejected)
        : db.from("conversions").update({
          ...fields,
          ...(row.repeat_anchor_due_at ? { repeat_anchor_due_at: null } : {}),
        }).eq("id", row.id);
      if (atrioClaim && metaDeliveryExpired("Purchase", eventTime)) {
        await finish({ purchase_status_capi: "skipped_old_event_time" }, false);
        continue;
      }

      retried++;

      let transport = metaTransportLog(metaReq.apiUrl, 1);
      let received = false;
      try {
        const { response: res, responseText: resText, receipt } = await postMetaCapi(metaReq.apiUrl, rawBody, {
          timeoutMs: META_CAPI_DELIVERY.timeoutMs,
        });
        received = true;
        transport = metaTransportLog(metaReq.apiUrl, 1, res);

        const successMsg = isRepeat
          ? "✅ PURCHASE REPEAT OK"
          : "✅ PURCHASE OK";

        if (receipt.accepted) {
          const obs = appendObs(row.observaciones ?? "", successMsg);
          await finish({
            purchase_status_capi: "enviado",
            purchase_event_id: eventId,
            purchase_event_time: eventTime,
            ...(useBusinessMessaging && businessMessagingDatasetId
              ? { dataset_id: businessMessagingDatasetId }
              : {}),
            observaciones: obs,
          }, false);
          await writeConversionLog(
            db,
            row.user_id,
            row.id,
            "INFO",
            "Meta CAPI retry Purchase OK",
            `HTTP ${res.status}`,
            JSON.stringify(metaReq.body),
            resText,
            transport,
          );
          succeeded++;
        } else {
          const obs = appendObs(row.observaciones ?? "", "ERROR PURCHASE");
          await finish({
            purchase_status_capi: requiresMetaReceiptReview(res.status, receipt, !useBusinessMessaging)
              ? "unconfirmed_meta_receipt" : "error",
            purchase_event_id: eventId,
            purchase_event_time: eventTime,
            ...(useBusinessMessaging && businessMessagingDatasetId
              ? { dataset_id: businessMessagingDatasetId }
              : {}),
            observaciones: obs,
          }, receipt.retryable, receipt.accessRejected);
          await writeConversionLog(
            db,
            row.user_id,
            row.id,
            "ERROR",
            "Meta CAPI retry Purchase fallo",
            `HTTP ${res.status}: ${resText}`,
            JSON.stringify(metaReq.body),
            resText,
            transport,
          );
        }
      } catch (err) {
        if (atrioClaim && received) {
          console.error("[retry-failed-conversions] Atrio Purchase acknowledgement unavailable", { eventId });
          continue;
        }
        const obs = appendObs(row.observaciones ?? "", "ERROR PURCHASE");
        await finish({
          purchase_status_capi: "error",
          ...(useBusinessMessaging && businessMessagingDatasetId
            ? { dataset_id: businessMessagingDatasetId }
            : {}),
          observaciones: obs,
        }, true);
        await writeConversionLog(
          db,
          row.user_id,
          row.id,
          "ERROR",
          "Meta CAPI retry Purchase excepcion",
          String(err),
          JSON.stringify(metaReq.body),
          "",
          transport,
        );
      }
    }

    // Deferred LEAD replay (without promo_code): process after 1h.
    let deferredLeadsPicked = 0;
    let deferredLeadsProcessed = 0;
    let deferredLeadsFailed = 0;

    const cutoffIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    for (let pass = 0; pass < 20; pass++) {
      const { data: deferredRows } = await db
        .from("conversion_inbox")
        .select("id, user_id, landing_name, payload_raw, created_at, pbadmin_tracking_verified")
        .eq("status", "deferred")
        .eq("action", "LEAD")
        .lte("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .limit(100);
      const deferred = (deferredRows ?? []) as DeferredInboxRow[];
      if (deferred.length === 0) break;
      deferredLeadsPicked += deferred.length;
      const userIdsForDeferred = [...new Set(deferred.map((r) => r.user_id))];
      const { data: profiles } = await db
        .from("profiles")
        .select("id, nombre")
        .in("id", userIdsForDeferred);
      const profileNameByUserId = new Map<string, string>();
      for (const p of profiles ?? []) {
        profileNameByUserId.set(String(p.id), String(p.nombre ?? "").trim());
      }

      for (const row of deferred) {
        const clientName = profileNameByUserId.get(String(row.user_id)) ?? "";
        if (!clientName) {
          await db
            .from("conversion_inbox")
            .update({
              status: "error",
              http_status: 500,
              response_body: "Deferred LEAD retry error: client name not found",
              processed_at: new Date().toISOString(),
            })
            .eq("id", row.id);
          deferredLeadsFailed++;
          continue;
        }

        let payload: Record<string, unknown> = {};
        try {
          payload = JSON.parse(row.payload_raw || "{}") as Record<
            string,
            unknown
          >;
        } catch {
          payload = {};
        }
        if (!hasPositiveEpoch(payload.event_time)) {
          const createdAtEpoch = Math.floor(Date.parse(row.created_at) / 1000);
          if (Number.isFinite(createdAtEpoch) && createdAtEpoch > 0) {
            payload.event_time = createdAtEpoch;
          }
        }
        payload.__deferred_retry = true;
        payload.__inbox_id = row.id;
        payload.action = "LEAD";

        const replayUrl = `${supabaseUrl}/functions/v1/conversions?name=${
          encodeURIComponent(clientName)
        }`;
        try {
          const replayRes = await fetch(replayUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceRoleKey}`,
              ...(row.pbadmin_tracking_verified === true ? { [pbadminReplayTenantHeader]: row.user_id } : {}) },
            body: JSON.stringify(payload),
          });

          if (replayRes.status >= 200 && replayRes.status < 400) {
            deferredLeadsProcessed++;
          } else {
            deferredLeadsFailed++;
          }
        } catch {
          deferredLeadsFailed++;
        }
      }
    }

    // Deferred PURCHASE replay: after LEADs, so chronological pairing can settle first.
    let deferredPurchasesPicked = 0;
    let deferredPurchasesProcessed = 0;
    let deferredPurchasesFailed = 0;
    const unavailablePurchaseReceipts = new Set<string>();

    for (let pass = 0; pass < 20; pass++) {
      const { data: deferredRows } = await db
        .from("conversion_inbox")
        .select("id, user_id, landing_name, payload_raw, created_at, purchase_ingest_job_id")
        .eq("status", "deferred")
        .eq("action", "PURCHASE")
        .lte("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .limit(100);
      const deferred = ((deferredRows ?? []) as DeferredInboxRow[])
        .filter((row) => !unavailablePurchaseReceipts.has(String(row.id)));
      if (deferred.length === 0) break;
      deferredPurchasesPicked += deferred.length;
      const userIdsForDeferred = [...new Set(deferred.map((r) => r.user_id))];
      const { data: profiles, error: profilesError } = await db
        .from("profiles")
        .select("id, nombre")
        .in("id", userIdsForDeferred);
      const profileNameByUserId = new Map<string, string>();
      for (const p of profiles ?? []) {
        profileNameByUserId.set(String(p.id), String(p.nombre ?? "").trim());
      }

      for (const row of deferred) {
        const clientName = profileNameByUserId.get(String(row.user_id)) ?? "";
        if (row.purchase_ingest_job_id && (profilesError || !clientName)) {
          // Accepted work keeps its receiver when lookup is unavailable or the
          // profile was removed. Never invent another destination or kill its inbox.
          unavailablePurchaseReceipts.add(String(row.id));
          deferredPurchasesFailed++;
          continue;
        }
        if (!clientName) {
          await db
            .from("conversion_inbox")
            .update({
              status: "error",
              http_status: 500,
              response_body:
                "Deferred PURCHASE retry error: client name not found",
              processed_at: new Date().toISOString(),
            })
            .eq("id", row.id);
          deferredPurchasesFailed++;
          continue;
        }

        let payload: Record<string, unknown> = {};
        let pbadminTrackingVerified = false;
        if (row.purchase_ingest_job_id) {
          // Only the server-written FK authorizes this full-payload lookup.
          // Do not repair historical raw text or fall back to truncated JSON.
          try {
            const { data: receipt, error: receiptError } = await db
              .from("purchase_ingest_jobs")
              .select("payload, request_context")
              .eq("id", row.purchase_ingest_job_id)
              .eq("user_id", row.user_id)
              .maybeSingle();
            if (receiptError || !receipt?.payload || typeof receipt.payload !== "object" || Array.isArray(receipt.payload)) {
              throw new Error("purchase_deferred_receipt_unavailable");
            }
            payload = receipt.payload as Record<string, unknown>;
            pbadminTrackingVerified = receipt.request_context?.pbadmin_tracking_verified === true;
          } catch {
            unavailablePurchaseReceipts.add(String(row.id));
            deferredPurchasesFailed++;
            continue;
          }
        } else {
          try {
            payload = JSON.parse(row.payload_raw || "{}") as Record<string, unknown>;
          } catch {
            payload = {};
          }
        }
        if (!hasPositiveEpoch(payload.event_time)) {
          const createdAtEpoch = Math.floor(Date.parse(row.created_at) / 1000);
          if (Number.isFinite(createdAtEpoch) && createdAtEpoch > 0) {
            payload.event_time = createdAtEpoch;
          }
        }
        payload.__deferred_retry = true;
        payload.__inbox_id = row.id;
        payload.action = "PURCHASE";

        const replayUrl = `${supabaseUrl}/functions/v1/conversions?name=${
          encodeURIComponent(clientName)
        }`;
        try {
          const replayRes = await fetch(replayUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceRoleKey}`,
              ...(pbadminTrackingVerified ? { [pbadminReplayTenantHeader]: row.user_id } : {}) },
            body: JSON.stringify(payload),
          });

          if (replayRes.status >= 200 && replayRes.status < 400) {
            deferredPurchasesProcessed++;
          } else {
            deferredPurchasesFailed++;
          }
        } catch {
          deferredPurchasesFailed++;
        }
      }
    }

    // Lead backfill reconciliation for rows previously created as `match_source:created_new`.
    let leadBackfillChecked = 0;
    let leadBackfillMerged = 0;
    let leadBackfillAmbiguous = 0;

    const { data: createdNewLeads } = await db
      .from("conversions")
      .select(
        "id, user_id, phone, email, cuit_cuil, fn, ln, ct, st, zip, country, geo_city, geo_region, geo_country, lead_event_id, lead_event_time, lead_payload_raw, observaciones, created_at",
      )
      .eq("estado", "lead")
      .ilike("observaciones", "%match_source:created_new%")
      .or("promo_code.is.null,promo_code.eq.")
      .order("created_at", { ascending: true })
      .limit(200);

    for (const lead of createdNewLeads ?? []) {
      leadBackfillChecked++;
      const payload = parseJsonObject(String(lead.lead_payload_raw ?? ""));
      const botPhone = sanitizePhone(
        typeof payload.bot_phone === "string" ? payload.bot_phone : "",
      );
      const leadTs = toEpochFromIso(payload.dateTime) ??
        toEpochFromIso(payload.datetime) ??
        Math.floor(
          new Date(String(lead.created_at ?? new Date().toISOString()))
            .getTime() / 1000,
        );
      if (!botPhone || !leadTs) continue;

      const fromIso = new Date((leadTs - BACKFILL_WINDOW_BEFORE_SECONDS) * 1000)
        .toISOString();
      const toIso = new Date((leadTs + BACKFILL_WINDOW_AFTER_SECONDS) * 1000)
        .toISOString();
      const { data: contacts } = await db
        .from("conversions")
        .select(
          "id, phone, email, cuit_cuil, fn, ln, ct, st, zip, country, geo_city, geo_region, geo_country, observaciones",
        )
        .eq("user_id", lead.user_id)
        .eq("estado", "contact")
        .eq("telefono_asignado", botPhone)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at", { ascending: true })
        .limit(5);

      const candidates = contacts ?? [];
      if (candidates.length !== 1) {
        if (candidates.length > 1) leadBackfillAmbiguous++;
        continue;
      }

      const target = candidates[0];
      const updates: Record<string, unknown> = {
        estado: "lead",
        lead_event_id: lead.lead_event_id ?? "",
        lead_event_time: lead.lead_event_time ?? null,
        lead_payload_raw: lead.lead_payload_raw ?? "",
        observaciones: appendObs(
          String(target.observaciones ?? ""),
          "match_source:bot_phone_timestamp_backfill",
        ),
      };
      if (!target.phone && lead.phone) updates.phone = lead.phone;
      if (!target.email && lead.email) updates.email = lead.email;
      if (!target.cuit_cuil && lead.cuit_cuil) {
        updates.cuit_cuil = lead.cuit_cuil;
      }
      if (!target.fn && lead.fn) updates.fn = lead.fn;
      if (!target.ln && lead.ln) updates.ln = lead.ln;
      if (!target.ct && lead.ct) updates.ct = lead.ct;
      if (!target.st && lead.st) updates.st = lead.st;
      if (!target.zip && lead.zip) updates.zip = lead.zip;
      if (!target.country && lead.country) updates.country = lead.country;
      if (!target.geo_city && lead.geo_city) updates.geo_city = lead.geo_city;
      if (!target.geo_region && lead.geo_region) {
        updates.geo_region = lead.geo_region;
      }
      if (!target.geo_country && lead.geo_country) {
        updates.geo_country = lead.geo_country;
      }
      await db.from("conversions").update(updates).eq("id", target.id);

      await db
        .from("conversions")
        .delete()
        .eq("id", lead.id);
      leadBackfillMerged++;
    }

    // Historical LEAD replay: before 2026-06-09, some LEADs were ignored when
    // the bot reused action_event_id even if promo_code was different. Those
    // payloads were not inserted in conversion_inbox, but they were kept in
    // conversion_logs.payload_received. Replay them through the current
    // conversions endpoint so the normal matching + CAPI logic remains the
    // single source of business behavior.
    let duplicateLeadLogsChecked = 0;
    let duplicateLeadLogsReplayed = 0;
    let duplicateLeadLogsSkipped = 0;
    let duplicateLeadLogsFailed = 0;

    const { data: replayCheckpoint } = await db
      .from("conversion_log_lead_backfill_replays")
      .select("log_id")
      .order("log_id", { ascending: false })
      .limit(1);
    const lastReplayedLogId = Number(replayCheckpoint?.[0]?.log_id ?? 0);
    const { data: duplicateActionLogs } = await db
      .from("conversion_logs")
      .select("id, user_id, payload_received, created_at")
      .gt("id", lastReplayedLogId)
      .eq("function_name", "main")
      .eq("message", "Duplicado ignorado por action_event_id")
      .order("id", { ascending: true })
      .limit(DUPLICATE_LEAD_LOG_BACKFILL_LIMIT);

    const duplicateLogs = (duplicateActionLogs ?? []) as DuplicateLeadLogRow[];
    if (duplicateLogs.length > 0) {
      const userIdsForLogs = [
        ...new Set(duplicateLogs.map((r) => String(r.user_id))),
      ];
      const { data: profiles } = await db
        .from("profiles")
        .select("id, nombre")
        .in("id", userIdsForLogs);
      const profileNameByUserId = new Map<string, string>();
      for (const p of profiles ?? []) {
        profileNameByUserId.set(String(p.id), String(p.nombre ?? "").trim());
      }

      for (const log of duplicateLogs) {
        duplicateLeadLogsChecked++;
        const payload = parseJsonObject(String(log.payload_received ?? ""));
        const action = String(payload.action ?? "").trim().toUpperCase();
        const actionEventId = normalizeText(payload.action_event_id);
        const promoCode = normalizePromoCode(
          payload.promo_code ?? payload.promoCode,
        );
        const phone = sanitizePhone(
          typeof payload.phone === "string" ? payload.phone : "",
        );
        const clientName = profileNameByUserId.get(String(log.user_id)) ?? "";

        const mark = async (
          status: "replayed" | "skipped" | "error",
          notes: string,
          httpStatus?: number,
          responseBody?: string,
        ) => {
          await db
            .from("conversion_log_lead_backfill_replays")
            .upsert({
              log_id: log.id,
              user_id: log.user_id,
              action: action || "LEAD",
              action_event_id: actionEventId,
              promo_code: promoCode,
              status,
              http_status: httpStatus ?? null,
              response_body: String(responseBody ?? "").slice(0, 4000),
              notes,
              processed_at: new Date().toISOString(),
            }, { onConflict: "log_id" });
        };

        if (action !== "LEAD") {
          duplicateLeadLogsSkipped++;
          await mark("skipped", `payload action no es LEAD: ${action || "-"}`);
          continue;
        }
        if (!clientName) {
          duplicateLeadLogsFailed++;
          await mark("error", "client name not found");
          continue;
        }
        if (
          !actionEventId || !isFullPromoCodeForBackfill(promoCode) || !phone
        ) {
          duplicateLeadLogsSkipped++;
          await mark(
            "skipped",
            "payload incompleto: action_event_id, promo_code valido o phone faltante",
          );
          continue;
        }

        const { data: alreadyInInbox } = await db
          .from("conversion_inbox")
          .select("id")
          .eq("user_id", log.user_id)
          .eq("action", "LEAD")
          .eq("action_event_id", actionEventId)
          .eq("promo_code", promoCode)
          .limit(1)
          .maybeSingle();
        if (alreadyInInbox?.id) {
          duplicateLeadLogsSkipped++;
          await mark("skipped", `inbox existente: ${alreadyInInbox.id}`);
          continue;
        }

        const { data: existingConversion } = await db
          .from("conversions")
          .select("id, lead_event_id")
          .eq("user_id", log.user_id)
          .eq("promo_code", promoCode)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (String(existingConversion?.lead_event_id ?? "").trim()) {
          duplicateLeadLogsSkipped++;
          await mark(
            "skipped",
            `conversion ya tiene lead_event_id: ${
              existingConversion?.id ?? "-"
            }`,
          );
          continue;
        }

        if (!hasPositiveEpoch(payload.event_time)) {
          const createdAtEpoch = Math.floor(
            Date.parse(String(log.created_at)) / 1000,
          );
          if (Number.isFinite(createdAtEpoch) && createdAtEpoch > 0) {
            payload.event_time = createdAtEpoch;
          }
        }
        payload.action = "LEAD";
        payload.__backfill_duplicate_action_event_id = true;
        payload.__source_log_id = log.id;

        const replayUrl = `${supabaseUrl}/functions/v1/conversions?name=${
          encodeURIComponent(clientName)
        }`;
        try {
          const replayRes = await fetch(replayUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const responseBody = await replayRes.text().catch(() => "");
          if (replayRes.status >= 200 && replayRes.status < 400) {
            duplicateLeadLogsReplayed++;
            await mark(
              "replayed",
              "replayed through conversions endpoint",
              replayRes.status,
              responseBody,
            );
          } else {
            duplicateLeadLogsFailed++;
            await mark(
              "error",
              "conversions endpoint returned error",
              replayRes.status,
              responseBody,
            );
          }
        } catch (err) {
          duplicateLeadLogsFailed++;
          await mark("error", `fetch error: ${String(err)}`);
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        retried,
        succeeded,
        contact_capi_retried: contactLeadRetryStats.contactRetried,
        contact_capi_succeeded: contactLeadRetryStats.contactSucceeded,
        contact_capi_failed: contactLeadRetryStats.contactFailed,
        contact_capi_skipped: contactLeadRetryStats.contactSkipped,
        lead_capi_retried: contactLeadRetryStats.leadRetried,
        lead_capi_succeeded: contactLeadRetryStats.leadSucceeded,
        lead_capi_failed: contactLeadRetryStats.leadFailed,
        lead_capi_skipped: contactLeadRetryStats.leadSkipped,
        deferred_leads_picked: deferredLeadsPicked,
        deferred_leads_processed: deferredLeadsProcessed,
        deferred_leads_failed: deferredLeadsFailed,
        deferred_purchases_picked: deferredPurchasesPicked,
        deferred_purchases_processed: deferredPurchasesProcessed,
        deferred_purchases_failed: deferredPurchasesFailed,
        lead_backfill_checked: leadBackfillChecked,
        lead_backfill_merged: leadBackfillMerged,
        lead_backfill_ambiguous: leadBackfillAmbiguous,
        duplicate_lead_logs_checked: duplicateLeadLogsChecked,
        duplicate_lead_logs_replayed: duplicateLeadLogsReplayed,
        duplicate_lead_logs_skipped: duplicateLeadLogsSkipped,
        duplicate_lead_logs_failed: duplicateLeadLogsFailed,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    console.error("retry-failed-conversions error:", err);
    return new Response(JSON.stringify({ error: "Error inesperado" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } finally {
    await whatsappRetry;
  }
});

async function purchaseRetryStillPending(
  db: SupabaseClient,
  snapshot: Pick<ConversionRow, "id" | "user_id" | "purchase_event_id">,
): Promise<boolean> {
  const query = db.from("conversions")
    .select("id, user_id, purchase_event_id, purchase_status_capi")
    .or(duePurchaseFilter())
    .eq("id", snapshot.id)
    .eq("user_id", snapshot.user_id);
  const { data, error } = await (snapshot.purchase_event_id == null
    ? query.is("purchase_event_id", null)
    : query.eq("purchase_event_id", snapshot.purchase_event_id)).maybeSingle();
  if (error) throw new Error("purchase_retry_state_unavailable");
  return Boolean(data && PURCHASE_CAPI_RETRYABLE_STATUSES.includes(data.purchase_status_capi));
}

function appendObs(current: string, token: string): string {
  const clean = token.trim();
  if (!clean) return current;
  const cur = current.trim();
  if (!cur) return clean;
  const parts = cur.split("|").map((s) => s.trim()).filter(Boolean);
  if (parts.includes(clean)) return cur;
  parts.push(clean);
  return parts.join(" | ");
}

function whatsappCloudApiPhoneNumberIdFromSourceUrl(value: unknown): string {
  const raw = normalizeText(value);
  const prefix = "whatsapp-cloud-api://";
  if (!raw.toLowerCase().startsWith(prefix)) return "";
  return raw.slice(prefix.length).replace(/^\/+/, "").split(/[/?#]/)[0].trim();
}

function resolveWhatsappCloudApiRetryConfig(
  row: Pick<ConversionRow, "user_id" | "event_source_url">,
  configsByUserId: Map<string, Array<Record<string, unknown>>>,
): Record<string, unknown> | null {
  const configs = configsByUserId.get(String(row.user_id)) ?? [];
  if (configs.length === 0) return null;
  const phoneNumberId = whatsappCloudApiPhoneNumberIdFromSourceUrl(
    row.event_source_url,
  );
  if (phoneNumberId) {
    return configs.find((cfg) =>
      normalizeText(cfg.phone_number_id) === phoneNumberId
    ) ?? null;
  }
  return configs[0] ?? null;
}

type CapiRetryEventName = "Contact" | "Lead";

type CapiRetryRow = ConversionRow & {
  id: string;
  source_platform?: string | null;
  contact_capi_retry_count?: number | string | null;
  lead_capi_retry_count?: number | string | null;
  contact_capi_last_retry_at?: string | null;
  lead_capi_last_retry_at?: string | null;
};

type CapiRetryStats = {
  contactRetried: number;
  contactSucceeded: number;
  contactFailed: number;
  contactSkipped: number;
  leadRetried: number;
  leadSucceeded: number;
  leadFailed: number;
  leadSkipped: number;
};

async function retryContactLeadCapiEvents(
  db: SupabaseClient,
  contactRows: CapiRetryRow[],
  leadRows: CapiRetryRow[],
  configMap: Map<string, Record<string, unknown>>,
  pixelConfigMap: Map<string, Array<Record<string, unknown>>>,
  chatraceMetaCapiMap: Map<string, boolean>,
  whatsappCloudApiConfigMap: Map<string, Array<Record<string, unknown>>>,
): Promise<CapiRetryStats> {
  const stats: CapiRetryStats = {
    contactRetried: 0,
    contactSucceeded: 0,
    contactFailed: 0,
    contactSkipped: 0,
    leadRetried: 0,
    leadSucceeded: 0,
    leadFailed: 0,
    leadSkipped: 0,
  };

  for (const row of contactRows) {
    await retrySingleContactLeadCapiEvent(
      db,
      row,
      "Contact",
      configMap,
      pixelConfigMap,
      chatraceMetaCapiMap,
      whatsappCloudApiConfigMap,
      stats,
    );
  }
  for (const row of leadRows) {
    await retrySingleContactLeadCapiEvent(
      db,
      row,
      "Lead",
      configMap,
      pixelConfigMap,
      chatraceMetaCapiMap,
      whatsappCloudApiConfigMap,
      stats,
    );
  }

  return stats;
}

async function retrySingleContactLeadCapiEvent(
  db: SupabaseClient,
  row: CapiRetryRow,
  eventName: CapiRetryEventName,
  configMap: Map<string, Record<string, unknown>>,
  pixelConfigMap: Map<string, Array<Record<string, unknown>>>,
  chatraceMetaCapiMap: Map<string, boolean>,
  whatsappCloudApiConfigMap: Map<string, Array<Record<string, unknown>>>,
  stats: CapiRetryStats,
): Promise<void> {
  const isContact = eventName === "Contact";
  const retriedKey = isContact ? "contactRetried" : "leadRetried";
  const succeededKey = isContact ? "contactSucceeded" : "leadSucceeded";
  const failedKey = isContact ? "contactFailed" : "leadFailed";
  const skippedKey = isContact ? "contactSkipped" : "leadSkipped";
  const delivery = capiEventStorage(eventName, row);
  const statusField = delivery.statusField;
  // A captured CTA is not another retry of an unrelated later milestone.
  if (isContact && frozenLandingCtaEvent(row) &&
      (row[statusField as keyof CapiRetryRow] || row.contact_status_capi) !== "error") {
    stats[skippedKey]++;
    return;
  }
  const retryableField = isContact
    ? "contact_capi_retryable"
    : "lead_capi_retryable";
  const retryCountField = isContact
    ? "contact_capi_retry_count"
    : "lead_capi_retry_count";
  const lastRetryField = isContact
    ? "contact_capi_last_retry_at"
    : "lead_capi_last_retry_at";
  const eventId = normalizeText(
    isContact ? row.contact_event_id : row.lead_event_id,
  );
  const eventTime = Number(
    isContact ? row.contact_event_time : row.lead_event_time,
  );
  const retryCount = Number(row[retryCountField] ?? 0);
  const lastRetryAt = normalizeText(row[lastRetryField]);
  const nowIso = new Date().toISOString();

  const skip = async (
    reason: string,
    updates: Record<string, unknown> = {},
  ) => {
    stats[skippedKey]++;
    await db.from("conversions").update({
      [retryableField]: false,
      ...updates,
    }).eq("id", row.id);
    await writeConversionLog(
      db,
      row.user_id,
      row.id,
      "WARN",
      `Meta CAPI retry ${delivery.eventName} omitido`,
      reason,
      "",
      "",
    );
  };

  if (!eventId || !Number.isFinite(eventTime) || eventTime <= 0) {
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "event_id/event_time invalido",
        event_id: eventId,
        event_time: eventTime,
      }),
    );
    return;
  }

  if (lastRetryAt) {
    const lastRetryMs = Date.parse(lastRetryAt);
    if (
      Number.isFinite(lastRetryMs) &&
      Date.now() - lastRetryMs < MIN_CONTACT_LEAD_RETRY_INTERVAL_MS
    ) {
      stats[skippedKey]++;
      return;
    }
  }

  if (retryCount >= MAX_CONTACT_LEAD_CAPI_RETRIES) {
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "max retries alcanzado",
        retry_count: retryCount,
      }),
    );
    return;
  }

  if (isChatraceMetaCapiDisabled(row, chatraceMetaCapiMap)) {
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "chatrace_meta_capi_disabled",
      }),
      {
        [statusField]: "skipped_chatrace_capi_disabled",
        observaciones: appendObs(
          row.observaciones ?? "",
          `${delivery.eventName.toUpperCase()} CAPI OMITIDO CHATRACE DESACTIVADO`,
        ),
      },
    );
    return;
  }

  if (isEventTimeTooOldForMetaCapi(eventTime)) {
    const oldMsg = `${delivery.eventName.toUpperCase()} CAPI OMITIDO EVENT_TIME ANTIGUO`;
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "event_time mayor a 7 dias",
        event_time: eventTime,
      }),
      {
        [statusField]: "skipped_old_event_time",
        observaciones: appendObs(row.observaciones ?? "", oldMsg),
      },
    );
    return;
  }

  if (!isContact && normalizeText(row.source_platform) !== "whatsapp_cloud_api") {
    const base = configMap.get(String(row.user_id));
    const pixels = pixelConfigMap.get(String(row.user_id)) || [];
    const attribution = await resolvePurchasePixelAttribution(db, {
      userId:String(row.user_id), currentRow:row, promoCode:row.promo_code, landingId:row.landing_id,
      eventTime,
      configuredPixelIds:[base?.pixel_id,...pixels.map(pixel=>pixel.pixel_id)],
    });
    if (!attribution) {
      await skip(JSON.stringify({reason:"no_trusted_journey_pixel"}),{[statusField]:"skipped_no_trusted_pixel"});
      return;
    }
    const pixelPatch = {pixel_id:attribution.pixelId,meta_pixel_id:attribution.pixelId,pixel_attribution_source:attribution.source,pixel_attribution_conversion_id:attribution.sourceConversionId};
    const {error} = await db.from("conversions").update(pixelPatch).eq("id",row.id);
    if (error) throw error;
    Object.assign(row,pixelPatch);
  }
  if (row.meta_origin_evidence?.version !== 1) {
    const origin = metaOriginPatch({},row);
    const {error} = await db.from("conversions").update(origin).eq("id",row.id);
    if (error) throw error;
    Object.assign(row,origin);
  }
  const config = resolveRetryConfig(row, configMap, pixelConfigMap);
  if (!config) {
    stats[failedKey]++;
    await db.from("conversions").update({
      [retryableField]: false,
      [lastRetryField]: nowIso,
    }).eq("id", row.id);
    await writeConversionLog(
      db,
      row.user_id,
      row.id,
      "ERROR",
      `Meta CAPI retry ${delivery.eventName} sin config`,
      JSON.stringify({ event_name: delivery.eventName, pixel_id: row.pixel_id ?? "" }),
      "",
      "",
    );
    return;
  }

  const sourcePlatform = normalizeText(row.source_platform).toLowerCase();
  if (!workspaceCapiEnabled(config, row.currency)) {
    await skip(JSON.stringify({ reason: "workspace_capi_disabled", workspace: row.currency }), {
      [statusField]: WORKSPACE_CAPI_DISABLED_STATUS,
    });
    return;
  }
  const isWhatsappCloudApi = sourcePlatform === "whatsapp_cloud_api";
  if (isContact && isWhatsappCloudApi) {
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "whatsapp_cloud_api_contact_internal_only",
      }),
      {
        [statusField]: "skipped_whatsapp_cloud_api_contact",
        observaciones: appendObs(
          row.observaciones ?? "",
          "CONTACT CAPI OMITIDO WHATSAPP CLOUD API",
        ),
      },
    );
    return;
  }

  if (shouldSkipCapiForNonMetaOrigin(config, row)) {
    const skippedMsg =
      `${delivery.eventName.toUpperCase()} CAPI OMITIDO ORIGEN NO META ADS`;
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "not_meta_ads",
        from_meta_ads: row.from_meta_ads === true,
        pixel_id: config.pixel_id,
      }),
      {
        [statusField]: "skipped_not_meta_ads",
        observaciones: appendObs(row.observaciones ?? "", skippedMsg),
      },
    );
    return;
  }

  if (eventName === "Contact" && !landingCtaCapiEnabled(config, eventName, row)) {
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "contact_capi_disabled_by_pixel_config",
        pixel_id: config.pixel_id,
      }),
      {
        [statusField]: `skipped_${delivery.stage}_capi_disabled`,
        observaciones: appendObs(
          row.observaciones ?? "",
          `${delivery.eventName.toUpperCase()} CAPI OMITIDO CONFIG DESACTIVADA`,
        ),
      },
    );
    return;
  }

  if (eventName === "Lead" && config.send_lead_capi === false) {
    await skip(
      JSON.stringify({
        event_name: delivery.eventName,
        reason: "lead_capi_disabled_by_pixel_config",
        pixel_id: config.pixel_id,
      }),
      {
        [statusField]: "skipped_lead_capi_disabled",
        observaciones: appendObs(
          row.observaciones ?? "",
          "LEAD CAPI OMITIDO CONFIG DESACTIVADA",
        ),
      },
    );
    return;
  }

  const ctwaClid = normalizeCtwaClid(row.ctwa_clid);
  const whatsappCloudApiCfg = isWhatsappCloudApi
    ? resolveWhatsappCloudApiRetryConfig(row, whatsappCloudApiConfigMap)
    : null;
  const useBusinessMessaging = eventName === "Lead" &&
    isWhatsappCloudApi &&
    Boolean(ctwaClid) &&
    Boolean(normalizeText(whatsappCloudApiCfg?.whatsapp_business_account_id)) &&
    Boolean(normalizeText(whatsappCloudApiCfg?.meta_messaging_dataset_id)) &&
    Boolean(normalizeText(whatsappCloudApiCfg?.meta_access_token));
  if (eventName === "Lead" && isWhatsappCloudApi && !useBusinessMessaging) {
    stats[failedKey]++;
    await db.from("conversions").update({
      [statusField]: "error",
      [retryableField]: false,
      [retryCountField]: retryCount + 1,
      [lastRetryField]: nowIso,
      observaciones: appendObs(row.observaciones ?? "", "ERROR LEAD NO CONFIG"),
    }).eq("id", row.id);
    await writeConversionLog(
      db,
      row.user_id,
      row.id,
      "ERROR",
      "Meta CAPI retry Lead WhatsApp Cloud API sin config Business Messaging",
      JSON.stringify({
        has_ctwa_clid: Boolean(ctwaClid),
        has_waba: Boolean(
          normalizeText(whatsappCloudApiCfg?.whatsapp_business_account_id),
        ),
        has_dataset: Boolean(
          normalizeText(whatsappCloudApiCfg?.meta_messaging_dataset_id),
        ),
        has_token: Boolean(
          normalizeText(whatsappCloudApiCfg?.meta_access_token),
        ),
      }),
      "",
      "",
    );
    return;
  }
  const businessMessagingUserData = useBusinessMessaging &&
      whatsappCloudApiCfg?.enrich_business_messaging_user_data === true
    ? await buildBusinessMessagingUserData(
      row as ConversionRow,
      config.send_geo_capi !== false,
      { includeNames: false },
    )
    : undefined;
  const metaReq = useBusinessMessaging
    ? buildMetaBusinessMessagingRequest(
      {
        dataset_id: normalizeText(
          whatsappCloudApiCfg?.meta_messaging_dataset_id,
        ),
        whatsapp_business_account_id: normalizeText(
          whatsappCloudApiCfg?.whatsapp_business_account_id,
        ),
        meta_access_token: normalizeText(
          whatsappCloudApiCfg?.meta_access_token,
        ),
        meta_api_version:
          normalizeText(whatsappCloudApiCfg?.meta_api_version) ||
          config.meta_api_version,
        meta_currency: config.meta_currency,
      },
      "Lead",
      ctwaClid,
      eventTime,
      undefined,
      businessMessagingUserData,
    )
    : await buildMetaRequest(
      config,
      row as ConversionRow,
      eventName,
      eventId,
      eventTime,
    );
  const metaPayloadRaw = JSON.stringify(metaReq.body);
  let transport = metaTransportLog(metaReq.apiUrl, 1);
  const traceDatasetId = useBusinessMessaging
    ? normalizeText(whatsappCloudApiCfg?.meta_messaging_dataset_id)
    : "";
  stats[retriedKey]++;

  const fail = async (
    detail: string,
    responseRaw = "",
    retryableNext = false,
    errorStatus: "error" | "unconfirmed_meta_receipt" = "error",
  ) => {
    stats[failedKey]++;
    const nextRetryCount = retryCount + 1;
    const shouldKeepRetrying = retryableNext &&
      nextRetryCount < MAX_CONTACT_LEAD_CAPI_RETRIES;
    await db.from("conversions").update({
      [statusField]: errorStatus,
      [retryableField]: shouldKeepRetrying,
      [retryCountField]: nextRetryCount,
      [lastRetryField]: nowIso,
      ...(traceDatasetId ? { dataset_id: traceDatasetId } : {}),
      observaciones: appendObs(
        row.observaciones ?? "",
        `ERROR ${delivery.eventName.toUpperCase()}`,
      ),
    }).eq("id", row.id);
    await writeConversionLog(
      db,
      row.user_id,
      row.id,
      "ERROR",
      `Meta CAPI retry ${delivery.eventName} fallo`,
      detail,
      metaPayloadRaw,
      responseRaw,
      transport,
    );
  };

  try {
    const { response: res, responseText: resText, receipt } = await postMetaCapi(metaReq.apiUrl, metaPayloadRaw, {
      timeoutMs: META_CAPI_DELIVERY.timeoutMs,
    });
    transport = metaTransportLog(metaReq.apiUrl, 1, res);

    if (receipt.accepted) {
      stats[succeededKey]++;
      await db.from("conversions").update({
        [statusField]: "enviado",
        [retryableField]: false,
        [retryCountField]: retryCount + 1,
        [lastRetryField]: nowIso,
        ...(traceDatasetId ? { dataset_id: traceDatasetId } : {}),
        observaciones: appendObs(
          row.observaciones ?? "",
          `${delivery.eventName.toUpperCase()} OK`,
        ),
      }).eq("id", row.id);
      await writeConversionLog(
        db,
        row.user_id,
        row.id,
        "INFO",
        `Meta CAPI retry ${delivery.eventName} OK`,
        `HTTP ${res.status} retry ${retryCount + 1}/${MAX_CONTACT_LEAD_CAPI_RETRIES}`,
        metaPayloadRaw,
        resText,
        transport,
      );
      return;
    }

    const requiresReview = requiresMetaReceiptReview(res.status, receipt, !useBusinessMessaging);
    await fail(
      `HTTP ${res.status} retry ${
        retryCount + 1
      }/${MAX_CONTACT_LEAD_CAPI_RETRIES}: ${resText}`,
      resText,
      requiresReview ? false : receipt.retryable,
      requiresReview ? "unconfirmed_meta_receipt" : "error",
    );
  } catch (err) {
    await fail(
      `Excepcion retry ${retryCount + 1}/${MAX_CONTACT_LEAD_CAPI_RETRIES}: ${
        String(err)
      }`,
      "",
      true,
    );
  }
}

function resolveRetryConfig(
  row: CapiRetryRow,
  configMap: Map<string, Record<string, unknown>>,
  pixelConfigMap: Map<string, Array<Record<string, unknown>>>,
): ConversionsConfig | null {
  const cfg = configMap.get(String(row.user_id));
  if (!cfg) return null;

  const rowPixel = normalizeText(row.pixel_id);
  const userPixelConfigs = pixelConfigMap.get(String(row.user_id)) ?? [];
  const matchedPixelCfg = rowPixel
    ? userPixelConfigs.find((pc) => normalizeText(pc.pixel_id) === rowPixel)
    : null;
  const defaultPixelCfg = userPixelConfigs.find((pc) => Boolean(pc.is_default));
  const selected = matchedPixelCfg ?? defaultPixelCfg ?? null;
  const accessToken = selected
    ? normalizeText(selected.meta_access_token)
    : normalizeText(cfg.meta_access_token);
  const pixelId = selected
    ? normalizeText(selected.pixel_id)
    : normalizeText(cfg.pixel_id);
  if (!accessToken || !pixelId) return null;
  const purchaseSettings = resolvePurchaseCapiSettings(selected, cfg);

  return {
    user_id: String(row.user_id),
    capi_workspace_settings: cfg.capi_workspace_settings as Record<string, boolean> | undefined,
    pixel_id: pixelId,
    meta_access_token: accessToken,
    meta_currency: normalizeCurrencyCode(
      row.currency,
      selected ? selected.meta_currency : cfg.meta_currency,
    ),
    meta_api_version: selected
      ? normalizeText(selected.meta_api_version || "v26.0")
      : normalizeText(cfg.meta_api_version || "v26.0"),
    send_contact_capi: selected
      ? selected.send_contact_capi === true
      : cfg.send_contact_capi === true,
    send_lead_capi: selected
      ? selected.send_lead_capi !== false
      : cfg.send_lead_capi !== false,
    send_complete_registration_capi: selected
      ? selected.send_complete_registration_capi === true
      : cfg.send_complete_registration_capi === true,
    meta_ads_only_capi: selected
      ? selected.meta_ads_only_capi === true
      : cfg.meta_ads_only_capi === true,
    send_purchase_capi: purchaseSettings.enabled,
    include_purchase_type_capi: purchaseSettings.includePurchaseType,
    send_first_purchase_capi: purchaseSettings.first,
    send_repeat_purchase_capi: purchaseSettings.repeat,
    send_geo_capi: selected
      ? selected.send_geo_capi !== false
      : cfg.send_geo_capi !== false,
    geo_use_ipapi: false,
    geo_fill_only_when_missing: false,
  };
}

function resolvePurchaseCapiSettings(
  selected: Record<string, unknown> | null,
  fallback: Record<string, unknown>,
): {
  enabled: boolean;
  includePurchaseType: boolean;
  first: boolean;
  repeat: boolean;
} {
  const source = selected ?? fallback;
  const legacyEnabled = source.send_purchase_capi !== false;
  return {
    enabled: legacyEnabled,
    includePurchaseType: source.include_purchase_type_capi !== false,
    first: typeof source.send_first_purchase_capi === "boolean"
      ? source.send_first_purchase_capi
      : legacyEnabled,
    repeat: typeof source.send_repeat_purchase_capi === "boolean"
      ? source.send_repeat_purchase_capi
      : legacyEnabled,
  };
}

function isChatraceMetaCapiDisabled(
  row: { user_id?: unknown; source_platform?: unknown },
  chatraceMetaCapiMap: Map<string, boolean>,
): boolean {
  const sourcePlatform = normalizeText(row.source_platform).toLowerCase();
  if (sourcePlatform !== "chatrace") return false;
  return chatraceMetaCapiMap.get(String(row.user_id)) === false;
}

async function writeConversionLog(
  db: SupabaseClient,
  userId: string,
  conversionId: string,
  level: string,
  message: string,
  detail: string,
  payloadMeta: string,
  responseMeta: string,
  transport?: MetaTransportLogFields,
): Promise<void> {
  try {
    await db.from("conversion_logs").insert({
      user_id: userId,
      conversion_id: conversionId,
      function_name: "retry-failed-conversions",
      level,
      message,
      detail: detail.slice(0, 4000),
      result: detail.slice(0, 4000),
      payload_meta: payloadMeta.slice(0, 20000),
      response_meta: responseMeta.slice(0, 20000),
      ...transport,
    });
  } catch (err) {
    console.error(
      "[retry-failed-conversions] writeConversionLog failed",
      String(err),
    );
  }
}

function isEventTimeTooOldForMetaCapi(eventTime: number): boolean {
  if (!Number.isFinite(eventTime) || eventTime <= 0) return false;
  const now = Math.floor(Date.now() / 1000);
  return now - eventTime > META_CAPI_MAX_EVENT_AGE_SECONDS;
}

type DeferredInboxRow = {
  id: string;
  user_id: string;
  landing_name: string;
  payload_raw: string;
  created_at: string;
  purchase_ingest_job_id?: string | null;
  pbadmin_tracking_verified?: boolean;
};

type DuplicateLeadLogRow = {
  id: number;
  user_id: string;
  payload_received: string | null;
  created_at: string;
};

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw || "{}");
    if (value && typeof value === "object") {
      return value as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function normalizeText(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizePromoCode(value: unknown): string {
  return normalizeText(value);
}

function isFullPromoCodeForBackfill(value: unknown): boolean {
  return /^[A-Za-z0-9]+-[A-Za-z0-9]+$/.test(normalizePromoCode(value));
}

function sanitizePhone(input: string | null | undefined): string {
  const digits = String(input ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("54") ? digits : `54${digits}`;
}

function toEpochFromIso(value: unknown): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.floor(ms / 1000);
}

function hasPositiveEpoch(value: unknown): boolean {
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}
