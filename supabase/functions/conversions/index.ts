import { MKT_WHATSAPP_USERNAME_ACTION, PLAYER_USERNAME_ACTION, recordMktWhatsAppUsername } from "./mkt_whatsapp_username.ts";
import { sendMktWhatsAppUsernameMeta, type WhatsappMilestoneMetaEvents } from "./mkt_whatsapp_username_meta.ts";
import { META_CAPI_DELIVERY, metaDeliveryExpired, requiresMetaReceiptReview } from "./meta_receipt.ts";
import { claimAtrioPurchase, isAtrioWebPurchase } from "./atrio_purchase_delivery.ts";
import { META_CAPI_FETCH_TIMEOUT_MS, postMetaCapi } from "./meta_capi_transport.ts";
import { metaTransportLog, type MetaTransportLogFields } from "./meta_transport_log.ts";
import {
  createClient,
  SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildBusinessMessagingUserData,
  buildMetaBusinessMessagingRequest,
  buildMetaRequest,
  type ConversionRow as SharedConversionRow,
  type ConversionsConfig as SharedConversionsConfig,
  casinoAccountUsername,
  compatibleAtrioIdentity,
  hasAtrioPurchaseIdentity,
  purchasePlayerNames,
  findFirstPurchaseEventTime,
  loadCompatiblePurchaseJourneyRoot,
  purchaseHistoryQuery,
  generateEventId as sharedGenerateEventId,
  normalizeCtwaClid,
  normalizeCurrencyCode,
  normalizePurchaseAmount,
  preparePurchaseCustomDataForMeta,
  resolvePurchaseCapiDecision,
  resolveLandingPurchaseMinimum,
  resolvePurchaseCapiRoute,
  resolveRepeatPurchaseCapiWindowDecision,
  repeatWindowRejection,
  shouldSkipCapiForNonMetaOrigin,
  toValidEventTime,
} from "./shared.ts";
import { workspaceCapiEnabled, WORKSPACE_CAPI_DISABLED_STATUS } from "./workspace_capi.ts";
import { metaOriginPatch, type MetaOriginEvidence } from "./meta_origin.ts";
import { INTERNAL_CONVERSATION_ACTION, recordInternalConversation, verifyInternalConversationSignature } from "./internal_conversation.ts";
import {
  type PurchasePixelAttribution,
  resolveJourneyPixelAttribution,
  trustedJourneyPixel,
} from "./pixel_attribution.ts";
import {
  canonicalizeInboundTrackingPayload,
  inboundClientIpCandidates,
  inboundUserAgent,
} from "./inbound_tracking.ts";
import {
  actionEventIdempotencyKey,
  preserveJourneyOrigin,
  canUsePromoForJourney,
  choosePurchaseJourney,
  evaluateInboundTenantOwnership,
  evaluatePromoGerenciaCoherence,
  leadNoPromoDuplicateCandidateMatches,
  type PromoGerenciaCoherence,
  type TenantOwnershipSignal,
  type TenantOwnershipSignalKind,
} from "./event_attribution.ts";

import { urlAttribution } from "./url_attribution.ts";
import { freezeLandingCtaEvent, landingCtaCapiEnabled, serializeLandingCtaCapture, landingCtaStoragePatch, capiEventStorage } from "./landing_cta_event.ts";
import { publishedLandingMetaMatrix, scopedLandingPurchaseOptions } from "../_shared/landing-meta-matrix.ts";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../_shared/whatsapp-landing-pilot.ts";
import { withOriginalEventTime } from "./event_time.ts";
import { bindVerifiedPbadminContext, pbadminReplayTenantHeader, verifiedPbadminContext, verifyPbadminTrackingSignature } from "./commercial_context.ts";
import { resolvePurchaseEventSourceUrl } from "./purchase_source_url.ts";
import {
  guardNewContactLandingAttribution,
  hasLandingAttributionV2,
} from "./landing_attribution.ts";
import {
  describeTrackingException,
  observeTrackingRequest,
  type TrackingDiagnostics,
} from "./tracking_diagnostics.ts";
import {
  enqueuePurchaseIngestJob,
  handlePurchaseIngestWorker,
  processPurchaseIngestJobs,
  PurchaseIngestPayloadTooLargeError,
  type PurchaseIngestContext,
  type PurchaseIngestProcessor,
} from "./purchase_ingest.ts";

// Each handler creates its own client; no request state is shared across tenants.
const requestDiagnostics = new WeakMap<SupabaseClient, TrackingDiagnostics>();
const purchaseIngestRequests = new WeakMap<SupabaseClient, PurchaseIngestContext>();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-request-id, x-tracking-attempt, x-tracking-diagnostics",
};

interface ConversionsConfig {
  capi_workspace_settings?: Record<string, boolean>;
  user_id: string;
  pixel_id: string;
  meta_access_token: string;
  meta_currency: string;
  meta_api_version: string;
  send_contact_capi: boolean;
  send_lead_capi: boolean;
  send_complete_registration_capi: boolean;
  meta_ads_only_capi: boolean;
  include_purchase_type_capi?: boolean;
  send_first_purchase_capi?: boolean;
  send_repeat_purchase_capi?: boolean;
  repeat_purchase_capi_window_days?: number | null;
  repeat_purchase_capi_calendar_timezone?: string | null;
  send_purchase_capi: boolean;
  purchase_capi_min_amount_enabled?: boolean;
  purchase_capi_min_amount?: number;
  purchase_capi_min_amounts?: Record<string, number>;
  send_geo_capi: boolean;
  geo_use_ipapi: boolean;
  geo_fill_only_when_missing: boolean;
}

interface PixelConfigRow {
  user_id: string;
  pixel_id: string;
  meta_access_token: string;
  meta_currency: string;
  meta_api_version: string;
  send_contact_capi: boolean;
  send_lead_capi: boolean;
  send_complete_registration_capi: boolean;
  meta_ads_only_capi: boolean;
  include_purchase_type_capi?: boolean;
  send_first_purchase_capi?: boolean;
  send_repeat_purchase_capi?: boolean;
  repeat_purchase_capi_window_days?: number | null;
  repeat_purchase_capi_calendar_timezone?: string | null;
  send_purchase_capi: boolean;
  purchase_capi_min_amount_enabled?: boolean;
  purchase_capi_min_amount?: number;
  send_geo_capi: boolean;
  geo_use_ipapi: boolean;
  geo_fill_only_when_missing: boolean;
  is_default: boolean;
  whatsapp_milestone_meta_events?: WhatsappMilestoneMetaEvents | null;
}

interface ChatraceCapiConfig {
  active: boolean;
  send_meta_capi_events: boolean;
  send_business_messaging_purchase_capi: boolean;
  whatsapp_business_account_id: string;
  meta_messaging_dataset_id: string;
  meta_messaging_access_token: string;
  meta_pixel_id: string;
}

interface WhatsappCloudApiCapiConfig {
  active: boolean;
  phone_number_id: string;
  whatsapp_business_account_id: string;
  meta_messaging_dataset_id: string;
  enrich_business_messaging_user_data?: boolean;
  send_business_messaging_purchase_type_capi?: boolean;
  meta_access_token: string;
  meta_api_version: string;
}

interface LandingRow {
  id: string;
  name: string;
  user_id: string;
  workspace_currency?: string;
  pixel_id?: string | null;
  landing_config?: unknown;
  attribution_scope_resolved?: boolean;
}

interface ConversionRow {
  id?: string;
  created_at?: string;
  landing_id: string | null;
  user_id: string;
  landing_meta_matrix?: SharedConversionRow["landing_meta_matrix"];
  landing_name: string;
  phone: string;
  email: string;
  form_fn?: string | null;
  form_ln?: string | null;
  form_email?: string | null;
  form_phone?: string | null;
  cuit_cuil: string;
  inferred_sex?: string;
  sex_source?: string;
  fn: string;
  ln: string;
  ct: string;
  st: string;
  zip: string;
  country: string;
  fbp: string;
  fbc: string;
  from_meta_ads?: boolean;
  meta_origin_evidence?: MetaOriginEvidence;
  geo_source?: string;
  meta_pixel_id: string;
  dataset_id?: string;
  pixel_attribution_source?: string;
  pixel_attribution_conversion_id?: string | null;
  source_platform?: string;
  ctwa_clid?: string;
  atrio_id?: string;
  atrio_client_id?: string | null;
  atrio_slug?: string;
  atrio_players_id?: string;
  pixel_id: string;
  contact_event_id: string;
  contact_event_time: number | null;
  sendContactPixel?: boolean;
  contact_payload_raw: string;
  lead_event_id: string;
  lead_event_time: number | null;
  conversation_started_event_id?: string | null;
  lead_payload_raw: string;
  purchase_event_id: string;
  purchase_event_time: number | null;
  purchase_payload_raw: string;
  purchase_coelsa_id?: string;
  purchase_transaction_id?: string;
  test_event_code?: string;
  purchase_type?: "first" | "repeat" | null;
  purchase_capi_route?: "" | "website" | "business_messaging";
  purchase_capi_route_reason?: string;
  client_ip: string;
  agent_user: string;
  device_type: string;
  event_source_url: string;
  estado: string;
  valor: number;
  currency: string;
  workspace_resolution_source?: string;
  contact_status_capi: string;
  lead_status_capi: string;
  registration_status_capi?: string;
  purchase_status_capi: string;
  observaciones: string;
  external_id: string;
  landing?: string | null;
  landing_resolution?: string | null;
  facebook?: string | null;
  portofolio?: string | null;
  cp?: string | null;
  campana?: string | null;
  conjunto?: string | null;
  anuncio?: string | null;
  utm_campaign: string;
  telefono_asignado: string;
  assigned_gerencia_id?: number | null;
  assigned_gerencia_external_id?: number | null;
  assigned_gerencia_name?: string | null;
  assigned_gerencia_label?: string | null;
  lead_bot_phone?: string;
  lead_player_username?: string;
  lead_agency_id?: string;
  lead_gerencia_id?: number | null;
  lead_gerencia_external_id?: number | null;
  lead_gerencia_name?: string | null;
  lead_gerencia_label?: string | null;
  lead_incoming_promo_code?: string;
  lead_atrio_id?: string;
  lead_atrio_players_id?: string;
  lead_attribution_status?: string;
  lead_attribution_conversion_id?: string | null;
  registration_event_id?: string;
  registration_event_time?: number | null;
  registration_payload_raw?: string;
  registration_player_username?: string;
  registration_bot_phone?: string;
  registration_agency_id?: string;
  registration_gerencia_id?: number | null;
  registration_gerencia_external_id?: number | null;
  registration_gerencia_name?: string;
  registration_gerencia_label?: string;
  registration_incoming_promo_code?: string;
  registration_atrio_id?: string;
  registration_atrio_players_id?: string;
  registration_attribution_status?: string;
  registration_attribution_conversion_id?: string | null;
  purchase_bot_phone?: string;
  purchase_player_username?: string;
  purchase_starts_legacy_journey?: boolean;
  purchase_journey_start_id?: string | null;
  pbadmin_administration_id?: number | null;
  pbadmin_user_id?: number | null;
  pbadmin_user_name?: string | null;
  purchase_pbadmin_administration_id?: number | null;
  purchase_pbadmin_user_id?: number | null;
  purchase_pbadmin_user_name?: string | null;
  purchase_pbadmin_journey_id?: string | null;
  pbadmin_contact_has_ad_origin?: boolean | null;
  pbadmin_attribution_conversion_id?: string | null;
  purchase_agency_id?: string;
  purchase_gerencia_id?: number | null;
  purchase_gerencia_external_id?: number | null;
  purchase_gerencia_name?: string | null;
  purchase_gerencia_label?: string | null;
  purchase_incoming_promo_code?: string;
  purchase_atrio_id?: string;
  purchase_atrio_players_id?: string;
  purchase_attribution_status?: string;
  purchase_attribution_conversion_id?: string | null;
  promo_code: string;
  geo_city: string;
  geo_region: string;
  geo_country: string;
}

type AssignedGerenciaSnapshot = {
  assigned_gerencia_id: number | null;
  assigned_gerencia_external_id: number | null;
  assigned_gerencia_name: string;
  assigned_gerencia_label: string;
};

type WhatsappCloudApiAssignmentLineage = {
  assignmentId: string;
  conversionId: string;
  row: ConversionRow;
};

interface GeoResult {
  geo_city: string;
  geo_region: string;
  geo_country: string;
  ct: string;
  st: string;
  country: string;
  zip: string;
}

type GeoSource = "payload" | "ip" | "phone_prefix" | "none";

type InboundStatus =
  | "received"
  | "deferred"
  | "processed"
  | "deduplicated"
  | "error";
type ProcessingContext = {
  conversionId?: string;
  inboxStatus?: InboundStatus;
  inboxPromoCode?: string;
  purchaseClaimId?: string;
};

type EventGerenciaSnapshot = {
  gerencia_id: number | null;
  gerencia_external_id: number | null;
  gerencia_name: string;
  gerencia_label: string;
  workspace_currency: string;
  bot_phone: string;
  agency_id: string;
  resolution_status: string;
};
type WorkspaceResolution = {
  currency: string;
  source: string;
};
type WorkspaceGuard = {
  conflict: boolean;
  verified: boolean;
  observation: string;
  primaryCurrency: string;
  primarySource: string;
  eventWorkspace: string;
  phoneWorkspace: string;
};
type ContactDuplicateReason = "contact_event_id" | "promo_code";
type ContactDuplicateMatch = { id: string; reason: ContactDuplicateReason };
type PurchaseEventClaim = {
  claimed: boolean;
  claimId: string;
  eventId: string;
  conversionId: string;
  status: string;
  protectedBy: string[];
};

// deno-lint-ignore no-explicit-any
type Params = Record<string, any>;

const norm = (s: unknown): string => String(s ?? "").trim();
const normalizedSourcePlatform = (s: unknown): string => norm(s).toLowerCase();
const WORKSPACE_CONFLICT_CAPI_STATUS = "skipped_workspace_conflict";
const canonicalInboundAction = (value: unknown): string => {
  const raw = norm(value);
  if (!raw) return "";
  const compact = raw.replace(/[\s_-]+/g, "").toUpperCase();
  if (
    compact === "COMPLETEREGISTRATION" ||
    compact === "WHATSAPPACCOUNTCREATED" ||
    compact === "COMPLETATIONREGISTRATION" ||
    compact === "COMPLETEDREGISTRATION"
  ) {
    return "COMPLETEREGISTRATION";
  }
  if (compact === "CONTACT") return "CONTACT";
  if (compact === "LEAD" || compact === "FIRSTCUSTOMERMESSAGE") return "LEAD";
  if (compact === "PURCHASE") return "PURCHASE";
  return raw.toUpperCase();
};
const playerUsernameFromPayload = (p: Params): string =>
  norm(p.player_username ?? p.playerUsername ?? p.username);
const atrioIdFromPayload = (p: Params): string =>
  norm(p.atrio_id ?? p.atrioId ?? p.atrio_client_uuid ?? p.atrioClientUuid);
const atrioClientIdFromPayload = (p: Params): string => {
  const value = norm(p.atrio_client_id ?? p.atrioClientId);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(value)
    ? value
    : "";
};
const atrioSlugFromPayload = (p: Params): string =>
  norm(p.atrio_slug ?? p.atrioSlug);
const atrioPlayersIdFromPayload = (p: Params): string =>
  norm(p.players_id ?? p.playersId ?? p.player_id ?? p.playerId);
const ctwaClidForSource = (value: unknown, sourcePlatform: unknown): string =>
  ["chatrace", "whatsapp_cloud_api"].includes(
      normalizedSourcePlatform(sourcePlatform),
    )
    ? normalizeCtwaClid(value)
    : "";
const isClickToWhatsAppSource = (sourcePlatform: unknown): boolean =>
  ["chatrace", "whatsapp_cloud_api"].includes(
    normalizedSourcePlatform(sourcePlatform),
  );
const fromMetaAdsForRow = (
  explicit: unknown,
  ctwaClid: unknown,
): boolean => toBool(explicit) || Boolean(normalizeCtwaClid(ctwaClid));
const META_CAPI_MAX_EVENT_AGE_SECONDS = META_CAPI_DELIVERY.standardTtlSeconds;
const PURCHASE_UNPROTECTED_OBSERVATION =
  "PURCHASE SIN IDENTIFICADOR ESTABLE (DEDUPE NO GARANTIZADO)";
const META_CRAWLER_CONTACT_STATUS = "skipped_meta_crawler";
const META_CRAWLER_CONTACT_OBSERVATION = "CONTACT CAPI OMITIDO META CRAWLER";
const META_CRAWLER_USER_AGENT_TOKENS = [
  "facebookexternalhit",
  "facebot",
  "facebookcatalog",
  "facebookbot",
  "meta-externalagent",
  "meta-externalfetcher",
  "meta-externalads",
  "meta-webindexer",
];
const META_INFRASTRUCTURE_IPV4_CIDRS = [
  "31.13.24.0/21",
  "31.13.64.0/18",
  "45.64.40.0/22",
  "57.141.0.0/16",
  "66.220.144.0/20",
  "69.63.176.0/20",
  "69.171.224.0/19",
  "74.119.76.0/22",
  "103.4.96.0/22",
  "129.134.0.0/16",
  "157.240.0.0/16",
  "163.70.128.0/17",
  "173.252.64.0/18",
  "179.60.192.0/22",
  "185.60.216.0/22",
  "204.15.20.0/22",
];

type MetaCrawlerMatch = {
  matched: boolean;
  reason: string;
  clientIp: string;
  matchedCidr: string;
  matchedUserAgentToken: string;
};

function isEventTimeTooOldForMetaCapi(eventTime: number): boolean {
  if (!Number.isFinite(eventTime) || eventTime <= 0) return false;
  const now = Math.floor(Date.now() / 1000);
  return now - eventTime > META_CAPI_MAX_EVENT_AGE_SECONDS;
}

function buildGerenciaLabel(
  row: { id?: unknown; nombre?: unknown; gerencia_id?: unknown },
): AssignedGerenciaSnapshot {
  const internalId = Number(row.id);
  const externalId = Number(row.gerencia_id);
  const labelId = Number.isFinite(externalId)
    ? externalId
    : (Number.isFinite(internalId) ? internalId : null);
  const name = norm(row.nombre) ||
    (labelId != null ? `Gerencia ${labelId}` : "Gerencia");
  return {
    assigned_gerencia_id: Number.isFinite(internalId) ? internalId : null,
    assigned_gerencia_external_id: labelId,
    assigned_gerencia_name: name,
    assigned_gerencia_label: labelId != null ? `${name} (ID ${labelId})` : name,
  };
}

function positiveIntegerOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function emptyAssignedGerenciaSnapshot(): AssignedGerenciaSnapshot {
  return {
    assigned_gerencia_id: null,
    assigned_gerencia_external_id: null,
    assigned_gerencia_name: "",
    assigned_gerencia_label: "",
  };
}

function snapshotFromAssignedGerenciaFields(
  row: Record<string, unknown> | null | undefined,
): AssignedGerenciaSnapshot {
  const empty = emptyAssignedGerenciaSnapshot();
  if (!row) return empty;
  const id = positiveIntegerOrNull(row.assigned_gerencia_id);
  const externalId = positiveIntegerOrNull(
    row.assigned_gerencia_external_id,
  );
  const label = norm(row.assigned_gerencia_label);
  const name = norm(row.assigned_gerencia_name) ||
    (label && !label.startsWith("Gerencia ") ? label : "");
  if (!id && !externalId && !label && !name) return empty;
  const effectiveExternalId = externalId ?? id;
  const effectiveName = name ||
    (label && !/^Gerencia\s+\d+$/i.test(label) ? label : "") ||
    (effectiveExternalId ? `Gerencia ${effectiveExternalId}` : "Gerencia");
  return {
    assigned_gerencia_id: id,
    assigned_gerencia_external_id: effectiveExternalId,
    assigned_gerencia_name: effectiveName,
    assigned_gerencia_label: label ||
      (effectiveExternalId
        ? `${effectiveName} (ID ${effectiveExternalId})`
        : effectiveName),
  };
}

function firstAssignedGerenciaSnapshot(
  ...snapshots: AssignedGerenciaSnapshot[]
): AssignedGerenciaSnapshot {
  return snapshots.find((snapshot) => norm(snapshot.assigned_gerencia_label)) ??
    emptyAssignedGerenciaSnapshot();
}

async function resolveAssignedGerenciaSnapshot(
  db: SupabaseClient,
  userId: string,
  assignedPhone: unknown,
  landingId?: string | null,
): Promise<AssignedGerenciaSnapshot> {
  const phone = sanitizePhone(assignedPhone);
  const empty = emptyAssignedGerenciaSnapshot();
  if (!phone) return empty;

  const { data: phoneRows, error: phoneError } = await db
    .from("gerencia_phones")
    .select("gerencia_id,status")
    .eq("phone", phone);
  if (phoneError) {
    console.error("[conversions] resolveAssignedGerenciaSnapshot phone lookup", {
      phone,
      message: phoneError.message,
      details: phoneError.details,
    });
    return empty;
  }

  const rawCandidates = (phoneRows ?? [])
    .map((row: Record<string, unknown>) => ({
      phoneGerenciaId: Number(row.gerencia_id),
      status: norm(row.status),
    }))
    .filter((row) => Number.isFinite(row.phoneGerenciaId));

  if (rawCandidates.length === 0) return empty;

  const gerenciaIds = Array.from(
    new Set(rawCandidates.map((row) => row.phoneGerenciaId)),
  );
  const { data: gerencias, error: gerenciasError } = await db
    .from("gerencias")
    .select("id,nombre,gerencia_id,user_id")
    .eq("user_id", userId)
    .in("id", gerenciaIds);
  if (gerenciasError) {
    console.error(
      "[conversions] resolveAssignedGerenciaSnapshot gerencias lookup",
      {
        phone,
        userId,
        message: gerenciasError.message,
        details: gerenciasError.details,
      },
    );
    return empty;
  }

  const gerenciasById = new Map(
    (gerencias ?? []).map((row: Record<string, unknown>) => [
      Number(row.id),
      row,
    ]),
  );
  const candidates = rawCandidates
    .map((row) => ({
      ...row,
      gerencia: gerenciasById.get(row.phoneGerenciaId) ?? null,
    }))
    .filter((row) => row.gerencia);
  if (candidates.length === 0) return empty;

  let assignedIds = new Set<number>();
  if (landingId) {
    const { data: assignments } = await db
      .from("landings_gerencias")
      .select("gerencia_id")
      .eq("landing_id", landingId);
    assignedIds = new Set(
      (assignments ?? [])
        .map((row: Record<string, unknown>) => Number(row.gerencia_id))
        .filter((id) => Number.isFinite(id)),
    );
  }

  const ranked = [...candidates].sort((a, b) => {
    const aLanding = assignedIds.has(a.phoneGerenciaId) ? 1 : 0;
    const bLanding = assignedIds.has(b.phoneGerenciaId) ? 1 : 0;
    if (aLanding !== bLanding) return bLanding - aLanding;
    const aActive = a.status === "active" ? 1 : 0;
    const bActive = b.status === "active" ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    return a.phoneGerenciaId - b.phoneGerenciaId;
  });

  const selectedGerencia = ranked[0]?.gerencia;
  return selectedGerencia ? buildGerenciaLabel(selectedGerencia) : empty;
}

async function resolveWhatsappCloudApiAssignmentSnapshot(
  db: SupabaseClient,
  userId: string,
  promoCode: string,
): Promise<AssignedGerenciaSnapshot> {
  const empty = emptyAssignedGerenciaSnapshot();
  if (!isFullPromoCode(promoCode)) return empty;

  const { data: assignment, error } = await db
    .from("whatsapp_cloud_api_assignments")
    .select(
      "assigned_gerencia_id,assigned_gerencia_external_id,assigned_gerencia_label",
    )
    .eq("user_id", userId)
    .eq("promo_code", promoCode)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(
      "[conversions] resolveWhatsappCloudApiAssignmentSnapshot lookup",
      { promoCode, message: error.message, details: error.details },
    );
    return empty;
  }

  const assignmentSnapshot = snapshotFromAssignedGerenciaFields(
    assignment as Record<string, unknown> | null,
  );
  const assignedId = assignmentSnapshot.assigned_gerencia_id;
  if (!assignedId) return assignmentSnapshot;

  const { data: gerencia } = await db
    .from("gerencias")
    .select("id,nombre,gerencia_id")
    .eq("user_id", userId)
    .eq("id", assignedId)
    .maybeSingle();
  return gerencia
    ? buildGerenciaLabel(gerencia as Record<string, unknown>)
    : assignmentSnapshot;
}

function snapshotPatch(
  snapshot: AssignedGerenciaSnapshot,
): Record<string, unknown> {
  if (!snapshot.assigned_gerencia_label) return {};
  return {
    assigned_gerencia_id: snapshot.assigned_gerencia_id,
    assigned_gerencia_external_id: snapshot.assigned_gerencia_external_id,
    assigned_gerencia_name: snapshot.assigned_gerencia_name,
    assigned_gerencia_label: snapshot.assigned_gerencia_label,
  };
}

function normalizeCoelsaId(v: unknown): string {
  return norm(v).replace(/\s+/g, "").toUpperCase().slice(0, 120);
}

function normalizeTransactionId(v: unknown): string {
  return norm(v).replace(/\s+/g, "").toUpperCase().slice(0, 120);
}

function purchaseDedupeIdsFromPayload(p: Params): string[] {
  return Array.from(
    new Set([
      normalizeCoelsaId(p.coelsa_id),
      normalizeTransactionId(p.transaction_id),
    ].filter(Boolean)),
  );
}

function emptyEventGerenciaSnapshot(
  agencyId: unknown,
  botPhone: unknown,
  status = "unresolved",
): EventGerenciaSnapshot {
  return {
    gerencia_id: null,
    gerencia_external_id: null,
    gerencia_name: "",
    gerencia_label: "",
    workspace_currency: "",
    bot_phone: sanitizePhone(botPhone),
    agency_id: norm(agencyId),
    resolution_status: status,
  };
}

function eventSnapshotFromGerencia(
  row: Record<string, unknown>,
  agencyId: unknown,
  botPhone: unknown,
  status: string,
): EventGerenciaSnapshot {
  const snapshot = buildGerenciaLabel(row);
  const workspaceCurrency = norm(row.workspace_currency).toUpperCase();
  return {
    gerencia_id: snapshot.assigned_gerencia_id,
    gerencia_external_id: snapshot.assigned_gerencia_external_id,
    gerencia_name: snapshot.assigned_gerencia_name,
    gerencia_label: snapshot.assigned_gerencia_label,
    workspace_currency:
      workspaceCurrency === "ARS" || workspaceCurrency === "PYG"
        ? workspaceCurrency
        : "",
    bot_phone: sanitizePhone(botPhone),
    agency_id: norm(agencyId),
    resolution_status: status,
  };
}

async function resolveEventGerenciaSnapshot(
  db: SupabaseClient,
  userId: string,
  agencyIdValue: unknown,
  botPhoneValue: unknown,
): Promise<EventGerenciaSnapshot> {
  const agencyId = norm(agencyIdValue);
  const botPhone = sanitizePhone(botPhoneValue);
  const numericAgencyId = Number(agencyId);

  let agencyGerencia: Record<string, unknown> | null = null;
  if (agencyId && Number.isInteger(numericAgencyId) && numericAgencyId > 0) {
    const { data: candidates } = await db
      .from("gerencias")
      .select("id,nombre,gerencia_id,workspace_currency")
      .eq("user_id", userId)
      .eq("gerencia_id", numericAgencyId);
    const rows = (candidates ?? []) as Record<string, unknown>[];
    agencyGerencia = rows.find((row) =>
      Number(row.gerencia_id) === numericAgencyId
    ) ?? null;
  }

  let phoneGerencias: Array<{
    status: string;
    gerencia: Record<string, unknown>;
  }> = [];
  if (botPhone) {
    const { data: phoneRows } = await db
      .from("gerencia_phones")
      .select(
        "status,gerencias!inner(id,nombre,gerencia_id,workspace_currency,user_id)",
      )
      .eq("phone", botPhone)
      .eq("gerencias.user_id", userId);
    phoneGerencias = (phoneRows ?? []).map((row: Record<string, unknown>) => {
      const joined = Array.isArray(row.gerencias)
        ? row.gerencias[0]
        : row.gerencias;
      return {
        status: norm(row.status),
        gerencia: (joined ?? {}) as Record<string, unknown>,
      };
    });
  }

  if (agencyGerencia) {
    const agencyInternalId = Number(agencyGerencia.id);
    const phoneMatchesAgency = phoneGerencias.some(
      (candidate) => Number(candidate.gerencia.id) === agencyInternalId,
    );
    const status = !botPhone
      ? "agency_id"
      : phoneGerencias.length === 0
      ? "agency_id_bot_unmapped"
      : phoneMatchesAgency
      ? "agency_id_bot_confirmed"
      : "agency_id_bot_conflict";
    return eventSnapshotFromGerencia(
      agencyGerencia,
      agencyId,
      botPhone,
      status,
    );
  }

  const uniqueByInternalId = new Map<number, typeof phoneGerencias[number]>();
  for (const candidate of phoneGerencias) {
    const id = Number(candidate.gerencia.id);
    if (Number.isInteger(id) && id > 0) uniqueByInternalId.set(id, candidate);
  }
  const uniqueCandidates = Array.from(uniqueByInternalId.values());
  if (uniqueCandidates.length === 1) {
    return eventSnapshotFromGerencia(
      uniqueCandidates[0].gerencia,
      agencyId,
      botPhone,
      agencyId ? "bot_phone_agency_unresolved" : "bot_phone_unique",
    );
  }
  const activeCandidates = uniqueCandidates.filter((candidate) =>
    candidate.status === "active"
  );
  if (activeCandidates.length === 1) {
    return eventSnapshotFromGerencia(
      activeCandidates[0].gerencia,
      agencyId,
      botPhone,
      agencyId
        ? "bot_phone_active_agency_unresolved"
        : "bot_phone_active_unique",
    );
  }

  return emptyEventGerenciaSnapshot(
    agencyId,
    botPhone,
    uniqueCandidates.length > 1 ? "bot_phone_ambiguous" : "unresolved",
  );
}

function eventGerenciaPatch(
  stage: "lead" | "registration" | "purchase",
  snapshot: EventGerenciaSnapshot,
  incomingPromoCode: string,
  attributionStatus: string,
  attributionConversionId?: string | null,
): Record<string, unknown> {
  return {
    [`${stage}_bot_phone`]: snapshot.bot_phone,
    [`${stage}_agency_id`]: snapshot.agency_id,
    [`${stage}_gerencia_id`]: snapshot.gerencia_id,
    [`${stage}_gerencia_external_id`]: snapshot.gerencia_external_id,
    [`${stage}_gerencia_name`]: snapshot.gerencia_name,
    [`${stage}_gerencia_label`]: snapshot.gerencia_label,
    [`${stage}_incoming_promo_code`]: incomingPromoCode,
    [`${stage}_attribution_status`]:
      `${attributionStatus}|gerencia:${snapshot.resolution_status}`,
    [`${stage}_attribution_conversion_id`]: attributionConversionId ?? null,
  };
}

function promoJourneyGerenciaId(
  row: ConversionRow | null | undefined,
): number | null {
  if (!row) return null;
  if (hasContactContext(row)) {
    const assigned = Number(row.assigned_gerencia_id);
    if (Number.isInteger(assigned) && assigned > 0) return assigned;
  }
  const lead = Number(row.lead_gerencia_id);
  if (Number.isInteger(lead) && lead > 0) return lead;
  const purchase = Number(row.purchase_gerencia_id);
  if (Number.isInteger(purchase) && purchase > 0) return purchase;
  const assigned = Number(row.assigned_gerencia_id);
  return Number.isInteger(assigned) && assigned > 0 ? assigned : null;
}

function purchaseLineageMatchesAccount(
  row: ConversionRow,
  accountUsername: string | undefined,
  gerenciaId: number | null,
): boolean {
  if (accountUsername === undefined) return true; // Other event handlers retain their own matching rules.
  if (row.estado === "purchase" && gerenciaId && row.purchase_gerencia_id && row.purchase_gerencia_id !== gerenciaId) {
    return false;
  }
  if (!accountUsername) return true;
  const username = [row.purchase_player_username, row.registration_player_username, row.lead_player_username]
    .map(value => casinoAccountUsername(value, row.phone)).find(Boolean);
  return !username || username === accountUsername;
}

function rowBelongsToGerencia(row: ConversionRow, gerenciaId: number): boolean {
  return [
    row.purchase_gerencia_id,
    row.lead_gerencia_id,
    row.assigned_gerencia_id,
  ].some((value) => Number(value) === gerenciaId);
}

function rowIsTrustedLineageForGerencia(
  row: ConversionRow,
  gerenciaId: number,
): boolean {
  if (!rowBelongsToGerencia(row, gerenciaId)) return false;
  const assignedId = Number(row.assigned_gerencia_id);
  if (
    Number.isInteger(assignedId) &&
    assignedId > 0 &&
    assignedId !== gerenciaId
  ) {
    return false;
  }
  return hasContactContext(row) ||
    Boolean(norm(row.pixel_attribution_conversion_id)) ||
    Boolean(
      norm(row.pixel_attribution_source) &&
        norm(row.pixel_id || row.meta_pixel_id),
    );
}

async function findLatestRowForEventGerencia(
  db: SupabaseClient,
  userId: string,
  phone: string,
  gerenciaId: number | null,
  stage: "lead" | "purchase",
  accountUsername?: string,
  currency?: string,
): Promise<ConversionRow | null> {
  let query = db
    .from("conversions")
    .select("*")
    .eq("user_id", userId)
    .eq("phone", phone)
    .eq("estado", stage)
    .order("created_at", { ascending: false })
    .limit(100);
  if (currency) query = query.eq("currency", currency);
  if (gerenciaId) {
    query = query.or(
      `${stage}_gerencia_id.eq.${gerenciaId},assigned_gerencia_id.eq.${gerenciaId}`,
    );
  }
  const { data } = await query;
  const rows = (data ?? []) as ConversionRow[];
  if (!gerenciaId) return rows[0] ?? null;
  return rows.find((row) => {
    if (!purchaseLineageMatchesAccount(row, accountUsername, gerenciaId)) return false;
    if (stage === "lead" && promoJourneyGerenciaId(row) && promoJourneyGerenciaId(row) !== gerenciaId) return false;
    const eventId = Number(
      stage === "lead" ? row.lead_gerencia_id : row.purchase_gerencia_id,
    );
    const assignedId = Number(row.assigned_gerencia_id);
    return eventId === gerenciaId ||
      (!(Number.isInteger(eventId) && eventId > 0) &&
        assignedId === gerenciaId);
  }) ?? null;
}

async function findLatestTrustedGerenciaLineage(
  db: SupabaseClient,
  userId: string,
  phone: string,
  gerenciaId: number | null,
  accountUsername?: string,
  eventTime?: number,
  currency?: string,
): Promise<ConversionRow | null> {
  if (!gerenciaId) return null;
  let query = db
    .from("conversions")
    .select("*")
    .eq("user_id", userId)
    .eq("phone", phone)
    .or(
      `purchase_gerencia_id.eq.${gerenciaId},lead_gerencia_id.eq.${gerenciaId},assigned_gerencia_id.eq.${gerenciaId}`,
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (currency) query = query.eq("currency", currency);
  const { data } = await query;
  return ((data ?? []) as ConversionRow[]).find(
    (row) =>
      (!eventTime || journeyWasOpen(row, eventTime)) &&
      (!eventTime || row.estado !== "purchase" || Number(row.purchase_event_time || Date.parse(row.created_at ?? "") / 1000) <= eventTime) &&
      purchaseLineageMatchesAccount(row, accountUsername, gerenciaId) &&
      rowIsTrustedLineageForGerencia(row, gerenciaId),
  ) ?? null;
}

function rowRecentEnoughForPhoneFallback(
  row: ConversionRow,
  nowSeconds: number,
  windowSeconds: number,
): boolean {
  const candidates = [
    row.created_at ? Date.parse(row.created_at) / 1000 : 0,
    Number(row.contact_event_time),
  ].filter((value) => Number.isFinite(value) && value > 0);
  const lastActivity = Math.max(0, ...candidates);
  return Boolean(lastActivity) && nowSeconds - lastActivity <= windowSeconds;
}

async function findWhatsappCloudApiContactPhoneFallback(
  db: SupabaseClient,
  input: {
    userId: string;
    phone: string;
    eventGerenciaId: number | null;
    botPhone: string;
    nowSeconds: number;
    windowSeconds: number;
    currency?: string;
  },
): Promise<ConversionRow | null> {
  if (!input.phone) return null;
  if (!input.eventGerenciaId && !input.botPhone) return null;

  let query = db
    .from("conversions")
    .select("*")
    .eq("user_id", input.userId)
    .eq("phone", input.phone)
    .eq("estado", "contact")
    .eq("source_platform", "whatsapp_cloud_api")
    .order("created_at", { ascending: false })
    .limit(50);
  if (input.currency) query = query.eq("currency", input.currency);
  const { data, error } = await query;
  if (error) {
    console.error(
      "[findWhatsappCloudApiContactPhoneFallback]",
      error.message,
    );
    return null;
  }

  return ((data ?? []) as ConversionRow[]).find((candidate) => {
    if (norm(candidate.lead_event_id) || norm(candidate.purchase_event_id)) {
      return false;
    }
    if (
      !rowRecentEnoughForPhoneFallback(
        candidate,
        input.nowSeconds,
        input.windowSeconds,
      )
    ) {
      return false;
    }
    const assignedGerencia = Number(candidate.assigned_gerencia_id);
    const gerenciaMatches = input.eventGerenciaId
      ? assignedGerencia === input.eventGerenciaId
      : false;
    const assignedPhoneMatches = input.botPhone
      ? sanitizePhone(candidate.telefono_asignado) === input.botPhone
      : false;
    return gerenciaMatches || assignedPhoneMatches;
  }) ?? null;
}

function atrioIdsCompatible(
  storedAtrioId: unknown,
  inboundAtrioId: string,
): boolean {
  const stored = norm(storedAtrioId);
  return !stored || !inboundAtrioId || stored === inboundAtrioId;
}

async function findAtrioContactPhoneFallback(
  db: SupabaseClient,
  input: {
    userId: string;
    phone: string;
    atrioId: string;
    nowSeconds: number;
    windowSeconds: number;
    currency?: string;
  },
): Promise<ConversionRow | null> {
  if (!input.phone || !input.atrioId) return null;

  let query = db
    .from("conversions")
    .select("*")
    .eq("user_id", input.userId)
    .eq("phone", input.phone)
    .eq("atrio_id", input.atrioId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (input.currency) query = query.eq("currency", input.currency);
  const { data, error } = await query;
  if (error) {
    console.error("[findAtrioContactPhoneFallback]", error.message);
    return null;
  }

  return ((data ?? []) as ConversionRow[]).find((candidate) => {
    if (norm(candidate.lead_event_id) || norm(candidate.purchase_event_id)) {
      return false;
    }
    return rowRecentEnoughForPhoneFallback(
      candidate,
      input.nowSeconds,
      input.windowSeconds,
    );
  }) ?? null;
}

async function findLatestNamedTrustedGerenciaLineage(
  db: SupabaseClient,
  userId: string,
  phone: string,
  gerenciaId: number | null,
  accountUsername?: string,
  currency?: string,
): Promise<ConversionRow | null> {
  if (!gerenciaId) return null;
  let query = db
    .from("conversions")
    .select("*")
    .eq("user_id", userId)
    .eq("phone", phone)
    .or(
      `purchase_gerencia_id.eq.${gerenciaId},lead_gerencia_id.eq.${gerenciaId},assigned_gerencia_id.eq.${gerenciaId}`,
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (currency) query = query.eq("currency", currency);
  const { data } = await query;
  return ((data ?? []) as ConversionRow[]).find(
    (row) =>
      purchaseLineageMatchesAccount(row, accountUsername, gerenciaId) &&
      rowIsTrustedLineageForGerencia(row, gerenciaId) &&
      Boolean(norm(row.fn) || norm(row.ln)),
  ) ?? null;
}

function lineageNameValue(
  payloadValue: string,
  primaryValue: unknown,
  fallbackValue: unknown,
): string {
  return payloadValue || norm(primaryValue) || norm(fallbackValue);
}

function splitProfileName(fullName: unknown): { fn: string; ln: string } {
  const parts = norm(fullName).split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { fn: parts[0] ?? "", ln: "" };
  return {
    fn: parts.slice(0, -1).join(" "),
    ln: parts[parts.length - 1],
  };
}

async function findWhatsappCloudApiAssignmentLineage(
  db: SupabaseClient,
  userId: string,
  promoCode: string,
): Promise<WhatsappCloudApiAssignmentLineage | null> {
  if (!isFullPromoCode(promoCode)) return null;

  const { data: assignment } = await db
    .from("whatsapp_cloud_api_assignments")
    .select("*")
    .eq("user_id", userId)
    .eq("promo_code", promoCode)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const assignmentRow = assignment as Record<string, unknown> | null;
  if (!assignmentRow?.id) return null;

  const linkedConversionId = norm(assignmentRow.conversion_id);
  if (linkedConversionId) {
    const { data: linked } = await db
      .from("conversions")
      .select("*")
      .eq("user_id", userId)
      .eq("id", linkedConversionId)
      .maybeSingle();
    if (linked) {
      return {
        assignmentId: norm(assignmentRow.id),
        conversionId: linkedConversionId,
        row: linked as ConversionRow,
      };
    }
  }

  const [configResult, contactResult, sessionResult] = await Promise.all([
    db
      .from("whatsapp_cloud_api_configs")
      .select(
        "name,workspace_currency,phone_number_id,meta_messaging_dataset_id",
      )
      .eq("user_id", userId)
      .eq("id", norm(assignmentRow.config_id))
      .maybeSingle(),
    db
      .from("whatsapp_cloud_api_contacts")
      .select("wa_id,phone,profile_name,external_id,first_message_at")
      .eq("user_id", userId)
      .eq("id", norm(assignmentRow.contact_id))
      .maybeSingle(),
    norm(assignmentRow.attribution_session_id)
      ? db
        .from("whatsapp_cloud_api_attribution_sessions")
        .select("ctwa_clid,source_url,source_type,headline,referral")
        .eq("user_id", userId)
        .eq("id", norm(assignmentRow.attribution_session_id))
        .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const configRow = configResult.data as Record<string, unknown> | null;
  const contactRow = contactResult.data as Record<string, unknown> | null;
  const sessionRow = sessionResult.data as Record<string, unknown> | null;
  if (!configRow || !contactRow) return null;

  const phone = sanitizePhone(contactRow.wa_id || contactRow.phone);
  const profileName = norm(contactRow.profile_name);
  const profile = splitProfileName(profileName);
  const workspaceCurrency = normalizeWorkspaceCurrency(
    configRow.workspace_currency,
  );
  const ctwaClid = normalizeCtwaClid(sessionRow?.ctwa_clid);
  const externalId = norm(contactRow.external_id) ||
    (phone
      ? await sha256(`whatsapp_cloud_api:${assignmentRow.config_id}:${phone}`)
      : "");
  const assignedGerenciaId = Number(assignmentRow.assigned_gerencia_id);
  const assignedGerenciaExternalId = Number(
    assignmentRow.assigned_gerencia_external_id,
  );
  const assignedGerenciaLabel = norm(assignmentRow.assigned_gerencia_label);

  const row: ConversionRow = {
    created_at: norm(assignmentRow.created_at),
    landing_id: null,
    user_id: userId,
    landing_name: "WhatsApp Cloud API",
    phone,
    email: "",
    form_fn: "",
    form_ln: "",
    form_email: "",
    form_phone: "",
    cuit_cuil: "",
    fn: profile.fn,
    ln: profile.ln,
    ct: "",
    st: "",
    zip: "",
    country: "",
    fbp: "",
    fbc: "",
    from_meta_ads: Boolean(ctwaClid),
    geo_source: "none",
    meta_pixel_id: "",
    dataset_id: norm(configRow.meta_messaging_dataset_id),
    pixel_attribution_source: "whatsapp_cloud_api_assignment",
    pixel_attribution_conversion_id: null,
    source_platform: "whatsapp_cloud_api",
    ctwa_clid: ctwaClid,
    pixel_id: "",
    contact_event_id: "",
    contact_event_time: null,
    sendContactPixel: false,
    contact_payload_raw: "",
    lead_event_id: "",
    lead_event_time: null,
    lead_payload_raw: "",
    purchase_event_id: "",
    purchase_event_time: null,
    purchase_payload_raw: "",
    client_ip: "",
    agent_user: "",
    device_type: "",
    event_source_url: `whatsapp-cloud-api://${norm(configRow.phone_number_id)}`,
    estado: "contact",
    valor: 0,
    currency: workspaceCurrency || "ARS",
    workspace_resolution_source: "whatsapp_cloud_api_assignment",
    contact_status_capi: "pending_redirect_contact",
    lead_status_capi: "",
    purchase_status_capi: "",
    observaciones: "whatsapp_cloud_api_assignment_context",
    external_id: externalId,
    utm_campaign: "",
    telefono_asignado: sanitizePhone(assignmentRow.assigned_phone),
    assigned_gerencia_id: Number.isInteger(assignedGerenciaId) &&
        assignedGerenciaId > 0
      ? assignedGerenciaId
      : null,
    assigned_gerencia_external_id:
      Number.isInteger(assignedGerenciaExternalId) &&
        assignedGerenciaExternalId > 0
        ? assignedGerenciaExternalId
        : null,
    assigned_gerencia_name: assignedGerenciaLabel,
    assigned_gerencia_label: assignedGerenciaLabel,
    promo_code: promoCode,
    geo_city: "",
    geo_region: "",
    geo_country: "",
  };

  return {
    assignmentId: norm(assignmentRow.id),
    conversionId: "",
    row,
  };
}

async function linkWhatsappCloudApiAssignmentToConversion(
  db: SupabaseClient,
  lineage: WhatsappCloudApiAssignmentLineage | null | undefined,
  conversionId: string,
): Promise<void> {
  if (!lineage?.assignmentId || !conversionId || lineage.conversionId) return;
  await db
    .from("whatsapp_cloud_api_assignments")
    .update({ conversion_id: conversionId })
    .eq("id", lineage.assignmentId)
    .is("conversion_id", null);
}

function leadHasTrustedPromo(row: ConversionRow | null | undefined): boolean {
  if (!row || !isFullPromoCode(row.promo_code)) return false;
  const status = norm(row.lead_attribution_status);
  return hasContactContext(row) && !status.includes("conflict");
}

function purchaseIdempotencyKeysFromPayload(p: Params): string[] {
  const strongIds = purchaseDedupeIdsFromPayload(p);
  // The same opaque payment identifier is intentionally equivalent whether
  // an emitter labels it coelsa_id or transaction_id.
  const keys = strongIds.map((id) => `payment:${id}`);
  const actionEventId = norm(
    p.action_event_id || p.purchase_event_id || p.event_id,
  );
  if (actionEventId) {
    // action_event_id is a stable receipt/event identity supplied by the bot.
    // It remains an alias of the same payment even when Coelsa/transaction are
    // also present or the latest promo_code later changes.
    keys.push(actionEventIdempotencyKey(actionEventId));
  }
  return Array.from(new Set(keys.filter(Boolean)));
}

async function claimPurchaseEvent(
  db: SupabaseClient,
  userId: string,
  p: Params,
): Promise<PurchaseEventClaim> {
  const candidateEventId = generateEventId();
  const protectedBy = purchaseIdempotencyKeysFromPayload(p);
  if (protectedBy.length === 0) {
    const receipt = purchaseIngestRequests.get(db);
    // Even a legacy emitter without a payment ID must resume this particular
    // accepted receipt with one stable claim. Do not fabricate a public ID or
    // change the original payload to provide this internal recovery identity.
    if (receipt) protectedBy.push(receipt.idempotencyKey);
  }
  if (protectedBy.length === 0) {
    return {
      claimed: true,
      claimId: "",
      eventId: candidateEventId,
      conversionId: "",
      status: "unprotected",
      protectedBy,
    };
  }

  const { data, error } = await db.rpc("claim_purchase_event", {
    p_user_id: userId,
    p_idempotency_keys: protectedBy,
    p_candidate_event_id: candidateEventId,
  });
  if (error) {
    throw new Error(
      `No se pudo reservar atomicamente el Purchase: ${error.message}`,
    );
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | Record<string, unknown>
    | null;
  if (!row?.event_id) {
    throw new Error("La reserva atomica de Purchase no devolvio event_id");
  }

  return {
    claimed: row.claimed === true,
    claimId: norm(row.claim_id),
    eventId: norm(row.event_id),
    conversionId: norm(row.conversion_id),
    status: norm(row.claim_status),
    protectedBy,
  };
}

async function completePurchaseEventClaim(
  db: SupabaseClient,
  ctx: ProcessingContext,
  status: InboundStatus,
): Promise<void> {
  if (!ctx.purchaseClaimId) return;
  const { error } = await db.rpc("complete_purchase_event_claim", {
    p_claim_id: ctx.purchaseClaimId,
    p_conversion_id: ctx.conversionId || null,
    p_status: status,
  });
  if (error) {
    // Do not turn an already successful Meta response into an HTTP failure.
    // A stale claim can be reclaimed after five minutes with the same event_id.
    console.error("[completePurchaseEventClaim]", error.message, {
      claim_id: ctx.purchaseClaimId,
      conversion_id: ctx.conversionId,
      status,
    });
  }
}

async function recoverPersistedPurchaseIngest(
  db: SupabaseClient,
  userId: string,
  claim: PurchaseEventClaim,
  ctx?: ProcessingContext,
): Promise<Response | null> {
  if (!purchaseIngestRequests.has(db) || !claim.eventId) return null;
  // A worker may stop after the conversion write but before finalizing either
  // lease. Recover by the original Meta event ID even when there is no Coelsa
  // or transaction ID. Pending CAPI delivery remains owned by its retry worker.
  const { data, error } = await db.from("conversions")
    .select("id")
    .eq("user_id", userId)
    .eq("purchase_event_id", claim.eventId)
    .eq("estado", "purchase")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("purchase_ingest_conversion_recovery_unavailable");
  if (!data?.id) return null;
  if (ctx) {
    ctx.conversionId = data.id;
    ctx.inboxStatus = "deduplicated";
  }
  return textResponse("Purchase ya persistido; conserva su entrega CAPI pendiente", 200);
}

async function traceUnprotectedPurchase(
  db: SupabaseClient,
  userId: string,
  rowId: string,
  p: Params,
  claim: PurchaseEventClaim,
): Promise<void> {
  if (claim.status !== "unprotected" || claim.protectedBy.length > 0) return;

  const { data: current } = await db
    .from("conversions")
    .select("observaciones")
    .eq("id", rowId)
    .single();
  const observaciones = appendObservation(
    norm(current?.observaciones),
    PURCHASE_UNPROTECTED_OBSERVATION,
  );
  const { error: updateError } = await db
    .from("conversions")
    .update({ observaciones })
    .eq("id", rowId);

  await writeLog(
    db,
    userId,
    "claimPurchaseEvent",
    "WARN",
    "Purchase procesado sin identificador estable",
    JSON.stringify({
      row_id: rowId,
      generated_event_id: claim.eventId,
      source_platform: norm(p.source_platform),
      accepted_identifiers: [
        "coelsa_id",
        "transaction_id",
        "action_event_id",
        "purchase_event_id",
        "event_id",
      ],
      observation_persisted: !updateError,
      observation_error: updateError?.message ?? "",
    }),
    rowId,
    undefined,
    undefined,
    safePayloadRaw(p),
    PURCHASE_UNPROTECTED_OBSERVATION,
  );
}

function normalizePromoCode(v: unknown): string {
  const s = norm(v);
  if (!s) return "";
  const lower = s.toLowerCase();
  if (
    lower === "null" ||
    lower === "undefined" ||
    lower === "none" ||
    lower === "n/a" ||
    lower === "na" ||
    s === "-"
  ) return "";
  return s;
}

function isFullPromoCode(v: unknown): boolean {
  const s = norm(v);
  // Flexible expected format: TAG-<alphanumeric suffix>
  // (no hard dependency on fixed suffix length like 12)
  return /^[A-Za-z0-9]+-[A-Za-z0-9]+$/.test(s);
}

function toBool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  const s = String(v ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "on";
}

function deriveNameFromPayload(p: Params): { fn: string; ln: string } {
  const explicitFn = norm(p.fn);
  const explicitLn = norm(p.ln);
  if (explicitFn || explicitLn) {
    return { fn: explicitFn, ln: explicitLn };
  }

  const fullName = norm(p.full_name);
  if (!fullName) return { fn: "", ln: "" };

  // Preferred format: "Apellido, Nombre"
  if (fullName.includes(",")) {
    const [left, ...rest] = fullName.split(",");
    const ln = norm(left);
    const fn = norm(rest.join(","));
    return { fn, ln };
  }

  // Fallback format: "Nombre(s) Apellido(s)" -> last token as ln.
  const parts = fullName.split(/\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1) {
    return { fn: parts[0], ln: "" };
  }

  const ln = parts[parts.length - 1];
  const fn = parts.slice(0, -1).join(" ");
  return { fn, ln };
}

function safePayloadRaw(payload: Params): string {
  try {
    return JSON.stringify(payload).slice(0, 4000);
  } catch {
    return "";
  }
}

function payloadHasExplicitPixel(rawPayload: unknown): boolean {
  const raw = String(rawPayload ?? "").trim();
  if (!raw) return false;
  try {
    const payload = JSON.parse(raw) as Params;
    return Boolean(norm(payload.meta_pixel_id || payload.pixel_id));
  } catch {
    return false;
  }
}

function hasContactContext(row: ConversionRow | null | undefined): boolean {
  if (!row) return false;
  return Boolean(norm(row.contact_event_id) || norm(row.contact_payload_raw));
}

function hasExplicitPixelPayloadContext(
  row: ConversionRow | null | undefined,
): boolean {
  if (!row) return false;
  return (
    payloadHasExplicitPixel(row.contact_payload_raw) ||
    payloadHasExplicitPixel(row.lead_payload_raw) ||
    payloadHasExplicitPixel(row.purchase_payload_raw)
  );
}

function hasTrustedStoredPixelContext(
  row: ConversionRow | null | undefined,
): boolean {
  if (!row) return false;
  return (
    hasContactContext(row) ||
    hasExplicitPixelPayloadContext(row) ||
    norm(row.source_platform).toLowerCase() === "chatrace"
  );
}

function clearUntrustedStoredPixel(row: ConversionRow): ConversionRow {
  const storedPixel = norm(row.pixel_id || row.meta_pixel_id);
  if (!storedPixel || hasTrustedStoredPixelContext(row)) return row;
  return { ...row, meta_pixel_id: "", pixel_id: "" };
}

function configuredPixelIds(
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
): string[] {
  return Array.from(
    new Set(
      [config.pixel_id, ...pixelConfigs.map((pixel) => pixel.pixel_id)]
        .map(norm)
        .filter(Boolean),
    ),
  );
}

async function resolveAndPersistJourneyPixel(
  db: SupabaseClient,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  row: ConversionRow,
  rowId: string,
  input: {
    inboundPixelId?: unknown;
    promoCode?: unknown;
    landingId?: unknown;
    eventTime?: unknown;
    usePurchaseSender?: boolean;
  },
): Promise<
  { row: ConversionRow; attribution: PurchasePixelAttribution | null }
> {
  const attribution = await resolveJourneyPixelAttribution(db, {
    userId: row.user_id,
    inboundPixelId: input.inboundPixelId,
    currentRow: row,
    promoCode: input.promoCode ?? row.promo_code,
    landingId: input.landingId ?? row.landing_id,
    eventTime: input.eventTime,
    usePurchaseSender: input.usePurchaseSender,
    configuredPixelIds: configuredPixelIds(config, pixelConfigs),
  });

  if (!attribution) {
    return {
      row: { ...row, pixel_id: "", meta_pixel_id: "" },
      attribution: null,
    };
  }

  const attributedRow: ConversionRow = {
    ...row,
    pixel_id: attribution.pixelId,
    meta_pixel_id: attribution.pixelId,
    pixel_attribution_source: attribution.source,
    pixel_attribution_conversion_id: attribution.sourceConversionId,
  };

  const { error: attributionError } = await db
    .from("conversions")
    .update({
      pixel_id: attribution.pixelId,
      meta_pixel_id: attribution.pixelId,
      pixel_attribution_source: attribution.source,
      pixel_attribution_conversion_id: attribution.sourceConversionId,
    })
    .eq("id", rowId);
  if (attributionError) throw attributionError;

  await writeLog(
    db,
    row.user_id,
    "resolveJourneyPixelAttribution",
    "INFO",
    "Pixel del recorrido resuelto",
    JSON.stringify({
      pixel_id: attribution.pixelId,
      source: attribution.source,
      source_conversion_id: attribution.sourceConversionId,
      promo_code: norm(input.promoCode ?? row.promo_code),
      landing_id: norm(input.landingId ?? row.landing_id),
    }),
    rowId,
  );

  return { row: attributedRow, attribution };
}

function ensurePayloadEventTime(
  payload: Params,
  receivedEventTime: number,
): Params {
  return withOriginalEventTime(
    payload,
    receivedEventTime,
    canonicalInboundAction(payload.action) ||
      canonicalInboundAction(payload.event_name) || "CONTACT",
  );
}

function sanitizePhone(v: unknown): string {
  return String(v ?? "").replace(/\D/g, "");
}

function sanitizeEmail(v: unknown): string {
  const email = norm(v).toLowerCase();
  if (!email || email.length > 254) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(email)) return "";
  return email;
}

function isPlausibleInternationalPhone(digits: string): boolean {
  return /^\d{10,15}$/.test(digits);
}

function sanitizeContactPhone(
  v: unknown,
  rawCountryCallingCode: unknown,
): string {
  let digits = sanitizePhone(v);
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);

  const countryCallingCode = sanitizePhone(rawCountryCallingCode);
  if (
    countryCallingCode &&
    digits.startsWith(countryCallingCode) &&
    isPlausibleInternationalPhone(digits)
  ) {
    return digits;
  }

  let national = digits.replace(/^0+/, "");
  if (countryCallingCode === "54") {
    national = national.replace(/^15/, "");
    return national.length === 10 ? `54${national}` : "";
  }
  if (countryCallingCode === "595") {
    return national.length === 9 ? `595${national}` : "";
  }

  return isPlausibleInternationalPhone(digits) ? digits : "";
}

function sanitizeCuitCuil(v: unknown): string {
  const digits = String(v ?? "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 11 ? digits.slice(0, 11) : digits;
}

function deriveCuitCuilFromPayload(p: Params): string {
  return sanitizeCuitCuil(
    p.cuit_cuil ??
      p.cuitCuil ??
      p.cuit ??
      p.cuil ??
      p["cuit/cuil"],
  );
}

function normalizeNameKey(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const first = raw.split(/\s+/)[0] ?? "";
  if (!first) return "";
  return first
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z'-]/g, "");
}

function inferSexFromCuitPrefix(
  cuitCuil: string,
): "male" | "female" | "unknown" {
  const digits = sanitizeCuitCuil(cuitCuil);
  const prefix = digits.slice(0, 2);
  if (prefix === "27") return "female";
  if (prefix === "20" || prefix === "23") return "male";
  return "unknown";
}

async function inferSexByNameCatalog(
  db: SupabaseClient,
  firstName: string,
): Promise<"male" | "female" | "unknown"> {
  const nameKey = normalizeNameKey(firstName);
  if (!nameKey) return "unknown";
  const { data, error } = await db
    .from("ar_name_inferred_sex")
    .select("inferred_sex")
    .eq("name_key", nameKey)
    .maybeSingle();
  if (error || !data?.inferred_sex) return "unknown";
  const sx = norm(data.inferred_sex).toLowerCase();
  if (sx === "m") return "male";
  if (sx === "f") return "female";
  return "unknown";
}

async function ensureSexOnRow(
  db: SupabaseClient,
  rowId: string,
  cuitCuil: string,
  firstName: string,
): Promise<void> {
  const fromCuit = inferSexFromCuitPrefix(cuitCuil);
  if (fromCuit !== "unknown") {
    await db
      .from("conversions")
      .update({ inferred_sex: fromCuit, sex_source: "cuit_cuil" })
      .eq("id", rowId);
    return;
  }

  const byName = await inferSexByNameCatalog(db, firstName);
  if (byName !== "unknown") {
    await db
      .from("conversions")
      .update({ inferred_sex: byName, sex_source: "name_catalog" })
      .eq("id", rowId);
    return;
  }

  await db
    .from("conversions")
    .update({ inferred_sex: "unknown", sex_source: "unknown" })
    .eq("id", rowId);
}

function sanitizeIp(v: unknown): string {
  let ip = String(v ?? "").trim();
  if (!ip) return "";
  if (ip.includes(",")) ip = ip.split(",")[0].trim();
  // Strip brackets and IPv6 zone-id if present.
  ip = ip.replace(/^\[|\]$/g, "");
  ip = ip.replace(/%.+$/, "");
  // IPv4 with port (e.g. 1.2.3.4:5678) -> keep only host.
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(":")[0];
  }
  ip = ip.replace(/[^\dA-Fa-f:.]/g, "");
  return ip;
}

function derivePromoCodeFromPayload(p: Params): string {
  return normalizePromoCode(p.promo_code ?? p.promoCode);
}

function isValidPublicIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || b === 168)) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) {
    return false;
  }
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function isLikelyPublicIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (!lower.includes(":")) return false;
  if (!/^[0-9a-f:]+$/.test(lower)) return false;
  if (lower === "::" || lower === "::1") return false;
  if (
    lower.startsWith("fc") || lower.startsWith("fd") ||
    lower.startsWith("fe80:")
  ) return false;
  if (lower.startsWith("ff")) return false;
  if (lower.startsWith("2001:db8:")) return false;
  return lower.includes("::") || lower.split(":").filter(Boolean).length >= 3;
}

function normalizePublicClientIp(rawIp: unknown): string {
  let ip = sanitizeIp(rawIp);
  if (!ip) return "";
  if (!ip.includes(".") && !ip.includes(":") && ip.length === 12) {
    ip = ip.replace(/(\d{3})(\d{3})(\d{3})(\d{3})/, "$1.$2.$3.$4");
  }
  if (
    !ip.includes(".") && !ip.includes(":") && ip.length >= 8 && ip.length <= 11
  ) {
    const m = ip.match(/\d{1,3}/g);
    if (m) ip = m.join(".");
  }
  if (ip.includes(".") && isValidPublicIpv4(ip)) return ip;
  if (ip.includes(":") && isLikelyPublicIpv6(ip)) return ip;
  return "";
}

function isPrivateOrReservedIp(ip: string): boolean {
  return !normalizePublicClientIp(ip);
}

function payloadClientIp(p: Params): string {
  for (const candidate of inboundClientIpCandidates(p)) {
    const normalized = normalizePublicClientIp(candidate);
    if (normalized) return normalized;
  }
  return "";
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split(".").map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  return (((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3]) >>>
    0;
}

function ipv4MatchesCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw] = cidr.split("/");
  const prefix = Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const ipNumber = ipv4ToUint32(ip);
  const networkNumber = ipv4ToUint32(network);
  if (ipNumber == null || networkNumber == null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((ipNumber & mask) >>> 0) === ((networkNumber & mask) >>> 0);
}

function detectMetaCrawlerContact(row: ConversionRow): MetaCrawlerMatch {
  const userAgent = norm(row.agent_user).toLowerCase();
  const matchedUserAgentToken =
    META_CRAWLER_USER_AGENT_TOKENS.find((token) => userAgent.includes(token)) ??
      "";
  if (matchedUserAgentToken) {
    return {
      matched: true,
      reason: "meta_crawler_user_agent",
      clientIp: normalizePublicClientIp(row.client_ip),
      matchedCidr: "",
      matchedUserAgentToken,
    };
  }

  const clientIp = normalizePublicClientIp(row.client_ip);
  const matchedCidr = clientIp.includes(".")
    ? (META_INFRASTRUCTURE_IPV4_CIDRS.find((cidr) =>
      ipv4MatchesCidr(clientIp, cidr)
    ) ?? "")
    : "";

  if (matchedCidr) {
    return {
      matched: true,
      reason: "meta_infrastructure_ip",
      clientIp,
      matchedCidr,
      matchedUserAgentToken: "",
    };
  }

  return {
    matched: false,
    reason: "",
    clientIp,
    matchedCidr: "",
    matchedUserAgentToken: "",
  };
}

function normalizeIpToMeta(rawIp: string): Record<string, string> {
  const ip = normalizePublicClientIp(rawIp);
  if (!ip) return {};
  return { client_ip_address: ip };
}

function generateEventId(): string {
  return sharedGenerateEventId();
}

function sha256(value: string): Promise<string> {
  return sha256Exact(value.trim().toLowerCase());
}

async function sha256Exact(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function appendObservation(current: string, token: string): string {
  const clean = token.trim();
  if (!clean) return current;
  const cur = current.trim();
  if (!cur) return clean;
  const parts = cur.split("|").map((s) => s.trim()).filter(Boolean);
  if (parts.includes(clean)) return cur;
  parts.push(clean);
  return parts.join(" | ");
}

function textResponse(msg: string, status = 200): Response {
  return new Response(msg, {
    status,
    headers: { ...corsHeaders, "Content-Type": "text/plain" },
  });
}

async function skipMetaCapiForWorkspaceConflict(
  db: SupabaseClient,
  row: ConversionRow,
  rowId: string,
  eventName: "Lead" | "Purchase",
  eventId: string,
  guard: WorkspaceGuard,
  payloadRaw: string,
): Promise<void> {
  const statusField = eventName === "Lead"
    ? "lead_status_capi"
    : "purchase_status_capi";
  const retryableField = eventName === "Lead" ? "lead_capi_retryable" : "";
  const observation = guard.observation ||
    `workspace_conflict:primary_${guard.primaryCurrency}_event_gerencia_${guard.eventWorkspace}`;
  const updates: Record<string, unknown> = {
    [statusField]: WORKSPACE_CONFLICT_CAPI_STATUS,
    observaciones: appendObservation(row.observaciones ?? "", observation),
  };
  if (retryableField) updates[retryableField] = false;

  await db.from("conversions").update(updates).eq("id", rowId);
  await writeLog(
    db,
    row.user_id,
    "sendToMetaCAPI",
    "WARN",
    `${eventName} CAPI omitido por conflicto de workspace`,
    JSON.stringify({
      event_name: eventName,
      event_id: eventId,
      row_id: rowId,
      primary_workspace: guard.primaryCurrency,
      primary_source: guard.primarySource,
      event_gerencia_workspace: guard.eventWorkspace,
      phone_prefix_workspace: guard.phoneWorkspace,
      status: WORKSPACE_CONFLICT_CAPI_STATUS,
    }),
    rowId,
    undefined,
    undefined,
    payloadRaw,
    `${eventName} CAPI omitido por conflicto de workspace`,
  );
}

async function insertInboundEvent(
  db: SupabaseClient,
  userId: string,
  landing: LandingRow,
  action: string,
  payload: Params,
): Promise<string | null> {
  const normalizedAction = canonicalInboundAction(action) || "CONTACT";
  const workspaceResolution = await resolveCanonicalWorkspaceResolution(
    db,
    userId,
    payload,
    landing,
  );
  const actionEventId = normalizedAction === "CONTACT"
    ? norm(
      payload.action_event_id || payload.contact_event_id || payload.event_id,
    )
    : norm(payload.action_event_id);
  const receipt = purchaseIngestRequests.get(db);
  const signedLead = normalizedAction === "LEAD" && Boolean(verifiedPbadminContext(payload));
  const { data, error } = await db
    .from("conversion_inbox")
    .insert({
      ...(receipt ? { id: receipt.jobId } : {}),
      ...(receipt ? { purchase_ingest_job_id: receipt.jobId } : {}),
      user_id: userId,
      landing_name: landing.name,
      workspace_currency: workspaceResolution.currency || "ARS",
      action: normalizedAction,
      action_event_id: actionEventId,
      coelsa_id: normalizeCoelsaId(payload.coelsa_id),
      transaction_id: normalizeTransactionId(payload.transaction_id),
      promo_code: normalizePromoCode(payload.promo_code ?? payload.promoCode),
      phone: sanitizePhone(payload.phone),
      ...(signedLead ? { pbadmin_tracking_verified: true } : {}),
      payload_raw: normalizedAction === "PURCHASE" || receipt || signedLead
        ? JSON.stringify(payload)
        : safePayloadRaw(payload),
      status: "received",
    })
    .select("id")
    .single();
  if (receipt && (error || !data?.id)) {
    if (error?.code === "23505") {
      // Resume this receipt's existing inbox after an interrupted attempt. The
      // fallback retains the legacy unique action+promo identity when an older
      // synchronous delivery already created its inbox. Never take a payload ID.
      const { data: own, error: ownError } = await db.from("conversion_inbox")
        .select("id").eq("id", receipt.jobId).eq("user_id", userId)
        .eq("action", normalizedAction).maybeSingle();
      if (ownError) throw new Error("purchase_ingest_inbox_recovery_unavailable");
      if (own?.id) return own.id;
      if (actionEventId) {
        const { data: previous, error: previousError } = await db.from("conversion_inbox")
          .select("id").eq("user_id", userId).eq("action", normalizedAction)
          .eq("action_event_id", actionEventId)
          .eq("promo_code", normalizePromoCode(payload.promo_code ?? payload.promoCode))
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (previousError) throw new Error("purchase_ingest_inbox_recovery_unavailable");
        if (previous?.id) return previous.id;
      }
    }
    throw new Error("purchase_ingest_inbox_persistence_failed");
  }
  return data?.id ?? null;
}

async function findPurchaseByDedupeIds(
  db: SupabaseClient,
  userId: string,
  dedupeIds: string[],
): Promise<{ id: string; purchase_event_id: string; estado: string } | null> {
  const ids = Array.from(
    new Set(dedupeIds.map((id) => norm(id)).filter(Boolean)),
  );
  if (ids.length === 0) return null;

  const [byCoelsa, byTransaction] = await Promise.all([
    db
      .from("conversions")
      .select("id, purchase_event_id, estado")
      .eq("user_id", userId)
      .in("purchase_coelsa_id", ids)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("conversions")
      .select("id, purchase_event_id, estado")
      .eq("user_id", userId)
      .in("purchase_transaction_id", ids)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const data = byCoelsa.data ?? byTransaction.data;
  return (data as
    | { id: string; purchase_event_id: string; estado: string }
    | null) ?? null;
}

async function findInboundByActionEventId(
  db: SupabaseClient,
  userId: string,
  action: string,
  actionEventId: string,
): Promise<
  | {
    id: string;
    status: InboundStatus;
    http_status: number | null;
    response_body: string;
    promo_code: string | null;
  }
  | null
> {
  if (!actionEventId) return null;
  const { data } = await db
    .from("conversion_inbox")
    .select("id, status, http_status, response_body, promo_code")
    .eq("user_id", userId)
    .eq("action", action)
    .eq("action_event_id", actionEventId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as
    | {
      id: string;
      status: InboundStatus;
      http_status: number | null;
      response_body: string;
      promo_code: string | null;
    }
    | null) ?? null;
}

async function findInboundByActionEventIdAndPromo(
  db: SupabaseClient,
  userId: string,
  action: string,
  actionEventId: string,
  promoCode: string,
): Promise<
  | {
    id: string;
    status: InboundStatus;
    http_status: number | null;
    response_body: string;
    promo_code: string | null;
  }
  | null
> {
  if (!actionEventId || !promoCode) return null;
  const { data } = await db
    .from("conversion_inbox")
    .select("id, status, http_status, response_body, promo_code")
    .eq("user_id", userId)
    .eq("action", action)
    .eq("action_event_id", actionEventId)
    .eq("promo_code", promoCode)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as
    | {
      id: string;
      status: InboundStatus;
      http_status: number | null;
      response_body: string;
      promo_code: string | null;
    }
    | null) ?? null;
}

async function finalizeInboundEvent(
  db: SupabaseClient,
  inboxId: string | null,
  status: InboundStatus,
  httpStatus: number,
  responseBody: string,
  conversionId?: string,
  promoCode?: string,
  strict = false,
): Promise<void> {
  if (!inboxId) {
    if (strict) throw new Error("purchase_ingest_inbox_missing");
    return;
  }
  let workspaceCurrency = "";
  if (conversionId) {
    const { data } = await db
      .from("conversions")
      .select("currency")
      .eq("id", conversionId)
      .maybeSingle();
    workspaceCurrency = normalizeWorkspaceCurrency(
      (data as { currency?: string | null } | null)?.currency,
    );
  }
  const updates: Record<string, unknown> = {
    status,
    http_status: httpStatus,
    response_body: (responseBody ?? "").slice(0, 4000),
    conversion_id: conversionId ?? null,
    processed_at: new Date().toISOString(),
  };
  if (workspaceCurrency) {
    updates.workspace_currency = workspaceCurrency;
  }
  if (isFullPromoCode(promoCode)) {
    updates.promo_code = promoCode;
  }
  if (strict) {
    // If this is an older unique inbox row, preserve its historic raw payload.
    // An authenticated deferred replay reads this receipt's complete payload.
    updates.purchase_ingest_job_id = purchaseIngestRequests.get(db)?.jobId;
  }
  const update = db.from("conversion_inbox").update(updates).eq("id", inboxId);
  if (strict) {
    const { data, error } = await update
      .eq("user_id", purchaseIngestRequests.get(db)?.userId ?? "")
      .select("id").maybeSingle();
    if (error || !data?.id) throw new Error("purchase_ingest_inbox_finalization_failed");
  } else {
    await update;
  }
}

async function findDeferredLeadInboundByPhone(
  db: SupabaseClient,
  userId: string,
  phone: string,
  agencyId?: string,
  botPhone?: string,
): Promise<{ id: string; created_at: string } | null> {
  if (!phone) return null;
  const { data } = await db
    .from("conversion_inbox")
    .select("id, created_at, payload_raw")
    .eq("user_id", userId)
    .eq("action", "LEAD")
    .eq("status", "deferred")
    .eq("phone", phone)
    .order("created_at", { ascending: true })
    .limit(20);
  const candidates = (data ?? []) as Array<{
    id: string;
    created_at: string;
    payload_raw?: string | null;
  }>;
  const cleanAgencyId = norm(agencyId);
  const cleanBotPhone = sanitizePhone(botPhone);
  if (!cleanAgencyId && !cleanBotPhone) return candidates[0] ?? null;

  for (const candidate of candidates) {
    let payload: Params = {};
    try {
      payload = JSON.parse(norm(candidate.payload_raw) || "{}") as Params;
    } catch {
      continue;
    }
    const candidateAgencyId = norm(payload.agency_id);
    const candidateBotPhone = sanitizePhone(payload.bot_phone);
    if (
      (cleanAgencyId && candidateAgencyId &&
        cleanAgencyId === candidateAgencyId) ||
      (cleanBotPhone && candidateBotPhone &&
        cleanBotPhone === candidateBotPhone)
    ) {
      return { id: candidate.id, created_at: candidate.created_at };
    }
  }
  return null;
}

async function writeLog(
  db: SupabaseClient,
  userId: string,
  fn: string,
  level: string,
  message: string,
  detail: string = "",
  conversionId?: string,
  payloadMeta?: string,
  responseMeta?: string,
  payloadReceived?: string,
  result?: string,
  transport?: MetaTransportLogFields,
): Promise<boolean> {
  const diagnostics = requestDiagnostics.get(db);
  if (diagnostics) detail = diagnostics.annotateDetail(detail);
  const workspaceCurrency = await resolveWorkspaceCurrencyForLog(
    db,
    userId,
    conversionId,
    payloadReceived,
  );
  const maxAttempts = 3;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await db.from("conversion_logs").insert({
        user_id: userId,
        conversion_id: conversionId ?? null,
        workspace_currency: workspaceCurrency,
        function_name: fn,
        level,
        message,
        detail: detail.slice(0, 4000),
        payload_received: (payloadReceived ?? "").slice(0, 20000),
        result: (result ?? detail ?? "").slice(0, 4000),
        payload_meta: (payloadMeta ?? "").slice(0, 20000),
        response_meta: (responseMeta ?? "").slice(0, 20000),
        ...transport,
      });
      return true;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 120 * attempt));
      }
    }
  }
  console.error("[writeLog] failed after retries", {
    function_name: fn,
    level,
    message,
    conversion_id: conversionId ?? null,
    error: String(lastError),
  });
  return false;
}

async function resolveWorkspaceCurrencyForLog(
  db: SupabaseClient,
  userId: string,
  conversionId?: string,
  payloadReceived?: string,
): Promise<string> {
  if (conversionId) {
    const { data } = await db
      .from("conversions")
      .select("currency")
      .eq("id", conversionId)
      .maybeSingle();
    const conversionWorkspace = normalizeWorkspaceCurrency(data?.currency);
    if (conversionWorkspace) return conversionWorkspace;
  }

  let params: Params = {};
  const rawPayload = norm(payloadReceived);
  if (rawPayload) {
    try {
      const parsed = JSON.parse(rawPayload);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        params = parsed as Params;
      }
    } catch {
      params = {};
    }
  }

  const explicitWorkspace = workspaceCurrencyFromParams(params);
  if (explicitWorkspace) return explicitWorkspace;

  const eventGerencia = await resolveEventGerenciaSnapshot(
    db,
    userId,
    params.agency_id,
    params.bot_phone,
  );
  if (eventGerencia.workspace_currency) return eventGerencia.workspace_currency;

  const promoWorkspace = await workspaceCurrencyFromPromoTag(
    db,
    userId,
    params.promo_code ?? params.promoCode,
  );
  if (promoWorkspace) return promoWorkspace;

  const phoneWorkspace = workspaceCurrencyFromCustomerPhone(params);
  if (phoneWorkspace) return phoneWorkspace;

  const landing = await resolveLandingForInbound(
    db,
    userId,
    params,
    norm(params.landing_name ?? params.landingName ?? params.name),
  );
  return landingWorkspaceCurrency(landing) || "ARS";
}

async function lookupGeoByIp(rawIp: string): Promise<GeoResult | null> {
  const ip = sanitizeIp(rawIp);
  if (!ip || isPrivateOrReservedIp(ip)) return null;
  const url = `https://ipapi.co/${encodeURIComponent(ip)}/json/`;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "landing-builder-capi/1.0",
        Accept: "application/json",
      },
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const json = await res.json();
    if (json.error) return null;
    const city = norm(json.city);
    const region = norm(json.region || json.region_name);
    const countryName = norm(json.country_name || json.country);
    const zip = norm(json.postal || json.zip);
    return {
      geo_city: city,
      geo_region: region,
      geo_country: countryName,
      ct: city,
      st: region,
      country: countryName,
      zip,
    };
  } catch {
    return null;
  }
}

function resolveGeoForPayload(p: Params): GeoResult {
  return {
    geo_city: norm(p.geo_city || p.ct),
    geo_region: norm(p.geo_region || p.st),
    geo_country: norm(p.geo_country || p.country),
    ct: norm(p.ct || p.geo_city),
    st: norm(p.st || p.geo_region),
    country: norm(p.country || p.geo_country),
    zip: norm(p.zip),
  };
}

function hasPayloadGeo(geo: GeoResult): boolean {
  return Boolean(
    geo.ct || geo.st || geo.country || geo.zip || geo.geo_city ||
      geo.geo_region || geo.geo_country,
  );
}

function normalizeArNationalDigits(phone: string): string {
  let d = sanitizePhone(phone);
  if (!d) return "";
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9")) d = d.slice(1);
  return d;
}

function sanitizeLocalidadFromPhonePrefix(raw: unknown): string {
  const base = norm(raw);
  if (!base) return "";
  // Ej: "SAN MARTIN (PROV. MENDOZA)" -> "SAN MARTIN"
  const noParens = base.replace(/\s*\([^)]*\)/g, "");
  return noParens.replace(/\s{2,}/g, " ").trim();
}

async function lookupGeoByPhonePrefix(
  db: SupabaseClient,
  rawPhone: string,
): Promise<GeoResult | null> {
  const national = normalizeArNationalDigits(rawPhone);
  if (!national || national.length < 2) return null;

  const prefixes: string[] = [];
  for (let len = 2; len <= 5; len++) {
    if (national.length >= len) prefixes.push(national.slice(0, len));
  }
  if (!prefixes.length) return null;

  const { data, error } = await db
    .from("ar_phone_area_codes")
    .select("codigo_de_area, localidad, provincia, zip_exacto, zip_aproximado")
    .in("codigo_de_area", prefixes);

  if (error || !data || data.length === 0) return null;

  const picked = [...data]
    .map((r) => ({
      codigo_de_area: norm((r as Record<string, unknown>).codigo_de_area),
      localidad: sanitizeLocalidadFromPhonePrefix(
        (r as Record<string, unknown>).localidad,
      ),
      provincia: norm((r as Record<string, unknown>).provincia),
      zip_exacto: norm((r as Record<string, unknown>).zip_exacto),
      zip_aproximado: norm((r as Record<string, unknown>).zip_aproximado),
    }))
    .sort((a, b) => b.codigo_de_area.length - a.codigo_de_area.length)[0];

  if (!picked?.codigo_de_area) return null;

  const city = picked.localidad;
  const region = picked.provincia;
  const zip = picked.zip_exacto || picked.zip_aproximado;
  return {
    geo_city: city,
    geo_region: region,
    geo_country: "Argentina",
    ct: city,
    st: region,
    country: "Argentina",
    zip,
  };
}

async function ensureGeoOnRow(
  db: SupabaseClient,
  rowId: string,
  phone: string,
  clientIp: string,
  currentGeo: {
    ct: string;
    st: string;
    country: string;
    zip: string;
    geo_city: string;
    geo_region: string;
    geo_country: string;
  },
  currentGeoSource: string,
  config: ConversionsConfig,
): Promise<void> {
  const sourceNow = norm(currentGeoSource).toLowerCase();
  if (sourceNow === "payload") return;

  const needsGeo = config.geo_fill_only_when_missing
    ? (!currentGeo.geo_city || !currentGeo.geo_region ||
      !currentGeo.geo_country || !currentGeo.ct || !currentGeo.st ||
      !currentGeo.country)
    : true;
  if (!needsGeo) return;

  if (config.geo_use_ipapi) {
    const ip = sanitizeIp(clientIp);
    if (ip && !isPrivateOrReservedIp(ip)) {
      const looked = await lookupGeoByIp(ip);
      if (looked) {
        const finalGeo = config.geo_fill_only_when_missing
          ? {
            geo_city: currentGeo.geo_city || looked.geo_city,
            geo_region: currentGeo.geo_region || looked.geo_region,
            geo_country: currentGeo.geo_country || looked.geo_country,
            ct: currentGeo.ct || looked.ct,
            st: currentGeo.st || looked.st,
            country: currentGeo.country || looked.country,
            zip: currentGeo.zip || looked.zip,
            geo_source: "ip",
          }
          : {
            geo_city: looked.geo_city || currentGeo.geo_city,
            geo_region: looked.geo_region || currentGeo.geo_region,
            geo_country: looked.geo_country || currentGeo.geo_country,
            ct: looked.ct || currentGeo.ct,
            st: looked.st || currentGeo.st,
            country: looked.country || currentGeo.country,
            zip: looked.zip || currentGeo.zip,
            geo_source: "ip",
          };
        await db.from("conversions").update(finalGeo).eq("id", rowId);
        return;
      }
    }
  }

  const byPhone = await lookupGeoByPhonePrefix(db, phone);
  if (!byPhone) {
    if (!sourceNow) {
      await db.from("conversions").update({ geo_source: "none" }).eq(
        "id",
        rowId,
      );
    }
    return;
  }

  const finalGeo = config.geo_fill_only_when_missing
    ? {
      geo_city: currentGeo.geo_city || byPhone.geo_city,
      geo_region: currentGeo.geo_region || byPhone.geo_region,
      geo_country: currentGeo.geo_country || byPhone.geo_country,
      ct: currentGeo.ct || byPhone.ct,
      st: currentGeo.st || byPhone.st,
      country: currentGeo.country || byPhone.country,
      zip: currentGeo.zip || byPhone.zip,
      geo_source: "phone_prefix",
    }
    : {
      geo_city: byPhone.geo_city || currentGeo.geo_city,
      geo_region: byPhone.geo_region || currentGeo.geo_region,
      geo_country: byPhone.geo_country || currentGeo.geo_country,
      ct: byPhone.ct || currentGeo.ct,
      st: byPhone.st || currentGeo.st,
      country: byPhone.country || currentGeo.country,
      zip: byPhone.zip || currentGeo.zip,
      geo_source: "phone_prefix",
    };
  await db.from("conversions").update(finalGeo).eq("id", rowId);
}

function resolveEffectiveConfigForPixel(
  baseConfig: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  preferredPixelId?: string,
): ConversionsConfig {
  const preferred = norm(preferredPixelId);
  const byPixel = preferred
    ? pixelConfigs.find((pc) => norm(pc.pixel_id) === preferred)
    : null;
  const byDefault = pixelConfigs.find((pc) => pc.is_default);
  const picked = byPixel ?? byDefault ?? null;
  if (!picked) return baseConfig;
  const legacyPurchaseEnabled = picked.send_purchase_capi !== false;

  return {
    ...baseConfig,
    pixel_id: norm(picked.pixel_id) || baseConfig.pixel_id,
    meta_access_token: norm(picked.meta_access_token) ||
      baseConfig.meta_access_token,
    meta_currency: norm(picked.meta_currency) || baseConfig.meta_currency,
    meta_api_version: norm(picked.meta_api_version) ||
      baseConfig.meta_api_version,
    send_contact_capi: Boolean(picked.send_contact_capi),
    send_lead_capi: picked.send_lead_capi !== false,
    send_complete_registration_capi:
      picked.send_complete_registration_capi === true,
    meta_ads_only_capi: Boolean(picked.meta_ads_only_capi),
    include_purchase_type_capi: picked.include_purchase_type_capi !== false,
    send_first_purchase_capi: picked.send_first_purchase_capi ??
      legacyPurchaseEnabled,
    send_repeat_purchase_capi: picked.send_repeat_purchase_capi ??
      legacyPurchaseEnabled,
    repeat_purchase_capi_window_days:
      picked.repeat_purchase_capi_window_days ?? null,
    repeat_purchase_capi_calendar_timezone: picked.repeat_purchase_capi_calendar_timezone ?? null,
    purchase_capi_min_amount_enabled:
      picked.purchase_capi_min_amount_enabled === true,
    purchase_capi_min_amount: picked.purchase_capi_min_amount ?? 0,
    send_purchase_capi: legacyPurchaseEnabled,
    send_geo_capi: picked.send_geo_capi !== false,
    geo_use_ipapi: Boolean(picked.geo_use_ipapi),
    geo_fill_only_when_missing: Boolean(picked.geo_fill_only_when_missing),
  };
}

function resolveCurrencyForPixel(
  baseConfig: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  pixelId?: string,
  fallbackCurrency: unknown = "ARS",
  options: { preferFallbackWithoutPixel?: boolean } = {},
): string {
  const preferredPixel = norm(pixelId);
  const matchedPixel = preferredPixel
    ? pixelConfigs.find((pixel) => norm(pixel.pixel_id) === preferredPixel)
    : null;
  if (matchedPixel) {
    return normalizeCurrencyCode(
      matchedPixel.meta_currency,
      fallbackCurrency,
    );
  }

  const normalizedFallback = String(fallbackCurrency ?? "").trim()
    .toUpperCase();
  if (preferredPixel && normalizedFallback) {
    return normalizeCurrencyCode(normalizedFallback, baseConfig.meta_currency);
  }
  if (
    !preferredPixel && normalizedFallback && options.preferFallbackWithoutPixel
  ) {
    return normalizeCurrencyCode(normalizedFallback, baseConfig.meta_currency);
  }

  const defaultPixel = pixelConfigs.find((pixel) => pixel.is_default);
  return normalizeCurrencyCode(
    defaultPixel?.meta_currency ?? baseConfig.meta_currency,
    fallbackCurrency,
  );
}

function resolveConversionRowCurrency(
  baseConfig: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  pixelId: string | undefined,
  workspaceCurrency: unknown,
  fallbackCurrency: unknown = "ARS",
): string {
  const resolvedWorkspace = normalizeWorkspaceCurrency(workspaceCurrency);
  if (resolvedWorkspace) return resolvedWorkspace;
  return resolveCurrencyForPixel(
    baseConfig,
    pixelConfigs,
    pixelId,
    fallbackCurrency,
  );
}

function landingWorkspaceCurrency(landing: LandingRow): string {
  const currency = norm(landing.workspace_currency).toUpperCase();
  return currency === "PYG" ? "PYG" : currency === "ARS" ? "ARS" : "";
}

function normalizeWorkspaceCurrency(value: unknown): string {
  const currency = norm(value).toUpperCase();
  return currency === "PYG" || currency === "ARS" ? currency : "";
}

function workspaceCurrencyFromParams(params: Params): string {
  return normalizeWorkspaceCurrency(
    params.workspace_currency || params.currency,
  );
}

function workspaceCurrencyFromCustomerPhone(params: Params): string {
  const phone = sanitizePhone(
    params.phone || params.player_username || params.form_phone,
  );
  if (phone.startsWith("595")) return "PYG";
  if (phone.startsWith("549") || phone.startsWith("54")) return "ARS";
  return "";
}

function promoCodePrefix(promoCode: unknown): string {
  const promo = normalizePromoCode(promoCode);
  const dashIndex = promo.indexOf("-");
  return dashIndex > 0 ? promo.slice(0, dashIndex) : "";
}

async function workspaceCurrencyFromPromoTag(
  db: SupabaseClient,
  userId: string,
  promoCode: unknown,
): Promise<string> {
  const prefix = promoCodePrefix(promoCode);
  if (!prefix) return "";
  const { data } = await db
    .from("landings")
    .select("workspace_currency")
    .eq("user_id", userId)
    .eq("landing_tag", prefix)
    .limit(2);
  const currencies = Array.from(
    new Set(
      ((data ?? []) as Array<{ workspace_currency?: string | null }>)
        .map((row) => normalizeWorkspaceCurrency(row.workspace_currency))
        .filter(Boolean),
    ),
  );
  return currencies.length === 1 ? currencies[0] : "";
}

async function workspaceCurrencyFromConversionLineage(
  db: SupabaseClient,
  userId: string,
  rows: Array<ConversionRow | null | undefined>,
): Promise<string> {
  const landingIds = Array.from(
    new Set(
      rows.map((row) => norm(row?.landing_id)).filter(Boolean),
    ),
  );
  if (landingIds.length > 0) {
    const { data } = await db
      .from("landings")
      .select("workspace_currency")
      .eq("user_id", userId)
      .in("id", landingIds)
      .limit(2);
    const currencies = Array.from(
      new Set(
        ((data ?? []) as Array<{ workspace_currency?: string | null }>)
          .map((row) => normalizeWorkspaceCurrency(row.workspace_currency))
          .filter(Boolean),
      ),
    );
    if (currencies.length === 1) return currencies[0];
  }

  const gerenciaIds = Array.from(
    new Set(
      rows.flatMap((row) => [
        Number(row?.purchase_gerencia_id),
        Number(row?.lead_gerencia_id),
        Number(row?.assigned_gerencia_id),
      ]).filter((id) => Number.isInteger(id) && id > 0),
    ),
  );
  if (gerenciaIds.length > 0) {
    const { data } = await db
      .from("gerencias")
      .select("workspace_currency")
      .eq("user_id", userId)
      .in("id", gerenciaIds)
      .limit(2);
    const currencies = Array.from(
      new Set(
        ((data ?? []) as Array<{ workspace_currency?: string | null }>)
          .map((row) => normalizeWorkspaceCurrency(row.workspace_currency))
          .filter(Boolean),
      ),
    );
    if (currencies.length === 1) return currencies[0];
  }

  const rowCurrencies = Array.from(
    new Set(
      rows.map((row) => normalizeWorkspaceCurrency(row?.currency)).filter(
        Boolean,
      ),
    ),
  );
  return rowCurrencies.length === 1 ? rowCurrencies[0] : "";
}

function workspaceResolutionFromTrustedRows(
  rows: Array<ConversionRow | null | undefined>,
): WorkspaceResolution | null {
  const trustedSources = new Set([
    "payload",
    "landing",
    "lineage",
    "promo_tag",
    "whatsapp_cloud_api_assignment",
  ]);
  for (const row of rows) {
    const currency = normalizeWorkspaceCurrency(row?.currency);
    const source = norm(row?.workspace_resolution_source).toLowerCase();
    if (currency && trustedSources.has(source)) {
      return { currency, source };
    }
  }
  return null;
}

function evaluateWorkspaceGuard(
  resolution: WorkspaceResolution,
  params: Params,
  eventGerencia?: EventGerenciaSnapshot | null,
): WorkspaceGuard {
  const primaryCurrency = normalizeWorkspaceCurrency(resolution.currency);
  const primarySource = norm(resolution.source) || "legacy_default";
  const eventWorkspace = normalizeWorkspaceCurrency(
    eventGerencia?.workspace_currency,
  );
  const phoneWorkspace = workspaceCurrencyFromCustomerPhone(params);

  if (!primaryCurrency) {
    return {
      conflict: false,
      verified: false,
      observation: "",
      primaryCurrency: "",
      primarySource,
      eventWorkspace,
      phoneWorkspace,
    };
  }

  if (eventWorkspace) {
    if (eventWorkspace === primaryCurrency) {
      return {
        conflict: false,
        verified: primarySource !== "event_gerencia",
        observation: primarySource === "event_gerencia"
          ? ""
          : "workspace_verified:event_gerencia",
        primaryCurrency,
        primarySource,
        eventWorkspace,
        phoneWorkspace,
      };
    }
    return {
      conflict: true,
      verified: false,
      observation:
        `workspace_conflict:primary_${primaryCurrency}_event_gerencia_${eventWorkspace}`,
      primaryCurrency,
      primarySource,
      eventWorkspace,
      phoneWorkspace,
    };
  }

  if (phoneWorkspace && phoneWorkspace !== primaryCurrency) {
    return {
      conflict: true,
      verified: false,
      observation:
        `workspace_conflict:primary_${primaryCurrency}_phone_prefix_${phoneWorkspace}`,
      primaryCurrency,
      primarySource,
      eventWorkspace,
      phoneWorkspace,
    };
  }

  if (phoneWorkspace && phoneWorkspace === primaryCurrency) {
    return {
      conflict: false,
      verified: primarySource !== "phone_prefix",
      observation: primarySource === "phone_prefix"
        ? ""
        : "workspace_verified:phone_prefix",
      primaryCurrency,
      primarySource,
      eventWorkspace,
      phoneWorkspace,
    };
  }

  return {
    conflict: false,
    verified: false,
    observation: "",
    primaryCurrency,
    primarySource,
    eventWorkspace,
    phoneWorkspace,
  };
}

async function resolveGuardedWorkspaceResolution(
  db: SupabaseClient,
  userId: string,
  params: Params,
  landing: LandingRow,
  options: {
    eventGerencia?: EventGerenciaSnapshot | null;
    rows?: Array<ConversionRow | null | undefined>;
    promoCode?: string;
  } = {},
): Promise<{ resolution: WorkspaceResolution; guard: WorkspaceGuard }> {
  const resolution = await resolveCanonicalWorkspaceResolution(
    db,
    userId,
    params,
    landing,
    { ...options, preferLineage: true },
  );
  return {
    resolution,
    guard: evaluateWorkspaceGuard(resolution, params, options.eventGerencia),
  };
}

async function resolveCanonicalWorkspaceCurrency(
  db: SupabaseClient,
  userId: string,
  params: Params,
  landing: LandingRow,
  options: {
    eventGerencia?: EventGerenciaSnapshot | null;
    rows?: Array<ConversionRow | null | undefined>;
    promoCode?: string;
  } = {},
): Promise<string> {
  return (await resolveCanonicalWorkspaceResolution(
    db,
    userId,
    params,
    landing,
    options,
  )).currency;
}

async function resolveCanonicalWorkspaceResolution(
  db: SupabaseClient,
  userId: string,
  params: Params,
  landing: LandingRow,
  options: {
    eventGerencia?: EventGerenciaSnapshot | null;
    rows?: Array<ConversionRow | null | undefined>;
    promoCode?: string;
    preferLineage?: boolean;
  } = {},
): Promise<WorkspaceResolution> {
  if (options.preferLineage) {
    const trustedRowResolution = workspaceResolutionFromTrustedRows(
      options.rows ?? [],
    );
    if (trustedRowResolution) return trustedRowResolution;
  }

  const explicit = workspaceCurrencyFromParams(params);
  if (explicit) return { currency: explicit, source: "payload" };

  if (!options.preferLineage) {
    const trustedRowResolution = workspaceResolutionFromTrustedRows(
      options.rows ?? [],
    );
    if (trustedRowResolution) return trustedRowResolution;
  }

  const eventWorkspace = normalizeWorkspaceCurrency(
    options.eventGerencia?.workspace_currency,
  );
  const lineageWorkspace = await workspaceCurrencyFromConversionLineage(
    db,
    userId,
    options.rows ?? [],
  );
  if (lineageWorkspace) {
    return { currency: lineageWorkspace, source: "lineage" };
  }

  const promoWorkspace = await workspaceCurrencyFromPromoTag(
    db,
    userId,
    options.promoCode ?? params.promo_code ?? params.promoCode,
  );
  if (promoWorkspace) return { currency: promoWorkspace, source: "promo_tag" };

  if (eventWorkspace) {
    return { currency: eventWorkspace, source: "event_gerencia" };
  }

  const phoneWorkspace = workspaceCurrencyFromCustomerPhone(params);
  if (phoneWorkspace) {
    return { currency: phoneWorkspace, source: "phone_prefix" };
  }

  const landingWorkspace = landingWorkspaceCurrency(landing);
  if (landingWorkspace) {
    return { currency: landingWorkspace, source: "landing" };
  }

  return { currency: "", source: "legacy_default" };
}

function resolveContactCurrency(
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  pixelId: string,
  landing: LandingRow,
  params: Params,
): string {
  const explicitCurrency = norm(params.currency || params.workspace_currency)
    .toUpperCase();
  if (explicitCurrency === "ARS" || explicitCurrency === "PYG") {
    return explicitCurrency;
  }
  const workspaceCurrency = landingWorkspaceCurrency(landing);
  if (workspaceCurrency) return workspaceCurrency;
  return resolveCurrencyForPixel(config, pixelConfigs, pixelId);
}

function resolveContactWorkspaceResolution(
  landing: LandingRow,
  params: Params,
): WorkspaceResolution {
  const explicitCurrency = norm(params.currency || params.workspace_currency)
    .toUpperCase();
  if (explicitCurrency === "ARS" || explicitCurrency === "PYG") {
    if (
      norm(params.source_platform).toLowerCase() === "whatsapp_cloud_api" ||
      norm(params.whatsapp_cloud_api_config_id)
    ) {
      return {
        currency: explicitCurrency,
        source: "whatsapp_cloud_api_assignment",
      };
    }
    return { currency: explicitCurrency, source: "payload" };
  }
  const workspaceCurrency = landingWorkspaceCurrency(landing);
  if (workspaceCurrency) {
    return { currency: workspaceCurrency, source: "landing" };
  }
  const phoneWorkspace = workspaceCurrencyFromCustomerPhone(params);
  if (phoneWorkspace) {
    return { currency: phoneWorkspace, source: "phone_prefix" };
  }
  return { currency: "", source: "pixel_config" };
}

function isAtrioLandingContact(params: Params) {
  return params.source_platform === "landing" && params.cta_destination === "atrio";
}

async function resolveLandingForInbound(
  db: SupabaseClient,
  userId: string,
  params: Params,
  landingName: string,
): Promise<LandingRow> {
  const landingId = norm(params.landing_id || params.landingId);
  const action = canonicalInboundAction(params.action) ||
    canonicalInboundAction(params.event_name) || "CONTACT";
  const loadAttributionScope = action === "CONTACT" &&
    (hasLandingAttributionV2(params) ||
      (userId === WHATSAPP_LANDING_PILOT_OWNER && isAtrioLandingContact(params)));
  const select = "id, name, user_id, workspace_currency" +
    (loadAttributionScope ? ", pixel_id, landing_config" : "");

  if (landingId) {
    const { data } = await db
      .from("landings")
      .select(select)
      .eq("user_id", userId)
      .eq("id", landingId)
      .maybeSingle();
    if (data) return { ...(data as unknown as LandingRow), attribution_scope_resolved: true };
  }

  if (landingName) {
    const { data } = await db
      .from("landings")
      .select(select)
      .eq("user_id", userId)
      .eq("name", landingName)
      .maybeSingle();
    if (data) return { ...(data as unknown as LandingRow), attribution_scope_resolved: true };
  }

  return { id: landingId, name: landingName, user_id: userId };
}

type InboundTenantGuardResult =
  | { allowed: true }
  | {
    allowed: false;
    signal: TenantOwnershipSignalKind;
    reason: "foreign_owner" | "unregistered" | "invalid_format";
    unavailable?: false;
  }
  | {
    allowed: false;
    signal: "ownership_lookup";
    reason: "lookup_failed";
    unavailable: true;
  };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function ownerIdsFromRows(
  rows: Array<Record<string, unknown>> | null | undefined,
): string[] {
  return Array.from(
    new Set((rows ?? []).map((row) => norm(row.user_id)).filter(Boolean)),
  );
}

async function validateInboundTenantOwnership(
  db: SupabaseClient,
  receiverUserId: string,
  params: Params,
): Promise<InboundTenantGuardResult> {
  const promoCode = derivePromoCodeFromPayload(params);
  if (promoCode && !isFullPromoCode(promoCode)) {
    return {
      allowed: false,
      signal: "promo_code",
      reason: "invalid_format",
    };
  }
  const promoPrefix = promoCodePrefix(promoCode);

  const agencyId = norm(params.agency_id);
  const numericAgencyId = Number(agencyId);
  if (
    agencyId &&
    (!Number.isInteger(numericAgencyId) || numericAgencyId <= 0)
  ) {
    return {
      allowed: false,
      signal: "gerencia",
      reason: "invalid_format",
    };
  }

  const botPhone = sanitizePhone(params.bot_phone);
  const landingId = norm(params.landing_id ?? params.landingId);
  if (landingId && !UUID_PATTERN.test(landingId)) {
    return {
      allowed: false,
      signal: "landing_id",
      reason: "invalid_format",
    };
  }
  const landingName = norm(
    params.landing_name ?? params.landingName,
  );

  const emptyLookup = Promise.resolve({ data: [], error: null });
  const [promoLookup, gerenciaLookup, botLookup, landingIdLookup, nameLookup] =
    await Promise.all([
      promoPrefix
        ? db.from("landings").select("user_id").ilike(
          "landing_tag",
          promoPrefix,
        )
        : emptyLookup,
      agencyId
        ? db.from("gerencias").select("user_id").eq(
          "gerencia_id",
          numericAgencyId,
        )
        : emptyLookup,
      botPhone
        ? db.from("gerencia_phones").select(
          "gerencias!gerencia_phones_gerencia_id_fkey!inner(user_id)",
        ).eq("phone", botPhone)
        : emptyLookup,
      landingId
        ? db.from("landings").select("user_id").eq("id", landingId)
        : emptyLookup,
      landingName
        ? db.from("landings").select("user_id").eq("name", landingName)
        : emptyLookup,
    ]);

  const failedLookup = [
    promoLookup,
    gerenciaLookup,
    botLookup,
    landingIdLookup,
    nameLookup,
  ].find((lookup) => lookup.error);
  if (failedLookup?.error) {
    console.error("[conversions] inbound tenant ownership lookup failed", {
      message: failedLookup.error.message,
      code: failedLookup.error.code,
    });
    return {
      allowed: false,
      signal: "ownership_lookup",
      reason: "lookup_failed",
      unavailable: true,
    };
  }

  const botOwnerIds = Array.from(
    new Set(
      ((botLookup.data ?? []) as Array<Record<string, unknown>>).flatMap(
        (row) => {
          const joined = Array.isArray(row.gerencias)
            ? row.gerencias
            : [row.gerencias];
          return joined.map((gerencia) =>
            norm((gerencia as Record<string, unknown> | null)?.user_id)
          ).filter(Boolean);
        },
      ),
    ),
  );

  const signals: TenantOwnershipSignal[] = [];
  if (promoPrefix) {
    signals.push({
      kind: "promo_code",
      ownerUserIds: ownerIdsFromRows(
        promoLookup.data as Array<Record<string, unknown>>,
      ),
      rejectWhenUnregistered: false,
    });
  }
  if (agencyId) {
    signals.push({
      kind: "gerencia",
      ownerUserIds: ownerIdsFromRows(
        gerenciaLookup.data as Array<Record<string, unknown>>,
      ),
      rejectWhenUnregistered: false,
    });
  }
  if (landingId) {
    signals.push({
      kind: "landing_id",
      ownerUserIds: ownerIdsFromRows(
        landingIdLookup.data as Array<Record<string, unknown>>,
      ),
      rejectWhenUnregistered: true,
    });
  }
  if (botPhone) {
    signals.push({
      kind: "bot_phone",
      ownerUserIds: botOwnerIds,
      rejectWhenUnregistered: false,
    });
  }
  if (landingName) {
    signals.push({
      kind: "landing_name",
      ownerUserIds: ownerIdsFromRows(
        nameLookup.data as Array<Record<string, unknown>>,
      ),
      rejectWhenUnregistered: false,
    });
  }

  return evaluateInboundTenantOwnership({ receiverUserId, signals });
}

function resolvePurchaseType(
  row: Pick<ConversionRow, "purchase_type">,
  customData?: Record<string, unknown>,
): "first" | "repeat" {
  return row.purchase_type ?? (customData?.purchase_type === "repeat" ? "repeat" : "first");
}

async function resolveChatraceCapiConfig(
  db: SupabaseClient,
  userId: string,
): Promise<ChatraceCapiConfig | null> {
  const { data } = await db
    .from("chatrace_client_configs")
    .select(
      "active, send_meta_capi_events, send_business_messaging_purchase_capi, whatsapp_business_account_id, meta_messaging_dataset_id, meta_messaging_access_token, meta_pixel_id",
    )
    .eq("user_id", userId)
    .maybeSingle();
  return data ? data as ChatraceCapiConfig : null;
}

function whatsappCloudApiPhoneNumberIdFromSourceUrl(value: unknown): string {
  const raw = norm(value);
  const prefix = "whatsapp-cloud-api://";
  if (!raw.toLowerCase().startsWith(prefix)) return "";
  return raw.slice(prefix.length).replace(/^\/+/, "").split(/[/?#]/)[0].trim();
}

async function resolveWhatsappCloudApiCapiConfig(
  db: SupabaseClient,
  row: Pick<ConversionRow, "user_id" | "event_source_url">,
): Promise<WhatsappCloudApiCapiConfig | null> {
  const phoneNumberId = whatsappCloudApiPhoneNumberIdFromSourceUrl(
    row.event_source_url,
  );
  let query = db
    .from("whatsapp_cloud_api_configs")
    .select(
      "active, phone_number_id, whatsapp_business_account_id, meta_messaging_dataset_id, enrich_business_messaging_user_data, send_business_messaging_purchase_type_capi, meta_access_token, meta_api_version",
    )
    .eq("user_id", row.user_id);

  if (phoneNumberId) {
    query = query.eq("phone_number_id", phoneNumberId);
  } else {
    query = query.order("updated_at", {
      ascending: false,
    }).limit(1);
  }

  const { data, error } = await query.maybeSingle();
  if (error) {
    console.error(
      "[conversions] whatsapp_cloud_api config lookup failed",
      error.message,
    );
    return null;
  }
  return data ? data as WhatsappCloudApiCapiConfig : null;
}

async function sendToMetaCAPI(
  db: SupabaseClient,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  row: ConversionRow,
  rowId: string,
  eventName: "Contact" | "Lead" | "CompleteRegistration" | "Purchase",
  eventId: string,
  eventTime: number,
  customData?: Record<string, unknown>,
  overrideTestEventCode?: string,
  options: {
    allowPixelFallback?: boolean;
    pixelFallbackDisabledReason?: string;
  } = {},
): Promise<boolean> {
  if (eventName === "Purchase") row = { ...row, ...purchasePlayerNames(row) };
  if (row.meta_origin_evidence?.version !== 1) {
    const origin = metaOriginPatch({}, row);
    const { error } = await db.from("conversions").update(origin).eq("id", rowId);
    if (error) throw error;
    row = { ...row, ...origin };
  }
  if ((eventName === "Lead" || eventName === "CompleteRegistration") && normalizedSourcePlatform(row.source_platform) !== "whatsapp_cloud_api") {
    const raw = eventName === "Lead" ? row.lead_payload_raw : row.registration_payload_raw;
    let inbound: Params = {};
    try { inbound = JSON.parse(String(raw || "{}")); } catch { /* Legacy incomplete raw envelope. */ }
    const resolved = await resolveAndPersistJourneyPixel(db, config, pixelConfigs, row, rowId, {
      inboundPixelId: inbound.meta_pixel_id || inbound.pixel_id,
      promoCode: row.promo_code, landingId: row.landing_id,
      eventTime,
    });
    row = resolved.row;
    options = { ...options, allowPixelFallback: false, pixelFallbackDisabledReason: "no_trusted_journey_pixel" };
  }
  const delivery = capiEventStorage(eventName, row);
  if (!workspaceCapiEnabled(config, row.currency)) {
    const statusField = delivery.statusField;
    const retryable = eventName === "Contact" ? { contact_capi_retryable: false }
      : eventName === "Lead" ? { lead_capi_retryable: false } : {};
    await db.from("conversions").update({ [statusField]: WORKSPACE_CAPI_DISABLED_STATUS, ...retryable }).eq("id", rowId);
    await writeLog(db, row.user_id, "sendToMetaCAPI", "INFO", "Meta CAPI desactivado para el workspace",
      JSON.stringify({ workspace: normalizeCurrencyCode(row.currency, config.meta_currency), event_name: delivery.eventName }), rowId);
    return true; // An intentional skip is processed successfully, like other CAPI filters.
  }
  const sourcePlatform = normalizedSourcePlatform(row.source_platform);
  const isChatrace = sourcePlatform === "chatrace";
  const isWhatsappCloudApi = sourcePlatform === "whatsapp_cloud_api";
  const chatraceConfig = isChatrace
    ? await resolveChatraceCapiConfig(db, row.user_id)
    : null;
  const whatsappCloudApiConfig = isWhatsappCloudApi
    ? await resolveWhatsappCloudApiCapiConfig(db, row)
    : null;
  const rowPixel = norm(row.pixel_id || row.meta_pixel_id);
  const chatracePixelId = isChatrace && !rowPixel
    ? norm(chatraceConfig?.meta_pixel_id)
    : "";
  const preferredPixelId = rowPixel || chatracePixelId;
  const allowPixelFallback = options.allowPixelFallback !== false;
  let effectiveConfig = preferredPixelId || allowPixelFallback
    ? resolveEffectiveConfigForPixel(config, pixelConfigs, preferredPixelId)
    : { ...config, pixel_id: "" };
  const defaultPixel = norm(pixelConfigs.find((pc) => pc.is_default)?.pixel_id);
  const statusField = delivery.statusField;
  const retryableField = eventName === "Contact"
    ? "contact_capi_retryable"
    : eventName === "Lead"
    ? "lead_capi_retryable"
    : "";
  const purchaseType = eventName === "Purchase"
    ? resolvePurchaseType(row, customData)
    : null;

  const okMsg = delivery.eventName === "Contact"
    ? "CONTACT OK"
    : delivery.eventName === "Lead"
    ? "LEAD OK"
    : delivery.eventName === "CompleteRegistration"
    ? "COMPLETEREGISTRATION OK"
    : purchaseType === "repeat"
    ? "PURCHASE REPEAT OK"
    : "PURCHASE OK";

  const errMsg = delivery.eventName === "Contact"
    ? "ERROR CONTACT"
    : delivery.eventName === "Lead"
    ? "ERROR LEAD"
    : delivery.eventName === "CompleteRegistration"
    ? "ERROR COMPLETEREGISTRATION"
    : "ERROR PURCHASE";

  // A saved landing pixel may exist only on the account, alongside a different default pixel.
  const useBaseLandingPixel = preferredPixelId === norm(config.pixel_id) &&
    preferredPixelId !== norm(effectiveConfig.pixel_id);
  const landingPurchaseCandidate = eventName === "Purchase" &&
      (useBaseLandingPixel || preferredPixelId === norm(effectiveConfig.pixel_id))
    ? scopedLandingPurchaseOptions(row, preferredPixelId) : undefined;

  async function skipPurchaseBelowMinimum(landingPurchase?: typeof landingPurchaseCandidate): Promise<boolean> {
    const { decision: minimumDecision, currencyChange } = resolveLandingPurchaseMinimum(
      effectiveConfig, landingPurchase, row.valor, row.currency,
    );
    if (currencyChange) {
      await writeLog(db, row.user_id, "sendToMetaCAPI", "WARN",
        "Meta CAPI Purchase usa el mínimo del píxel por cambio de moneda",
        JSON.stringify({ pixel_id: preferredPixelId, ...currencyChange }), rowId);
    }
    if (!minimumDecision.enabled) {
      const skippedMsg = "PURCHASE CAPI OMITIDO POR MONTO MINIMO";
      const { data: current } = await db.from("conversions").select(
        "observaciones",
      ).eq("id", rowId).single();
      await db.from("conversions").update({
        purchase_status_capi: "skipped_purchase_below_min_amount",
        observaciones: appendObservation(
          current?.observaciones ?? "",
          skippedMsg,
        ),
      }).eq("id", rowId);
      await writeLog(
        db,
        row.user_id,
        "sendToMetaCAPI",
        "INFO",
        "Meta CAPI Purchase omitido por monto minimo",
        JSON.stringify({
          event_name: delivery.eventName,
          row_id: rowId,
          event_id: eventId,
          source_platform: sourcePlatform,
          amount: minimumDecision.amount,
          currency: minimumDecision.currency,
          threshold: minimumDecision.threshold,
          reason: minimumDecision.reason,
        }),
        rowId,
        undefined,
        undefined,
        row.purchase_payload_raw,
        skippedMsg,
      );
      return true;
    }
    return false;
  }

  // Keep the historical skip order when no landing policy can apply.
  if (eventName === "Purchase" && !landingPurchaseCandidate && await skipPurchaseBelowMinimum()) return true;

  if (eventName === "Contact") {
    const metaCrawlerMatch = detectMetaCrawlerContact(row);
    if (metaCrawlerMatch.matched) {
      const { data: current } = await db.from("conversions").select(
        "observaciones",
      ).eq("id", rowId).single();
      const obs = appendObservation(
        current?.observaciones ?? "",
        META_CRAWLER_CONTACT_OBSERVATION.replace(/\bCONTACT\b/g, delivery.eventName.toUpperCase()),
      );
      const updates: Record<string, unknown> = {
        [statusField]: META_CRAWLER_CONTACT_STATUS,
        observaciones: obs,
      };
      if (retryableField) updates[retryableField] = false;
      await db.from("conversions").update(updates).eq("id", rowId);
      await writeLog(
        db,
        row.user_id,
        "sendToMetaCAPI",
        "INFO",
        "Contact CAPI omitido por crawler de Meta",
        JSON.stringify({
          event_name: delivery.eventName,
          row_id: rowId,
          event_id: eventId,
          source_platform: sourcePlatform,
          reason: metaCrawlerMatch.reason,
          client_ip: metaCrawlerMatch.clientIp,
          matched_cidr: metaCrawlerMatch.matchedCidr,
          matched_user_agent_token: metaCrawlerMatch.matchedUserAgentToken,
          user_agent: row.agent_user,
          geo_country: row.geo_country || row.country,
          geo_region: row.geo_region || row.st,
          geo_city: row.geo_city || row.ct,
        }),
        rowId,
        undefined,
        undefined,
        row.contact_payload_raw,
        "Contact CAPI omitido por crawler de Meta",
      );
      return true;
    }
  }

  if (
    isChatrace &&
    (chatraceConfig?.active === false ||
      chatraceConfig?.send_meta_capi_events === false)
  ) {
    const skippedMsg =
      `${delivery.eventName.toUpperCase()} CAPI OMITIDO CHATRACE DESACTIVADO`;
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const obs = appendObservation(current?.observaciones ?? "", skippedMsg);
    const updates: Record<string, unknown> = {
      [statusField]: "skipped_chatrace_capi_disabled",
      observaciones: obs,
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "INFO",
      "Meta CAPI omitido por config Chatrace",
      JSON.stringify({
        event_name: delivery.eventName,
        source_platform: row.source_platform,
      }),
      rowId,
      undefined,
      undefined,
      undefined,
      "Meta CAPI Chatrace desactivado",
    );
    return true;
  }

  let purchaseCapiRoute: "" | "website" | "business_messaging" =
    row.purchase_capi_route === "website" ||
      row.purchase_capi_route === "business_messaging"
      ? row.purchase_capi_route
      : "";
  let purchaseCapiRouteReason = norm(row.purchase_capi_route_reason);
  const ctwaClid = normalizeCtwaClid(row.ctwa_clid);
  const businessMessagingConfig = isChatrace
    ? {
      enabled: chatraceConfig?.send_business_messaging_purchase_capi === true,
      datasetId: norm(chatraceConfig?.meta_messaging_dataset_id),
      wabaId: norm(chatraceConfig?.whatsapp_business_account_id),
      accessToken: norm(chatraceConfig?.meta_messaging_access_token),
      apiVersion: effectiveConfig.meta_api_version,
      enrichUserData: false,
      includePurchaseType: false,
      source: "chatrace",
    }
    : isWhatsappCloudApi
    ? {
      enabled: true,
      datasetId: norm(whatsappCloudApiConfig?.meta_messaging_dataset_id),
      wabaId: norm(whatsappCloudApiConfig?.whatsapp_business_account_id),
      accessToken: norm(whatsappCloudApiConfig?.meta_access_token),
      apiVersion: norm(whatsappCloudApiConfig?.meta_api_version) ||
        effectiveConfig.meta_api_version,
      enrichUserData:
        whatsappCloudApiConfig?.enrich_business_messaging_user_data === true,
      includePurchaseType:
        whatsappCloudApiConfig?.send_business_messaging_purchase_type_capi ===
          true,
      source: "whatsapp_cloud_api",
    }
    : {
      enabled: false,
      datasetId: "",
      wabaId: "",
      accessToken: "",
      apiVersion: effectiveConfig.meta_api_version,
      enrichUserData: false,
      includePurchaseType: false,
      source: sourcePlatform || "unknown",
    };
  const businessMessagingConfigured = Boolean(
    businessMessagingConfig.wabaId &&
      businessMessagingConfig.datasetId &&
      businessMessagingConfig.accessToken,
  );

  const shouldReevaluateLegacyWhatsappCloudApiRoute =
    eventName === "Purchase" &&
    isWhatsappCloudApi &&
    purchaseCapiRoute === "website" &&
    Boolean(ctwaClid) &&
    (
      !purchaseCapiRouteReason ||
      purchaseCapiRouteReason === "source_not_chatrace" ||
      purchaseCapiRouteReason === "source_not_click_to_whatsapp"
    );

  const purchaseRouteResolved = eventName === "Purchase" && (!purchaseCapiRoute || shouldReevaluateLegacyWhatsappCloudApiRoute);
  if (purchaseRouteResolved) {
    const decision = resolvePurchaseCapiRoute({
      source_platform: sourcePlatform,
      business_messaging_enabled: businessMessagingConfig.enabled,
      business_messaging_configured: businessMessagingConfigured,
      ctwa_clid: ctwaClid,
    });
    purchaseCapiRoute = decision.route;
    purchaseCapiRouteReason = decision.reason;
  }
  const landingPurchase = purchaseCapiRoute === "business_messaging" ? undefined : landingPurchaseCandidate;
  if (landingPurchase && useBaseLandingPixel) effectiveConfig = config;
  const purchaseConfig = landingPurchase ? { ...effectiveConfig, ...landingPurchase } : effectiveConfig;
  if (landingPurchaseCandidate && await skipPurchaseBelowMinimum(landingPurchase)) return true;

  if (purchaseRouteResolved) {
    await db.from("conversions").update({
      purchase_capi_route: purchaseCapiRoute,
      purchase_capi_route_reason: purchaseCapiRouteReason,
    }).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "INFO",
      "Ruta Purchase CAPI fijada",
      JSON.stringify({
        route: purchaseCapiRoute,
        reason: purchaseCapiRouteReason,
        source_platform: sourcePlatform,
        has_ctwa_clid: Boolean(ctwaClid),
        business_messaging_enabled: businessMessagingConfig.enabled,
        business_messaging_configured: businessMessagingConfigured,
        business_messaging_source: businessMessagingConfig.source,
      }),
      rowId,
    );
  }
  const leadCapiRouteDecision = eventName === "Lead"
    ? resolvePurchaseCapiRoute({
      source_platform: sourcePlatform,
      business_messaging_enabled: businessMessagingConfig.enabled,
      business_messaging_configured: businessMessagingConfigured,
      ctwa_clid: ctwaClid,
    })
    : null;
  const useBusinessMessaging =
    (eventName === "Purchase" && purchaseCapiRoute === "business_messaging") ||
    (eventName === "Lead" &&
      leadCapiRouteDecision?.route === "business_messaging");
  if (
    eventName === "Lead" &&
    isWhatsappCloudApi &&
    !useBusinessMessaging
  ) {
    const reason = leadCapiRouteDecision?.reason ?? "unknown";
    const skippedMsg = reason === "missing_ctwa_clid"
      ? "LEAD CAPI OMITIDO SIN CTWA_CLID"
      : "ERROR LEAD NO CONFIG";
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const updates: Record<string, unknown> = {
      [statusField]: reason === "missing_ctwa_clid"
        ? "skipped_missing_ctwa_clid"
        : "error",
      observaciones: appendObservation(
        current?.observaciones ?? "",
        skippedMsg,
      ),
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      reason === "missing_ctwa_clid" ? "WARN" : "ERROR",
      "Lead WhatsApp Cloud API no enviado por Business Messaging",
      JSON.stringify({
        reason,
        has_ctwa_clid: Boolean(ctwaClid),
        has_waba: Boolean(businessMessagingConfig.wabaId),
        has_dataset: Boolean(businessMessagingConfig.datasetId),
        has_token: Boolean(businessMessagingConfig.accessToken),
      }),
      rowId,
      undefined,
      undefined,
      row.lead_payload_raw,
      skippedMsg,
    );
    return reason === "missing_ctwa_clid";
  }
  if (
    eventName === "Purchase" &&
    isWhatsappCloudApi &&
    !useBusinessMessaging
  ) {
    const reason = purchaseCapiRouteReason || "unknown";
    const skippedMsg = reason === "missing_ctwa_clid"
      ? "PURCHASE CAPI OMITIDO SIN CTWA_CLID"
      : "ERROR PURCHASE NO CONFIG";
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    await db.from("conversions").update({
      purchase_status_capi: reason === "missing_ctwa_clid"
        ? "skipped_missing_ctwa_clid"
        : "error",
      observaciones: appendObservation(
        current?.observaciones ?? "",
        skippedMsg,
      ),
    }).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      reason === "missing_ctwa_clid" ? "WARN" : "ERROR",
      "Purchase WhatsApp Cloud API no enviado por Business Messaging",
      JSON.stringify({
        reason,
        has_ctwa_clid: Boolean(ctwaClid),
        has_waba: Boolean(businessMessagingConfig.wabaId),
        has_dataset: Boolean(businessMessagingConfig.datasetId),
        has_token: Boolean(businessMessagingConfig.accessToken),
      }),
      rowId,
      undefined,
      undefined,
      row.purchase_payload_raw,
      skippedMsg,
    );
    return reason === "missing_ctwa_clid";
  }
  if (shouldSkipCapiForNonMetaOrigin(effectiveConfig, row)) {
    const skippedMsg =
      `${delivery.eventName.toUpperCase()} CAPI OMITIDO ORIGEN NO META ADS`;
    const { data: current } = await db
      .from("conversions")
      .select("observaciones")
      .eq("id", rowId)
      .single();
    const obs = appendObservation(current?.observaciones ?? "", skippedMsg);
    const updates: Record<string, unknown> = {
      [statusField]: "skipped_not_meta_ads",
      observaciones: obs,
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "INFO",
      "Meta CAPI omitido por politica de origen",
      JSON.stringify({
        event_name: delivery.eventName,
        row_id: rowId,
        from_meta_ads: row.from_meta_ads === true,
        pixel_id: effectiveConfig.pixel_id,
      }),
      rowId,
      undefined,
      undefined,
      eventName === "Contact"
        ? row.contact_payload_raw
        : eventName === "Lead"
        ? row.lead_payload_raw
        : eventName === "CompleteRegistration"
        ? row.registration_payload_raw
        : row.purchase_payload_raw,
      skippedMsg,
    );
    return true;
  }
  if (!useBusinessMessaging && !preferredPixelId && !allowPixelFallback) {
    const skippedMsg = eventName === "Contact"
      ? "CONTACT CAPI OMITIDO SIN PIXEL CONFIABLE"
      : eventName === "Lead"
      ? "LEAD CAPI OMITIDO SIN PIXEL CONFIABLE"
      : eventName === "CompleteRegistration"
      ? "COMPLETEREGISTRATION CAPI OMITIDO SIN PIXEL CONFIABLE"
      : "PURCHASE CAPI OMITIDO SIN PIXEL CONFIABLE";
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const obs = appendObservation(current?.observaciones ?? "", skippedMsg);
    const updates: Record<string, unknown> = {
      [statusField]: "skipped_no_trusted_pixel",
      observaciones: obs,
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "WARN",
      "Meta CAPI omitido: pixel fallback deshabilitado",
      JSON.stringify({
        event_name: delivery.eventName,
        row_id: rowId,
        reason: options.pixelFallbackDisabledReason ||
          "pixel_fallback_disabled",
        source_platform: sourcePlatform,
      }),
      rowId,
    );
    return true;
  }
  const purchaseCapiDecision = eventName === "Purchase" && purchaseType !== null
    ? resolvePurchaseCapiDecision(
      useBusinessMessaging
        ? { ...purchaseConfig, include_purchase_type_capi: true }
        : purchaseConfig,
      purchaseType,
    )
    : null;
  if (
    purchaseCapiDecision?.enabled &&
    purchaseCapiDecision.includePurchaseType &&
    purchaseConfig.include_purchase_type_capi !== false &&
    purchaseType === "repeat" &&
    (purchaseConfig.repeat_purchase_capi_window_days != null || purchaseConfig.repeat_purchase_capi_calendar_timezone != null)
  ) {
    let firstPurchaseEventTime: number | null = null;
    try {
      firstPurchaseEventTime = await findFirstPurchaseEventTime(
        db,
        row.user_id,
        row.phone,
        row.currency,
        rowId,
        row,
      );
    } catch (error) {
      await db.from("conversions").update({ purchase_status_capi: "error" })
        .eq("id", rowId);
      await writeLog(db, row.user_id, "sendToMetaCAPI", "ERROR",
        `No se pudo consultar la primera carga para Repeat CAPI: ${String(error)}`,
        JSON.stringify({ row_id: rowId }), rowId);
      return false;
    }
    const windowDecision = resolveRepeatPurchaseCapiWindowDecision(
      purchaseConfig.repeat_purchase_capi_window_days,
      firstPurchaseEventTime,
      eventTime,
      purchaseConfig.repeat_purchase_capi_calendar_timezone,
    );
    if (!windowDecision.enabled) {
      const rejection = repeatWindowRejection(windowDecision.reason, { ...row, purchase_event_time: eventTime });
      const { data: current } = await db.from("conversions")
        .select("observaciones").eq("id", rowId).single();
      const { data: scheduled, error: scheduleError } = await db.from("conversions").update({
        purchase_status_capi: rejection.status,
        repeat_anchor_due_at: rejection.retryAt ?? null,
        observaciones: appendObservation(
          current?.observaciones ?? "",
          rejection.note,
        ),
      }).eq("id", rowId).eq("user_id", row.user_id).eq("purchase_event_id", eventId)
        .in("purchase_status_capi", ["", "error"]).is("atrio_purchase_capi_claims", null).is("repeat_anchor_due_at", null)
        .select("id").maybeSingle();
      if (scheduleError) throw Error("Repeat Purchase schedule unavailable");
      // A concurrent claim or schedule already owns this row.
      if (scheduled?.id !== rowId) return rejection.definitive;
      await writeLog(db, row.user_id, "sendToMetaCAPI",
        rejection.definitive ? "INFO" : "ERROR", rejection.note,
        JSON.stringify({
          row_id: rowId,
          pixel_id: effectiveConfig.pixel_id,
          window_days: purchaseConfig.repeat_purchase_capi_window_days,
          calendar_timezone: purchaseConfig.repeat_purchase_capi_calendar_timezone,
          first_event_time: firstPurchaseEventTime,
          repeat_event_time: eventTime,
          retry_at: rejection.retryAt,
          reason: windowDecision.reason,
        }), rowId);
      return rejection.definitive;
    }
  }
  const eventDisabledByPixelConfig =
    (eventName === "Lead" && effectiveConfig.send_lead_capi === false) ||
    (
      eventName === "CompleteRegistration" &&
      effectiveConfig.send_complete_registration_capi !== true
    ) ||
    (
      eventName === "Purchase" &&
      purchaseCapiDecision !== null &&
      !purchaseCapiDecision.enabled
    );
  if (eventDisabledByPixelConfig) {
    const skippedMsg = eventName === "Lead"
      ? "LEAD CAPI OMITIDO CONFIG DESACTIVADA"
      : eventName === "CompleteRegistration"
      ? "COMPLETEREGISTRATION CAPI OMITIDO CONFIG DESACTIVADA"
      : purchaseCapiDecision?.reason === "purchase_disabled"
      ? "PURCHASE CAPI OMITIDO CONFIG DESACTIVADA"
      : `${
        purchaseType === "repeat" ? "REPEAT" : "FIRST"
      } PURCHASE CAPI OMITIDO CONFIG DESACTIVADA`;
    const skippedStatus = eventName === "Lead"
      ? "skipped_lead_capi_disabled"
      : eventName === "CompleteRegistration"
      ? "skipped_registration_capi_disabled"
      : purchaseCapiDecision?.reason === "purchase_disabled"
      ? "skipped_purchase_capi_disabled"
      : purchaseType === "repeat"
      ? "skipped_repeat_purchase_capi_disabled"
      : "skipped_first_purchase_capi_disabled";
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const obs = appendObservation(current?.observaciones ?? "", skippedMsg);
    const updates: Record<string, unknown> = {
      [statusField]: skippedStatus,
      observaciones: obs,
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "INFO",
      "Meta CAPI omitido por config del pixel",
      JSON.stringify({
        event_name: delivery.eventName,
        row_id: rowId,
        pixel_id: effectiveConfig.pixel_id,
        source_platform: sourcePlatform,
        purchase_type: purchaseType,
        purchase_capi_mode: purchaseCapiDecision?.includePurchaseType
          ? "segmented"
          : "standard",
        reason: purchaseCapiDecision?.reason,
      }),
      rowId,
      undefined,
      undefined,
      eventName === "Lead"
        ? row.lead_payload_raw
        : eventName === "CompleteRegistration"
        ? row.registration_payload_raw
        : row.purchase_payload_raw,
      skippedMsg,
    );
    return true;
  }

  if (
    !useBusinessMessaging &&
    allowPixelFallback &&
    !rowPixel &&
    !chatracePixelId &&
    norm(effectiveConfig.pixel_id)
  ) {
    const resolvedFallbackPixel = norm(effectiveConfig.pixel_id);
    const fallbackSource =
      defaultPixel && norm(effectiveConfig.pixel_id) === defaultPixel
        ? "default"
        : "base_config";

    // Trazabilidad: para LEAD/REGISTRATION/PURCHASE persistimos el pixel usado por fallback.
    if (
      (eventName === "Lead" ||
        eventName === "CompleteRegistration" ||
        eventName === "Purchase") &&
      resolvedFallbackPixel
    ) {
      await db
        .from("conversions")
        .update({
          meta_pixel_id: resolvedFallbackPixel,
          pixel_id: resolvedFallbackPixel,
        })
        .eq("id", rowId);
    }

    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "INFO",
      "Pixel resuelto por fallback",
      JSON.stringify({
        event_name: delivery.eventName,
        row_id: rowId,
        fallback_source: fallbackSource,
        selected_pixel_id: resolvedFallbackPixel,
      }),
      rowId,
      undefined,
      undefined,
      undefined,
      `pixel por fallback (${fallbackSource}: ${resolvedFallbackPixel})`,
    );
  }

  if (isEventTimeTooOldForMetaCapi(eventTime)) {
    const skippedMsg =
      `${delivery.eventName.toUpperCase()} CAPI OMITIDO EVENT_TIME ANTIGUO`;
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const obs = appendObservation(current?.observaciones ?? "", skippedMsg);
    const updates: Record<string, unknown> = {
      [statusField]: "skipped_old_event_time",
      observaciones: obs,
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "WARN",
      "Meta CAPI omitido por event_time mayor a 7 dias",
      JSON.stringify({
        event_name: delivery.eventName,
        row_id: rowId,
        event_id: eventId,
        event_time: eventTime,
        max_age_seconds: META_CAPI_MAX_EVENT_AGE_SECONDS,
      }),
      rowId,
    );
    return true;
  }

  const missingBusinessMessagingConfig = useBusinessMessaging &&
    (
      !ctwaClid ||
      !businessMessagingConfig.wabaId ||
      !businessMessagingConfig.datasetId ||
      !businessMessagingConfig.accessToken
    );
  const missingWebsiteConfig = !useBusinessMessaging &&
    (!effectiveConfig.meta_access_token || !effectiveConfig.pixel_id);
  if (missingBusinessMessagingConfig || missingWebsiteConfig) {
    const missingCfgMsg = delivery.eventName === "Contact"
      ? "ERROR CONTACT NO CONFIG"
      : delivery.eventName === "Lead"
      ? "ERROR LEAD NO CONFIG"
      : delivery.eventName === "CompleteRegistration"
      ? "ERROR COMPLETEREGISTRATION NO CONFIG"
      : "ERROR PURCHASE NO CONFIG";
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const obs = appendObservation(current?.observaciones ?? "", missingCfgMsg);
    const updates: Record<string, unknown> = {
      [statusField]: "error",
      observaciones: obs,
    };
    if (retryableField) updates[retryableField] = false;
    await db.from("conversions").update(updates).eq("id", rowId);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "ERROR",
      "Meta CAPI no configurado",
      JSON.stringify({
        route: useBusinessMessaging ? "business_messaging" : "website",
        has_token: useBusinessMessaging
          ? Boolean(businessMessagingConfig.accessToken)
          : !!effectiveConfig.meta_access_token,
        has_destination: useBusinessMessaging
          ? Boolean(businessMessagingConfig.datasetId)
          : !!effectiveConfig.pixel_id,
        has_waba: Boolean(businessMessagingConfig.wabaId),
        has_ctwa_clid: Boolean(ctwaClid),
        event_name: delivery.eventName,
        row_pixel_id: row.pixel_id ?? "",
        business_messaging_source: businessMessagingConfig.source,
      }),
      rowId,
    );
    return false;
  }

  const canonicalCustomData: Record<string, unknown> | undefined = eventName === "Purchase"
    ? {
      ...(customData ?? {}),
      purchase_type: purchaseType,
      currency: normalizeCurrencyCode(
        row.currency,
        customData?.currency ?? effectiveConfig.meta_currency,
      ),
    }
    : customData;
  const metaCustomData =
    eventName === "Purchase" && canonicalCustomData && purchaseCapiDecision &&
      !useBusinessMessaging
      ? preparePurchaseCustomDataForMeta(
        canonicalCustomData,
        purchaseCapiDecision.includePurchaseType,
      )
      : canonicalCustomData;

  if (eventName === "Purchase") {
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "INFO",
      "Modo payload Purchase CAPI",
      JSON.stringify({
        route: useBusinessMessaging ? "business_messaging" : "website",
        payload_mode: useBusinessMessaging
          ? businessMessagingConfig.includePurchaseType
            ? "business_messaging_segmented"
            : "business_messaging_standard"
          : purchaseCapiDecision?.includePurchaseType
          ? "segmented"
          : "standard",
        purchase_type_internal: purchaseType,
        currency: canonicalCustomData?.currency,
        purchase_type_sent: useBusinessMessaging
          ? Boolean(businessMessagingConfig.includePurchaseType && purchaseType)
          : Boolean(
            metaCustomData &&
              Object.prototype.hasOwnProperty.call(
                metaCustomData,
                "purchase_type",
              ),
          ),
      }),
      rowId,
    );
  }

  const businessMessagingCustomData = useBusinessMessaging &&
      eventName === "Purchase"
    ? {
      currency: normalizeCurrencyCode(
        canonicalCustomData?.currency,
        effectiveConfig.meta_currency,
      ),
      value: Number(canonicalCustomData?.value ?? row.valor),
      ...(businessMessagingConfig.includePurchaseType && purchaseType
        ? { purchase_type: purchaseType }
        : {}),
    }
    : undefined;
  const businessMessagingUserData = useBusinessMessaging &&
      businessMessagingConfig.enrichUserData
    ? await buildBusinessMessagingUserData(
      row as unknown as SharedConversionRow,
      effectiveConfig.send_geo_capi !== false,
      { includeNames: eventName === "Purchase" },
    )
    : undefined;
  const metaRequest = useBusinessMessaging
    ? buildMetaBusinessMessagingRequest(
      {
        dataset_id: businessMessagingConfig.datasetId,
        whatsapp_business_account_id: businessMessagingConfig.wabaId,
        meta_access_token: businessMessagingConfig.accessToken,
        meta_api_version: businessMessagingConfig.apiVersion,
        meta_currency: normalizeCurrencyCode(
          canonicalCustomData?.currency,
          effectiveConfig.meta_currency,
        ),
      },
      eventName as "Lead" | "Purchase",
      ctwaClid,
      eventTime,
      businessMessagingCustomData,
      businessMessagingUserData,
    )
    : await buildMetaRequest(
      effectiveConfig as unknown as SharedConversionsConfig,
      row as unknown as SharedConversionRow,
      eventName,
      eventId,
      eventTime,
      metaCustomData as Record<string, unknown> | undefined,
      overrideTestEventCode || norm(row.test_event_code) || undefined,
    );
  const { apiUrl, body } = metaRequest;
  const traceDatasetId = useBusinessMessaging
    ? businessMessagingConfig.datasetId
    : "";

  const maxAttempts = META_CAPI_DELIVERY.initialTries;
  const baseDelayMs = META_CAPI_DELIVERY.delayMs;
  const metaPayloadRaw = JSON.stringify(body);
  const atrioClaim = eventName === "Purchase" && !useBusinessMessaging && isAtrioWebPurchase(row)
    ? await claimAtrioPurchase(db, row, rowId, eventId, eventTime, true) : undefined;
  if (atrioClaim === null) return false;
  let closingAtrio = false;
  let transport = metaTransportLog(apiUrl, 1);
  async function recordPurchaseDelivery(status: "sent" | "failed", responseRaw: string) {
    if (eventName !== "Purchase") return;
    let receipt: { events_received?: number; fbtrace_id?: string; error?: { code?: number; error_subcode?: number } } = {};
    try { receipt = JSON.parse(responseRaw) ?? {}; } catch { /* An invalid response carries no Meta receipt. */ }
    const result = await db.from("meta_purchase_delivery_history").insert({
      user_id: row.user_id, conversion_id: rowId, landing_id: row.landing_id || null,
      landing_label: row.landing_name || null,
      operation_reference: row.purchase_transaction_id || null,
      event_id: eventId, amount: canonicalCustomData?.value || null,
      currency: canonicalCustomData?.currency || null, purchase_type: purchaseType,
      status, meta_response: {
        events_received: typeof receipt.events_received === "number" ? receipt.events_received : null,
        error_code: typeof receipt.error?.code === "number" ? receipt.error.code : null,
        error_subcode: typeof receipt.error?.error_subcode === "number" ? receipt.error.error_subcode : null,
        trace_id: typeof receipt.fbtrace_id === "string" ? receipt.fbtrace_id.slice(0, 100) : null,
      }
    });
    if (result.error) console.warn("[purchase-delivery] result unavailable", { eventId, code: result.error.code });
  }


  const persistError = async (
    detail: string,
    responseRaw = "",
    retryable = false,
    errorStatus: "error" | "unconfirmed_meta_receipt" = "error",
    accessRejected = false,
  ) => {
    closingAtrio = Boolean(atrioClaim);
    const { data: current } = await db.from("conversions").select(
      "observaciones",
    ).eq("id", rowId).single();
    const obs = appendObservation(current?.observaciones ?? "", errMsg);
    const updates: Record<string, unknown> = {
      [statusField]: errorStatus,
      observaciones: obs,
    };
    if (traceDatasetId) updates.dataset_id = traceDatasetId;
    if (retryableField) updates[retryableField] = retryable;
    if (atrioClaim) await atrioClaim.finish(updates, retryable, accessRejected);
    else await db.from("conversions").update(updates).eq("id", rowId);
    await recordPurchaseDelivery("failed", responseRaw);
    await writeLog(
      db,
      row.user_id,
      "sendToMetaCAPI",
      "ERROR",
      "Meta CAPI fallo",
      detail,
      rowId,
      metaPayloadRaw,
      responseRaw,
      undefined,
      undefined,
      transport,
    );
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    transport = metaTransportLog(apiUrl, attempt);
    if (atrioClaim && metaDeliveryExpired("Purchase", eventTime)) {
      await atrioClaim.finish({ purchase_status_capi: "skipped_old_event_time" }, false);
      return false;
    }
    try {
      const { response: res, responseText: resText, receipt } = await postMetaCapi(apiUrl, metaPayloadRaw, {
        timeoutMs: META_CAPI_FETCH_TIMEOUT_MS,
      });
      transport = metaTransportLog(apiUrl, attempt, res);

      if (receipt.accepted) {
        closingAtrio = Boolean(atrioClaim);
        const { data: current } = await db.from("conversions").select(
          "observaciones",
        ).eq("id", rowId).single();
        const obs = appendObservation(current?.observaciones ?? "", okMsg);
        const updates: Record<string, unknown> = {
          [statusField]: "enviado",
          observaciones: obs,
        };
        if (traceDatasetId) updates.dataset_id = traceDatasetId;
        if (retryableField) updates[retryableField] = false;
        if (atrioClaim) await atrioClaim.finish(updates, false);
        else await db.from("conversions").update(updates).eq("id", rowId);
        await recordPurchaseDelivery("sent", resText);
        const primaryLogOk = await writeLog(
          db,
          row.user_id,
          "sendToMetaCAPI",
          "INFO",
          "Meta CAPI respuesta",
          `HTTP ${res.status} (attempt ${attempt}/${maxAttempts})`,
          rowId,
          metaPayloadRaw,
          resText,
          undefined,
          undefined,
          transport,
        );
        if (!primaryLogOk) {
          const backupOk = await writeLog(
            db,
            row.user_id,
            "sendToMetaCAPI",
            "WARN",
            "Meta CAPI OK sin log primario",
            JSON.stringify({
              event_name: delivery.eventName,
              row_id: rowId,
              event_id: eventId,
              note:
                "status enviado confirmado, fallo persistencia del log primario",
            }),
            rowId,
            undefined, undefined, undefined, undefined, transport,
          );
          if (!backupOk) {
            console.error(
              "[sendToMetaCAPI] status enviado pero sin logs persistidos",
              {
                row_id: rowId,
                event_name: delivery.eventName,
                event_id: eventId,
              },
            );
          }
        }
        if (attempt > 1) {
          await writeLog(
            db,
            row.user_id,
            "sendToMetaCAPI",
            "INFO",
            "Meta CAPI recuperado tras reintento",
            JSON.stringify({ eventName, eventId, attempt }),
            rowId,
            undefined, undefined, undefined, undefined, transport,
          );
        }
        return true;
      }

      if (requiresMetaReceiptReview(res.status, receipt, !useBusinessMessaging)) {
        await persistError(
          `HTTP ${res.status} ${receipt.reason}: entrega Business Messaging sin confirmacion; revisar antes de reenviar`,
          resText, false, "unconfirmed_meta_receipt",
        );
        return false;
      }

      if ((atrioClaim && receipt.accessRejected) || !receipt.retryable || attempt === maxAttempts) {
        await persistError(
          `HTTP ${res.status} ${receipt.reason} (attempt ${attempt}/${maxAttempts}): ${resText}`,
          resText,
          receipt.retryable,
          "error",
          receipt.accessRejected,
        );
        return false;
      }

      await writeLog(
        db,
        row.user_id,
        "sendToMetaCAPI",
        "DEBUG",
        "Reintentando Meta CAPI por error transitorio",
        JSON.stringify({
          eventName,
          eventId,
          status: res.status,
          attempt,
          maxAttempts,
        }),
        rowId,
        metaPayloadRaw, resText, undefined, undefined, transport,
      );
      await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
    } catch (e) {
      // A local acknowledgement or diagnostic failure cannot justify another
      // Graph call after a definitive receipt. Recovery uses the same event.
      if (closingAtrio) throw e;
      const errorName = e instanceof Error ? e.name : "";
      const errorDetail = errorName === "AbortError"
        ? `Timeout Meta CAPI luego de ${META_CAPI_FETCH_TIMEOUT_MS}ms`
        : String(e);
      if (attempt === maxAttempts) {
        await persistError(
          `Excepcion en llamada Meta (attempt ${attempt}/${maxAttempts}): ${errorDetail}`,
          "",
          true,
        );
        return false;
      }
      await writeLog(
        db,
        row.user_id,
        "sendToMetaCAPI",
        "DEBUG",
        "Reintentando Meta CAPI por excepcion transitoria",
        JSON.stringify({
          eventName,
          eventId,
          attempt,
          maxAttempts,
          error: errorDetail,
        }),
        rowId,
        metaPayloadRaw, "", undefined, undefined, transport,
      );
      await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
    }
  }

  await persistError("Fallo desconocido luego de agotar reintentos", "", true);
  return false;
}

async function deriveEventSourceUrl(
  db: SupabaseClient,
  landingName: string,
  payloadUrl?: string,
): Promise<string> {
  if (payloadUrl) return payloadUrl;
  const { data } = await db.from("settings").select("url_base").eq("id", 1)
    .maybeSingle();
  const base = (data?.url_base ?? "").replace(/\/$/, "");
  return base ? `${base}/${landingName}` : "";
}

async function findExistingContactDuplicate(
  db: SupabaseClient,
  userId: string,
  contactEventId: string,
  promoCode: string,
): Promise<ContactDuplicateMatch | null> {
  if (contactEventId) {
    const { data: existingByEventId } = await db
      .from("conversions")
      .select("id")
      .eq("user_id", userId)
      .eq("contact_event_id", contactEventId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingByEventId?.id) {
      return { id: existingByEventId.id, reason: "contact_event_id" };
    }
  }

  if (promoCode) {
    const { data: existingByPromoCode } = await db
      .from("conversions")
      .select("id")
      .eq("user_id", userId)
      .eq("promo_code", promoCode)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingByPromoCode?.id) {
      return { id: existingByPromoCode.id, reason: "promo_code" };
    }
  }

  return null;
}

async function ignoreContactDuplicate(
  db: SupabaseClient,
  userId: string,
  duplicate: ContactDuplicateMatch,
  payloadRaw: string,
  ctx?: ProcessingContext,
  detail?: Record<string, unknown>,
): Promise<Response> {
  const byEventId = duplicate.reason === "contact_event_id";
  await writeLog(
    db,
    userId,
    "handleContact",
    "INFO",
    byEventId
      ? "Duplicado CONTACT ignorado por contact_event_id"
      : "Duplicado CONTACT ignorado por promo_code",
    JSON.stringify({
      user_id: userId,
      existing_conversion_id: duplicate.id,
      dedupe_reason: duplicate.reason,
      ...(detail ?? {}),
    }),
    duplicate.id,
    undefined,
    undefined,
    payloadRaw,
    byEventId
      ? "duplicado ignorado por contact_event_id"
      : "duplicado ignorado por promo_code",
  );
  if (ctx) {
    ctx.conversionId = duplicate.id;
    ctx.inboxStatus = "deduplicated";
  }
  return textResponse(
    byEventId
      ? "Duplicado ignorado (contact_event_id ya procesado)"
      : "Duplicado ignorado (promo_code ya procesado)",
    200,
  );
}

async function ignoreLeadDuplicateByPromoCode(
  db: SupabaseClient,
  userId: string,
  conversionId: string,
  promoCode: string,
  payloadRaw: string,
  ctx?: ProcessingContext,
  detail?: Record<string, unknown>,
): Promise<Response> {
  await writeLog(
    db,
    userId,
    "handleLead",
    "INFO",
    "Duplicado LEAD ignorado por promo_code",
    JSON.stringify({
      user_id: userId,
      existing_conversion_id: conversionId,
      promo_code: promoCode,
      ...(detail ?? {}),
    }),
    conversionId,
    undefined,
    undefined,
    payloadRaw,
    "duplicado ignorado por promo_code",
  );
  if (ctx) {
    ctx.conversionId = conversionId;
    ctx.inboxStatus = "deduplicated";
    ctx.inboxPromoCode = promoCode;
  }
  return textResponse("Duplicado LEAD ignorado (promo_code ya procesado)", 200);
}

async function findRecentLeadWithoutPromoDuplicate(
  db: SupabaseClient,
  input: {
    userId: string;
    phone: string;
    agencyId: string;
    nowSeconds: number;
    payload: Params;
  },
): Promise<ConversionRow | null> {
  if (!input.phone || !input.agencyId) return null;
  const { data, error } = await db
    .from("conversions")
    .select(
      "id,created_at,estado,phone,promo_code,lead_event_time,purchase_event_time,lead_agency_id,registration_agency_id,purchase_agency_id,pbadmin_administration_id,pbadmin_user_id",
    )
    .eq("user_id", input.userId)
    .eq("phone", input.phone)
    .in("estado", ["lead", "purchase"])
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("[findRecentLeadWithoutPromoDuplicate]", error.message);
    return null;
  }

  return ((data ?? []) as ConversionRow[]).find((candidate) =>
    commercialOwnerMatches(input.payload, candidate) && leadNoPromoDuplicateCandidateMatches({
      incomingPhone: input.phone,
      incomingAgencyId: input.agencyId,
      nowSeconds: input.nowSeconds,
      windowSeconds: 24 * 60 * 60,
      candidate,
    })
  ) ?? null;
}

async function handleContact(
  db: SupabaseClient,
  p: Params,
  landing: LandingRow,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  ctx?: ProcessingContext,
): Promise<Response> {
  const nowIso = new Date().toISOString();
  const nowSec = Math.floor(Date.now() / 1000);
  const inboundMetaPixelId = norm(p.meta_pixel_id || p.pixel_id);
  const inboundDatasetId = norm(p.dataset_id || p.meta_messaging_dataset_id);
  const inboundSourcePlatform = norm(p.source_platform);
  const inboundCtwaClid = ctwaClidForSource(p.ctwa_clid, inboundSourcePlatform);
  const inboundAtrioId = atrioIdFromPayload(p);
  const inboundAtrioClientId = atrioClientIdFromPayload(p);
  const inboundAtrioSlug = atrioSlugFromPayload(p);
  const inboundAtrioPlayersId = atrioPlayersIdFromPayload(p);
  const inboundContactEventId = norm(p.contact_event_id || p.event_id);
  const inboundPromoCode = derivePromoCodeFromPayload(p);
  let payloadRaw = safePayloadRaw(p);
  const hasLeadCaptureForm = toBool(p.lead_capture_form);
  const formFn = hasLeadCaptureForm ? norm(p.form_fn ?? p.fn) : "";
  const formLn = hasLeadCaptureForm ? norm(p.form_ln ?? p.ln) : "";
  const formEmail = hasLeadCaptureForm
    ? sanitizeEmail(p.form_email ?? p.email)
    : "";
  const formPhone = hasLeadCaptureForm
    ? sanitizeContactPhone(p.form_phone ?? p.phone, p.phone_country_code)
    : "";

  const existingDuplicate = await findExistingContactDuplicate(
    db,
    landing.user_id,
    inboundContactEventId,
    inboundPromoCode,
  );
  if (existingDuplicate) {
    return ignoreContactDuplicate(
      db,
      landing.user_id,
      existingDuplicate,
      payloadRaw,
      ctx,
      {
        dedupe_source: "precheck",
        contact_event_id: inboundContactEventId,
        promo_code: inboundPromoCode,
      },
    );
  }

  p = guardNewContactLandingAttribution(p, landing);
  const metaMatrix = isAtrioLandingContact(p) ? publishedLandingMetaMatrix(landing.user_id, landing.landing_config) : undefined;
  p = freezeLandingCtaEvent(p, landing.landing_config);
  payloadRaw = serializeLandingCtaCapture(p, safePayloadRaw(p));

  const contactEventId = inboundContactEventId || generateEventId();
  const contactEventTime = toValidEventTime(
    p.contact_event_time || p.event_time || nowSec,
  );
  const testEventCode = norm(p.test_event_code);
  const geo = resolveGeoForPayload(p);
  const payloadGeoSource: GeoSource = hasPayloadGeo(geo) ? "payload" : "none";
  const eventSourceUrl = await deriveEventSourceUrl(
    db,
    landing.name,
    norm(p.event_source_url),
  );
  const payloadCuitCuil = deriveCuitCuilFromPayload(p);
  const assignedGerencia = firstAssignedGerenciaSnapshot(
    await resolveWhatsappCloudApiAssignmentSnapshot(
      db,
      landing.user_id,
      inboundPromoCode,
    ),
    await resolveAssignedGerenciaSnapshot(
      db,
      landing.user_id,
      p.telefono_asignado,
      landing.id,
    ),
    snapshotFromAssignedGerenciaFields(p),
  );
  const contactWorkspaceResolution = resolveContactWorkspaceResolution(
    landing,
    p,
  );

  const row: Omit<ConversionRow, "id"> = {
    landing_id: landing.id?.trim() || null,
    user_id: landing.user_id,
    landing_name: landing.name,
    ...(inboundSourcePlatform === "landing" && p.landing_id === landing.id && typeof p.meta_view_session_id === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(p.meta_view_session_id)
      ? { view_content_event_id: await sha256Exact([landing.user_id, "ViewContent", landing.id, p.meta_view_session_id].join(":")) } : {}),
    phone: sanitizeContactPhone(p.phone, p.phone_country_code),
    email: sanitizeEmail(p.email),
    form_fn: formFn,
    form_ln: formLn,
    form_email: formEmail,
    form_phone: formPhone,
    cuit_cuil: payloadCuitCuil,
    fn: norm(p.fn),
    ln: norm(p.ln),
    ct: norm(geo.ct),
    st: norm(geo.st),
    zip: norm(geo.zip || p.zip),
    country: norm(geo.country),
    fbp: norm(p.fbp),
    fbc: norm(p.fbc),
    ...metaOriginPatch(p),
    geo_source: payloadGeoSource,
    meta_pixel_id: inboundMetaPixelId,
    dataset_id: inboundDatasetId,
    source_platform: inboundSourcePlatform || "",
    ctwa_clid: inboundCtwaClid,
    atrio_id: inboundAtrioId,
    atrio_client_id: inboundAtrioClientId || null,
    atrio_slug: inboundAtrioSlug,
    atrio_players_id: inboundAtrioPlayersId,
    pixel_id: inboundMetaPixelId,
    contact_event_id: contactEventId,
    contact_event_time: contactEventTime,
    sendContactPixel: toBool(p.sendContactPixel),
    contact_payload_raw: payloadRaw,
    ...(metaMatrix ? { landing_meta_matrix: metaMatrix } : {}),
    lead_event_id: "",
    lead_event_time: null,
    lead_payload_raw: "",
    purchase_event_id: "",
    purchase_event_time: null,
    purchase_payload_raw: "",
    test_event_code: testEventCode,
    client_ip: payloadClientIp(p),
    agent_user: inboundUserAgent(p),
    device_type: norm(p.device_type),
    event_source_url: eventSourceUrl,
    estado: "contact",
    valor: 0,
    currency: resolveContactCurrency(
      config,
      pixelConfigs,
      inboundMetaPixelId,
      landing,
      p,
    ),
    workspace_resolution_source: contactWorkspaceResolution.source,
    contact_status_capi: "",
    lead_status_capi: "",
    purchase_status_capi: "",
    observaciones: "",
    external_id: norm(p.external_id),
    ...urlAttribution(p),
    utm_campaign: norm(p.utm_campaign),
    telefono_asignado: norm(p.telefono_asignado),
    ...snapshotPatch(assignedGerencia),
    promo_code: inboundPromoCode,
    geo_city: geo.geo_city,
    geo_region: geo.geo_region,
    geo_country: geo.geo_country,
  };

  Object.assign(row, landingCtaStoragePatch(row));
  const delivery = capiEventStorage("Contact", row);

  const { data: inserted, error } = await db.from("conversions").insert(row)
    .select("id").single();
  if (error || !inserted) {
    if (error?.code === "23505") {
      const duplicateAfterConflict = await findExistingContactDuplicate(
        db,
        landing.user_id,
        inboundContactEventId,
        inboundPromoCode,
      );
      if (duplicateAfterConflict) {
        return ignoreContactDuplicate(
          db,
          landing.user_id,
          duplicateAfterConflict,
          payloadRaw,
          ctx,
          {
            dedupe_source: "unique_violation",
            contact_event_id: inboundContactEventId,
            promo_code: inboundPromoCode,
          },
        );
      }

      await writeLog(
        db,
        landing.user_id,
        "handleContact",
        "WARN",
        "CONTACT con unique violation sin fila recuperable",
        JSON.stringify({
          message: error.message,
          code: error.code,
          details: error.details,
          contact_event_id: inboundContactEventId,
          promo_code: inboundPromoCode,
        }),
        undefined,
        undefined,
        undefined,
        payloadRaw,
        "possible duplicate contact (unique violation)",
      );
      return textResponse("Duplicado ignorado (constraint unique)", 200);
    }

    const errDetail = error
      ? JSON.stringify({
        message: error.message,
        code: error.code,
        details: error.details,
      })
      : "sin error";
    await writeLog(
      db,
      landing.user_id,
      "handleContact",
      "ERROR",
      "Error al insertar contacto",
      errDetail,
      undefined,
      undefined,
      undefined,
      payloadRaw,
      "error al insertar contacto",
    );
    return textResponse(
      `Error al registrar contacto: ${error?.message ?? "unknown"}`,
      500,
    );
  }
  const rowId = inserted.id;
  if (ctx) ctx.conversionId = rowId;

  const effectiveConfig = resolveEffectiveConfigForPixel(
    config,
    pixelConfigs,
    row.pixel_id,
  );
  await ensureGeoOnRow(
    db,
    rowId,
    row.phone,
    row.client_ip,
    {
      ct: row.ct,
      st: row.st,
      country: row.country,
      zip: row.zip,
      geo_city: row.geo_city,
      geo_region: row.geo_region,
      geo_country: row.geo_country,
    },
    row.geo_source ?? "",
    effectiveConfig,
  );
  await ensureSexOnRow(db, rowId, row.cuit_cuil, row.fn);

  await writeLog(
    db,
    landing.user_id,
    "handleContact",
    "INFO",
    "Nuevo contacto registrado",
    JSON.stringify({
      phone: row.phone,
      landing: landing.name,
      contact_event_id: contactEventId,
      event_name: delivery.eventName,
    }),
    rowId,
    undefined,
    undefined,
    payloadRaw,
    "contacto registrado",
  );

  const ctaTapToRedirectMs = Number(p.cta_tap_to_redirect_ms);
  if (Number.isFinite(ctaTapToRedirectMs) && ctaTapToRedirectMs >= 0) {
    const latencyPayload = JSON.stringify({
      cta_tap_to_redirect_ms: Math.round(ctaTapToRedirectMs),
    });
    await writeLog(
      db,
      landing.user_id,
      "handleContact",
      "INFO",
      "CTA tap->redirect latency",
      latencyPayload,
      rowId,
      undefined,
      undefined,
      latencyPayload,
      "latency registrada",
    );
  }

  const isWhatsappCloudApiContact =
    normalizedSourcePlatform(row.source_platform) === "whatsapp_cloud_api";
  const shouldSendContactCapi = landingCtaCapiEnabled(effectiveConfig, "Contact", row) &&
    !isWhatsappCloudApiContact;

  if (shouldSendContactCapi) {
    const { data: fresh } = await db.from("conversions").select("*").eq(
      "id",
      rowId,
    ).single();
    const fullRow = (fresh ?? row) as ConversionRow;
    await sendToMetaCAPI(
      db,
      effectiveConfig,
      pixelConfigs,
      fullRow,
      rowId,
      "Contact",
      contactEventId,
      contactEventTime,
      undefined,
      testEventCode || undefined,
    );
  } else {
    const skippedMsg = isWhatsappCloudApiContact
      ? "CONTACT CAPI OMITIDO WHATSAPP CLOUD API"
      : `${delivery.eventName.toUpperCase()} CAPI OMITIDO CONFIG DESACTIVADA`;
    const skippedStatus = isWhatsappCloudApiContact
      ? "skipped_whatsapp_cloud_api_contact"
      : `skipped_${delivery.stage}_capi_disabled`;
    const skippedLogMessage = isWhatsappCloudApiContact
      ? "Contact CAPI omitido por WhatsApp Cloud API"
      : "Contact CAPI omitido por config del pixel";
    const { data: current } = await db
      .from("conversions")
      .select("observaciones")
      .eq("id", rowId)
      .single();
    await db
      .from("conversions")
      .update({
        [delivery.statusField]: skippedStatus,
        contact_capi_retryable: false,
        observaciones: appendObservation(
          current?.observaciones ?? "",
          skippedMsg,
        ),
      })
      .eq("id", rowId);
    await writeLog(
      db,
      landing.user_id,
      "handleContact",
      "INFO",
      skippedLogMessage,
      JSON.stringify({
        contact_event_id: contactEventId,
        pixel_id: effectiveConfig.pixel_id,
        source_platform: row.source_platform,
      }),
      rowId,
      undefined,
      undefined,
      payloadRaw,
      skippedMsg,
    );
  }

  return textResponse("Success");
}

async function handleLead(
  db: SupabaseClient,
  p: Params,
  landing: LandingRow,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  ctx?: ProcessingContext,
): Promise<Response> {
  const TIMESTAMP_FALLBACK_WINDOW_SECONDS_BEFORE = 90;
  const TIMESTAMP_FALLBACK_WINDOW_SECONDS_AFTER = 30;
  const toEpochFromIso = (value: unknown): number | null => {
    const raw = norm(value);
    if (!raw) return null;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms) || ms <= 0) return null;
    return Math.floor(ms / 1000);
  };

  const commercialOwner = verifiedPbadminContext(p);
  const commercialIds = commercialOwner ? {
    pbadmin_administration_id: commercialOwner.administrationId,
    pbadmin_user_id: commercialOwner.userId,
    ...(commercialOwner.name ? {pbadmin_user_name: commercialOwner.name} : {}),
  } : {};
  const cleanPhone = sanitizePhone(p.phone);
  const inboundMetaPixelId = norm(p.meta_pixel_id || p.pixel_id);
  const inboundDatasetId = norm(p.dataset_id || p.meta_messaging_dataset_id);
  const inboundSourcePlatform = norm(p.source_platform);
  const inboundCtwaClid = ctwaClidForSource(p.ctwa_clid, inboundSourcePlatform);
  const inboundAtrioId = atrioIdFromPayload(p);
  const inboundAtrioPlayersId = atrioPlayersIdFromPayload(p);
  const botPhone = sanitizePhone(p.bot_phone);
  const inboundAgencyId = norm(p.agency_id);
  const leadPlayerUsername = playerUsernameFromPayload(p);
  const promoCode = derivePromoCodeFromPayload(p);
  const promoCodeIsFull = isFullPromoCode(
    p.promo_code ?? p.promoCode ?? promoCode,
  );
  const isAtrioSource = normalizedSourcePlatform(inboundSourcePlatform) ===
    "atrio";
  const inboundBotTimestampSec =
    toEpochFromIso((p as Record<string, unknown>).dateTime) ??
      toEpochFromIso((p as Record<string, unknown>).datetime);
  if (!cleanPhone && !(isAtrioSource && promoCodeIsFull)) {
    await writeLog(
      db,
      landing.user_id,
      "handleLead",
      "ERROR",
      "LEAD rechazado: falta phone",
      safePayloadRaw(p),
      undefined,
      undefined,
      undefined,
      safePayloadRaw(p),
      "rechazado: falta phone",
    );
    return textResponse("Faltan parametros: phone requerido", 400);
  }
  const testEventCode = norm(p.test_event_code);
  const leadPayloadRaw = commercialOwner ? JSON.stringify(p) : safePayloadRaw(p);

  const { fn: payloadFn, ln: payloadLn } = deriveNameFromPayload(p);
  const payloadEmail = sanitizeEmail(p.email);
  const payloadCuitCuil = deriveCuitCuilFromPayload(p);
  const eventSourceUrl = await deriveEventSourceUrl(
    db,
    landing.name,
    norm(p.event_source_url),
  );
  const geo = resolveGeoForPayload(p);
  const payloadGeoSource: GeoSource = hasPayloadGeo(geo) ? "payload" : "none";
  const eventGerencia = await resolveEventGerenciaSnapshot(
    db,
    landing.user_id,
    inboundAgencyId,
    botPhone,
  );

  // 1) Match by promo_code
  let targetId: string | null = null;
  let leadMatchMode:
    | "promo_code"
    | "atrio_phone_fallback"
    | "whatsapp_cloud_api_phone_fallback"
    | "bot_phone_timestamp_fallback"
    | "created_new" = "promo_code";
  let promoRow: ConversionRow | null = null;
  let promoCoherence: PromoGerenciaCoherence = "not_found";
  let whatsappCloudApiAssignmentLineage:
    | WhatsappCloudApiAssignmentLineage
    | null = null;
  let leadAttributionStatus = "created_new";
  if (promoCodeIsFull) {
    const { data } = await db
      .from("conversions")
      .select("*")
      .eq("user_id", landing.user_id)
      .eq("promo_code", promoCode)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    promoRow = data as ConversionRow | null;
    if (
      isAtrioSource &&
      promoRow?.id &&
      inboundAtrioId &&
      !atrioIdsCompatible(promoRow.atrio_id, inboundAtrioId)
    ) {
      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "ERROR",
        "LEAD Atrio rechazado: atrio_id incompatible con Contact",
        JSON.stringify({
          promo_code: promoCode,
          inbound_atrio_id: inboundAtrioId,
          contact_atrio_id: promoRow.atrio_id ?? "",
          conversion_id: promoRow.id,
        }),
        promoRow.id,
        undefined,
        undefined,
        leadPayloadRaw,
        "rechazado: atrio_id incompatible con Contact",
      );
      return textResponse(
        "LEAD Atrio rechazado: atrio_id incompatible con Contact",
        400,
      );
    }
    promoCoherence = evaluatePromoGerenciaCoherence({
      promoFound: Boolean(promoRow?.id),
      promoPlayerPhone: promoRow?.phone,
      eventPlayerPhone: cleanPhone,
      promoGerenciaId: promoJourneyGerenciaId(promoRow),
      eventGerenciaId: eventGerencia.gerencia_id,
    });
    if (promoRow && !commercialOwnerMatches(p, promoRow)) promoCoherence = "player_account_conflict";
    if (promoRow?.id && canUsePromoForJourney(promoCoherence)) {
      if (norm(promoRow.lead_event_id)) {
        const repair = await enrollExistingCommercialLead(db, p, landing.user_id, promoRow, landing);
        if (repair === "pending") return textResponse(COMMERCIAL_ORIGIN_PENDING,503);
        return ignoreLeadDuplicateByPromoCode(
          db,
          landing.user_id,
          promoRow.id,
          promoCode,
          leadPayloadRaw,
          ctx,
          {
            dedupe_source: "precheck",
            action_event_id: norm(p.action_event_id),
            promo_coherence: promoCoherence,
            event_gerencia_id: eventGerencia.gerencia_id,
          },
        );
      }
      targetId = promoRow.id;
      leadAttributionStatus = `promo_${promoCoherence}`;
    } else if (
      promoCoherence === "gerencia_conflict" || promoCoherence === "player_account_conflict" ||
      promoCoherence === "player_phone_conflict"
    ) {
      leadMatchMode = "created_new";
      leadAttributionStatus = `promo_${promoCoherence}`;
      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "WARN",
        "LEAD con promo_code incompatible con el bot receptor",
        JSON.stringify({
          promo_code: promoCode,
          promo_conversion_id: promoRow?.id ?? null,
          promo_gerencia_id: promoJourneyGerenciaId(promoRow),
          event_gerencia_id: eventGerencia.gerencia_id,
          agency_id: inboundAgencyId,
          bot_phone: botPhone,
          coherence: promoCoherence,
        }),
        promoRow?.id,
        undefined,
        undefined,
        leadPayloadRaw,
        "promo recibido conservado solo como trazabilidad; no se atribuye a esa fila",
      );
    } else if (promoCoherence === "not_found") {
      whatsappCloudApiAssignmentLineage =
        await findWhatsappCloudApiAssignmentLineage(
          db,
          landing.user_id,
          promoCode,
        );
      if (whatsappCloudApiAssignmentLineage) {
        promoRow = whatsappCloudApiAssignmentLineage.row;
        promoCoherence = evaluatePromoGerenciaCoherence({
          promoFound: true,
          promoPlayerPhone: promoRow.phone,
          eventPlayerPhone: cleanPhone,
          promoGerenciaId: promoJourneyGerenciaId(promoRow),
          eventGerenciaId: eventGerencia.gerencia_id,
        });
        if (!commercialOwnerMatches(p, promoRow)) promoCoherence = "player_account_conflict";
        if (
          whatsappCloudApiAssignmentLineage.conversionId &&
          promoRow.id &&
          canUsePromoForJourney(promoCoherence)
        ) {
          if (norm(promoRow.lead_event_id)) {
            return ignoreLeadDuplicateByPromoCode(
              db,
              landing.user_id,
              promoRow.id,
              promoCode,
              leadPayloadRaw,
              ctx,
              {
                dedupe_source: "whatsapp_cloud_api_assignment",
                action_event_id: norm(p.action_event_id),
                promo_coherence: promoCoherence,
                event_gerencia_id: eventGerencia.gerencia_id,
              },
            );
          }
          targetId = promoRow.id;
        }
        leadAttributionStatus =
          `whatsapp_cloud_api_assignment_${promoCoherence}`;
      } else {
        leadAttributionStatus = "promo_not_found";
      }
    }
  }

  if (
    isAtrioSource && promoCodeIsFull &&
    (!targetId || !canUsePromoForJourney(promoCoherence))
  ) {
    await writeLog(
      db,
      landing.user_id,
      "handleLead",
      "ERROR",
      "LEAD Atrio no procesado: promo_code sin Contact previo usable",
      JSON.stringify({
        promo_code: promoCode,
        promo_coherence: promoCoherence,
        source_platform: inboundSourcePlatform,
      }),
      undefined,
      undefined,
      undefined,
      leadPayloadRaw,
      "rechazado: Atrio sin Contact previo usable para promo_code",
    );
    return textResponse(
      "LEAD Atrio rechazado: promo_code sin Contact previo usable",
      400,
    );
  }

  if (isAtrioSource && !targetId && !promoCodeIsFull) {
    const atrioFallback = await findAtrioContactPhoneFallback(db, {
      userId: landing.user_id,
      phone: cleanPhone,
      atrioId: inboundAtrioId,
      nowSeconds: Math.floor(Date.now() / 1000),
      windowSeconds: 24 * 60 * 60,
    });
    if (atrioFallback?.id) {
      targetId = atrioFallback.id;
      leadMatchMode = "atrio_phone_fallback";
      leadAttributionStatus = "atrio_phone_fallback";
      promoRow = atrioFallback;
    } else {
      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "ERROR",
        "LEAD Atrio no procesado: sin promo_code y sin match por phone + atrio_id",
        JSON.stringify({
          phone: cleanPhone,
          atrio_id: inboundAtrioId,
          window_hours: 24,
        }),
        undefined,
        undefined,
        undefined,
        leadPayloadRaw,
        "rechazado: Atrio sin promo_code y sin match phone+atrio_id",
      );
      return textResponse(
        "LEAD Atrio rechazado: sin promo_code y sin match phone+atrio_id",
        400,
      );
    }
  }

  // 1.b) WhatsApp Cloud API fallback when promo_code is missing. Unlike
  // landing contacts, Cloud API contacts already know the user's phone.
  if (!isAtrioSource && !targetId && !promoCodeIsFull) {
    const contactFallback = await findWhatsappCloudApiContactPhoneFallback(db, {
      userId: landing.user_id,
      phone: cleanPhone,
      eventGerenciaId: eventGerencia.gerencia_id,
      botPhone,
      nowSeconds: Math.floor(Date.now() / 1000),
      windowSeconds: 24 * 60 * 60,
    });
    if (contactFallback?.id) {
      targetId = contactFallback.id;
      leadMatchMode = "whatsapp_cloud_api_phone_fallback";
      leadAttributionStatus = "whatsapp_cloud_api_phone_fallback";
    }
  }

  // 1.c) Fallback ONLY when promo_code is missing: bot_phone + dateTime window (for CONTACT -> LEAD linking).
  if (!isAtrioSource && !targetId && !promoCodeIsFull) {
    if (botPhone && inboundBotTimestampSec) {
      const fromIso = new Date(
        (inboundBotTimestampSec - TIMESTAMP_FALLBACK_WINDOW_SECONDS_BEFORE) *
          1000,
      ).toISOString();
      const toIso = new Date(
        (inboundBotTimestampSec + TIMESTAMP_FALLBACK_WINDOW_SECONDS_AFTER) *
          1000,
      ).toISOString();
      const timestampCandidates = () => db.from("conversions")
        .select("id, created_at")
        .eq("user_id", landing.user_id)
        .eq("telefono_asignado", botPhone)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at", { ascending: true })
        .limit(5);
      const { data: openContacts } = await timestampCandidates().eq("estado", "contact");
      let candidates = openContacts ?? [];
      // A signed Lead can still arrive after the original Contact was paid.
      // Require the same phone and gerencia before using a paid Contact.
      if (candidates.length === 0 && commercialOwner && eventGerencia.gerencia_id) {
        const { data, error } = await timestampCandidates()
          .eq("estado", "purchase")
          .eq("phone", cleanPhone)
          .eq("assigned_gerencia_id", eventGerencia.gerencia_id)
          .eq("purchase_gerencia_id", eventGerencia.gerencia_id)
          .or("contact_event_id.neq.,contact_payload_raw.neq.")
          .or("lead_event_id.is.null,lead_event_id.eq.");
        if (error) throw error;
        candidates = data ?? [];
      }

      if ((candidates ?? []).length === 1) {
        targetId = candidates![0].id;
        leadMatchMode = "bot_phone_timestamp_fallback";
        leadAttributionStatus = "bot_phone_timestamp_fallback";
      } else if ((candidates ?? []).length > 1) {
        await writeLog(
          db,
          landing.user_id,
          "handleLead",
          "WARN",
          "LEAD no procesado: fallback bot_phone+dateTime ambiguo",
          JSON.stringify({
            bot_phone: botPhone,
            timestamp: inboundBotTimestampSec,
            window_seconds_before: TIMESTAMP_FALLBACK_WINDOW_SECONDS_BEFORE,
            window_seconds_after: TIMESTAMP_FALLBACK_WINDOW_SECONDS_AFTER,
            candidates: candidates?.map((c) => ({
              id: c.id,
              created_at: c.created_at,
            })) ?? [],
          }),
          undefined,
          undefined,
          undefined,
          safePayloadRaw(p),
          "fallback ambiguo (bot_phone+dateTime): se crea LEAD nuevo",
        );
        leadMatchMode = "created_new";
      }
    }

    if (!targetId) {
      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "ERROR",
        "LEAD sin promo_code valido y fallback bot_phone+dateTime sin match",
        JSON.stringify({
          promo_code: promoCode,
          bot_phone: botPhone,
          timestamp: inboundBotTimestampSec,
          window_seconds_before: TIMESTAMP_FALLBACK_WINDOW_SECONDS_BEFORE,
          window_seconds_after: TIMESTAMP_FALLBACK_WINDOW_SECONDS_AFTER,
        }),
        undefined,
        undefined,
        undefined,
        safePayloadRaw(p),
        "sin match por fallback dateTime: se crea LEAD nuevo",
      );
      leadMatchMode = "created_new";
    }
  }

  // Older fallback queries return a bare row id. Check its owner too before
  // allowing an authenticated event to update a row picked by phone/time.
  if (commercialOwner && targetId) {
    const {data: target, error} = await db.from("conversions").select("pbadmin_user_id,pbadmin_administration_id")
      .eq("user_id", landing.user_id).eq("id",targetId).single();
    if (error) throw error;
    if (!commercialOwnerMatches(p, target as ConversionRow)) {
      targetId = null;
      leadMatchMode = "created_new";
      promoCoherence = "player_account_conflict";
      whatsappCloudApiAssignmentLineage = null;
    }
  }
  const leadEventId = generateEventId();
  const leadEventTime = toValidEventTime(
    p.lead_event_time || p.event_time || Math.floor(Date.now() / 1000),
  );
  const isWhatsappFirstMessage = !isAtrioSource && Boolean(cleanPhone) &&
    (/^[1-9]\d*$/.test(norm(p.manager_id)) || ["chatrace", "whatsapp_cloud_api"].includes(normalizedSourcePlatform(inboundSourcePlatform)));
  const matchSourceToken = leadMatchMode === "promo_code"
    ? "match_source:promo_code"
    : leadMatchMode === "atrio_phone_fallback"
    ? "match_source:atrio_phone_fallback"
    : leadMatchMode === "whatsapp_cloud_api_phone_fallback"
    ? "match_source:whatsapp_cloud_api_phone_fallback"
    : leadMatchMode === "bot_phone_timestamp_fallback"
    ? "match_source:bot_phone_timestamp_fallback"
    : "match_source:created_new";
  const lineageCandidate = !targetId
    ? (whatsappCloudApiAssignmentLineage &&
        canUsePromoForJourney(promoCoherence)
      ? whatsappCloudApiAssignmentLineage.row
      // A full, unmatched code starts its own journey. The previous journey
      // for this phone/gerencia cannot supply its advertising context.
      : promoCodeIsFull ? null : await findLatestTrustedGerenciaLineage(
        db,
        landing.user_id,
        cleanPhone,
        eventGerencia.gerencia_id,
      ))
    : null;
  const trustedLineage = lineageCandidate && !lineageCandidate.pbadmin_attribution_conversion_id &&
    commercialOwnerMatches(p, lineageCandidate) ? lineageCandidate : null;
  const promoIsConflicting = promoCoherence === "gerencia_conflict" || promoCoherence === "player_account_conflict" ||
    promoCoherence === "player_phone_conflict";
  let leadWorkspaceGuard: WorkspaceGuard | null = null;
  const guardedLeadWorkspaceResolution =
    await resolveGuardedWorkspaceResolution(
      db,
      landing.user_id,
      p,
      landing,
      {
        eventGerencia,
        rows: [promoRow, trustedLineage],
        promoCode,
      },
    );
  const canonicalLeadWorkspaceResolution =
    guardedLeadWorkspaceResolution.resolution;
  leadWorkspaceGuard = guardedLeadWorkspaceResolution.guard;
  const canonicalLeadWorkspaceCurrency =
    canonicalLeadWorkspaceResolution.currency;

  if (!targetId && !promoCodeIsFull) {
    const duplicate = await findRecentLeadWithoutPromoDuplicate(db, {
      payload: p,
      userId: landing.user_id,
      phone: cleanPhone,
      agencyId: inboundAgencyId,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    if (duplicate?.id) {
      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "INFO",
        "Duplicado LEAD sin promo_code ignorado por phone + agency_id",
        JSON.stringify({
          phone: cleanPhone,
          agency_id: inboundAgencyId,
          existing_conversion_id: duplicate.id,
          existing_estado: duplicate.estado,
          existing_created_at: duplicate.created_at,
          existing_lead_event_time: duplicate.lead_event_time,
          existing_purchase_event_time: duplicate.purchase_event_time,
          window_hours: 24,
        }),
        duplicate.id,
        undefined,
        undefined,
        leadPayloadRaw,
        "duplicado ignorado por phone + agency_id (24h, sin promo_code)",
      );
      if (ctx) {
        ctx.conversionId = duplicate.id;
        ctx.inboxStatus = "deduplicated";
        ctx.inboxPromoCode = norm(duplicate.promo_code);
      }
      return textResponse(
        "Duplicado LEAD ignorado (phone + agency_id ya tiene lead/purchase en 24h)",
        200,
      );
    }
  }

  // 2) No match -> create new LEAD row to avoid losing conversion
  if (!targetId) {
    const resolvedPixelId = trustedJourneyPixel(trustedLineage) || inboundMetaPixelId ||
      norm(trustedLineage?.pixel_id || trustedLineage?.meta_pixel_id);
    const inboundExternalId = norm(p.external_id);
    const generatedExternalId = inboundExternalId ||
      norm(trustedLineage?.external_id) ||
      (cleanPhone ? await sha256(cleanPhone) : generateEventId());
    const assignedGerencia: AssignedGerenciaSnapshot =
      firstAssignedGerenciaSnapshot(
        snapshotFromAssignedGerenciaFields(
          trustedLineage as Record<string, unknown> | null,
        ),
        await resolveWhatsappCloudApiAssignmentSnapshot(
          db,
          landing.user_id,
          promoCode,
        ),
        await resolveAssignedGerenciaSnapshot(
          db,
          landing.user_id,
          p.telefono_asignado,
          landing.id,
        ),
        snapshotFromAssignedGerenciaFields(p),
      );
    const newRow: Omit<ConversionRow, "id"> = {
      ...commercialIds,
      landing_id: trustedLineage?.landing_id ?? (landing.id?.trim() || null),
      user_id: landing.user_id,
      landing_name: trustedLineage?.landing_name || landing.name,
      phone: cleanPhone,
      email: payloadEmail || trustedLineage?.email || "",
      form_fn: trustedLineage?.form_fn || "",
      form_ln: trustedLineage?.form_ln || "",
      form_email: trustedLineage?.form_email || "",
      form_phone: trustedLineage?.form_phone || "",
      cuit_cuil: payloadCuitCuil || trustedLineage?.cuit_cuil || "",
      fn: payloadFn || trustedLineage?.fn || "",
      ln: payloadLn || trustedLineage?.ln || "",
      ct: norm(geo.ct) || trustedLineage?.ct || "",
      st: norm(geo.st) || trustedLineage?.st || "",
      zip: norm(geo.zip || p.zip) || trustedLineage?.zip || "",
      country: norm(geo.country) || trustedLineage?.country || "",
      fbp: norm(p.fbp) || trustedLineage?.fbp || "",
      fbc: norm(p.fbc) || trustedLineage?.fbc || "",
      ...metaOriginPatch(p, trustedLineage),
      geo_source: payloadGeoSource !== "none"
        ? payloadGeoSource
        : (norm(trustedLineage?.geo_source) || "none"),
      meta_pixel_id: resolvedPixelId,
      dataset_id: inboundDatasetId || norm(trustedLineage?.dataset_id),
      pixel_attribution_source: trustedLineage ? "stored_attribution" : "",
      pixel_attribution_conversion_id: trustedLineage?.id ?? null,
      source_platform: preserveJourneyOrigin(trustedLineage?.source_platform,inboundSourcePlatform),
      ctwa_clid: inboundCtwaClid || trustedLineage?.ctwa_clid || "",
      atrio_id: inboundAtrioId || trustedLineage?.atrio_id || "",
      atrio_client_id: trustedLineage?.atrio_client_id ?? null,
      atrio_slug: trustedLineage?.atrio_slug || "",
      atrio_players_id: inboundAtrioPlayersId ||
        trustedLineage?.atrio_players_id || "",
      lead_atrio_id: inboundAtrioId,
      lead_atrio_players_id: inboundAtrioPlayersId,
      pixel_id: resolvedPixelId,
      contact_event_id: "",
      contact_event_time: null,
      sendContactPixel: false,
      contact_payload_raw: "",
      lead_event_id: leadEventId,
      lead_event_time: leadEventTime,
      lead_payload_raw: leadPayloadRaw,
      lead_player_username: leadPlayerUsername,
      purchase_event_id: "",
      purchase_event_time: null,
      purchase_payload_raw: "",
      test_event_code: testEventCode,
      client_ip: payloadClientIp(p) || trustedLineage?.client_ip || "",
      agent_user: inboundUserAgent(p) || trustedLineage?.agent_user || "",
      device_type: norm(p.device_type) || trustedLineage?.device_type || "",
      event_source_url: eventSourceUrl || trustedLineage?.event_source_url ||
        "",
      estado: "lead",
      valor: 0,
      currency: resolveConversionRowCurrency(
        config,
        pixelConfigs,
        resolvedPixelId,
        canonicalLeadWorkspaceCurrency,
        trustedLineage?.currency,
      ),
      workspace_resolution_source: canonicalLeadWorkspaceResolution.source,
      contact_status_capi: "",
      lead_status_capi: "",
      purchase_status_capi: "",
      observaciones: appendObservation(
        appendObservation(matchSourceToken, leadWorkspaceGuard.observation),
        promoIsConflicting ? `promo_conflict:${promoCoherence}` : "",
      ),
      external_id: generatedExternalId,
      ...urlAttribution(p, trustedLineage),
      utm_campaign: norm(p.utm_campaign) || trustedLineage?.utm_campaign || "",
      telefono_asignado: norm(p.telefono_asignado) ||
        trustedLineage?.telefono_asignado || "",
      ...snapshotPatch(assignedGerencia),
      ...eventGerenciaPatch(
        "lead",
        eventGerencia,
        promoCode,
        leadAttributionStatus,
        trustedLineage?.id ?? null,
      ),
      promo_code: promoIsConflicting ? "" : promoCode,
      geo_city: geo.geo_city || trustedLineage?.geo_city || "",
      geo_region: geo.geo_region || trustedLineage?.geo_region || "",
      geo_country: geo.geo_country || trustedLineage?.geo_country || "",
    };

    const { data: inserted, error: insertError } = await db
      .from("conversions")
      .insert(newRow)
      .select("id")
      .single();

    if (insertError || !inserted?.id) {
      if (insertError?.code === "23505" && promoCodeIsFull) {
        const { data: existingAfterConflict } = await db
          .from("conversions")
          .select("id")
          .eq("user_id", landing.user_id)
          .eq("promo_code", promoCode)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (existingAfterConflict?.id) {
          return ignoreLeadDuplicateByPromoCode(
            db,
            landing.user_id,
            existingAfterConflict.id,
            promoCode,
            leadPayloadRaw,
            ctx,
            {
              dedupe_source: "unique_violation",
              action_event_id: norm(p.action_event_id),
              error: insertError.message,
            },
          );
        }
      }

      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "ERROR",
        "LEAD sin match por promo_code y error al crear fila",
        JSON.stringify({
          promo_code: promoCode,
          phone: cleanPhone,
          error: insertError?.message ?? "unknown",
        }),
        undefined,
        undefined,
        undefined,
        safePayloadRaw(p),
        "sin match por promo_code y fallo al crear fila",
      );
      return textResponse("Error al crear fila LEAD sin match", 500);
    }

    const createdId = inserted.id;
    targetId = createdId;
    leadMatchMode = "created_new";
    await linkWhatsappCloudApiAssignmentToConversion(
      db,
      whatsappCloudApiAssignmentLineage,
      createdId,
    );

    await writeLog(
      db,
      landing.user_id,
      "handleLead",
      "INFO",
      "LEAD sin match por promo_code: creado nuevo",
      JSON.stringify({
        promo_code_received: promoCode,
        promo_code_attributed: newRow.promo_code,
        phone: cleanPhone,
        agency_id: inboundAgencyId,
        bot_phone: botPhone,
        event_gerencia_id: eventGerencia.gerencia_id,
        attribution_source_conversion_id: trustedLineage?.id ?? null,
        whatsapp_cloud_api_assignment_id:
          whatsappCloudApiAssignmentLineage?.assignmentId ?? null,
        conversion_id: createdId,
      }),
      createdId,
      undefined,
      undefined,
      safePayloadRaw(p),
      "lead creado sin match (match: created_new)",
    );
    if (!inboundExternalId && cleanPhone) {
      await writeLog(
        db,
        landing.user_id,
        "handleLead",
        "INFO",
        "external_id generado por hash de phone (created_new)",
        JSON.stringify({
          conversion_id: createdId,
          source: "phone_hash",
          phone: cleanPhone,
        }),
        createdId,
        undefined,
        undefined,
        safePayloadRaw(p),
        "external_id generado por hash de phone",
      );
    }
  } else {
    // 4) Update existing row
    const leadEventFields = {
      lead_event_id: leadEventId,
      lead_event_time: leadEventTime,
      lead_payload_raw: leadPayloadRaw,
      lead_player_username: leadPlayerUsername,
      lead_atrio_id: inboundAtrioId,
      lead_atrio_players_id: inboundAtrioPlayersId,
      ...eventGerenciaPatch(
        "lead",
        eventGerencia,
        promoCode,
        leadAttributionStatus,
        targetId,
      ),
    };
    const updates: Record<string, unknown> = {
      ...leadEventFields,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      estado: "lead",
    };
    if (inboundMetaPixelId) {
      updates.meta_pixel_id = inboundMetaPixelId;
      updates.pixel_id = inboundMetaPixelId;
      updates.currency = resolveCurrencyForPixel(
        config,
        pixelConfigs,
        inboundMetaPixelId,
      );
    }
    if (testEventCode) updates.test_event_code = testEventCode;
    if (payloadCuitCuil) updates.cuit_cuil = payloadCuitCuil;
    if (geo.ct) updates.ct = geo.ct;
    if (geo.st) updates.st = geo.st;
    if (geo.zip) updates.zip = geo.zip;
    if (geo.country) updates.country = geo.country;
    if (geo.geo_city) updates.geo_city = geo.geo_city;
    if (geo.geo_region) updates.geo_region = geo.geo_region;
    if (geo.geo_country) updates.geo_country = geo.geo_country;
    if (hasPayloadGeo(geo)) updates.geo_source = "payload";
    const { data: cur } = await db
      .from("conversions")
      .select("*")
      .eq("id", targetId)
      .single();
    const currentRow = cur as ConversionRow | null;
    if (trustedJourneyPixel(currentRow)) {
      updates.pixel_id = trustedJourneyPixel(currentRow);
      updates.meta_pixel_id = trustedJourneyPixel(currentRow);
    }
    Object.assign(updates, urlAttribution(p, currentRow));
    updates.event_source_url = eventSourceUrl || currentRow?.event_source_url ||
      "";
    const guardedUpdateWorkspaceResolution =
      await resolveGuardedWorkspaceResolution(
        db,
        landing.user_id,
        p,
        landing,
        {
          eventGerencia,
          rows: [promoRow, currentRow],
          promoCode,
        },
      );
    const updateWorkspaceResolution =
      guardedUpdateWorkspaceResolution.resolution;
    leadWorkspaceGuard = guardedUpdateWorkspaceResolution.guard;
    const updateWorkspaceCurrency = updateWorkspaceResolution.currency;
    if (updateWorkspaceCurrency) {
      updates.currency = resolveConversionRowCurrency(
        config,
        pixelConfigs,
        inboundMetaPixelId ||
          norm(currentRow?.pixel_id || currentRow?.meta_pixel_id),
        updateWorkspaceCurrency,
        currentRow?.currency,
      );
      updates.workspace_resolution_source = updateWorkspaceResolution.source;
    }
    const currentOriginSource = norm(
      (cur as Record<string, unknown> | null)?.source_platform,
    );
    const effectiveOriginSource = currentOriginSource || inboundSourcePlatform;
    if (!currentOriginSource && inboundSourcePlatform) {
      updates.source_platform = inboundSourcePlatform;
    }
    if (
      isClickToWhatsAppSource(effectiveOriginSource) &&
      !normalizeCtwaClid((cur as Record<string, unknown> | null)?.ctwa_clid) &&
      inboundCtwaClid
    ) {
      updates.ctwa_clid = inboundCtwaClid;
    }
    Object.assign(updates, metaOriginPatch(p, currentRow));
    if (
      inboundDatasetId &&
      !norm((cur as Record<string, unknown> | null)?.dataset_id)
    ) {
      updates.dataset_id = inboundDatasetId;
    }
    if (inboundAtrioId) {
      updates.lead_atrio_id = inboundAtrioId;
      if (!norm(currentRow?.atrio_id)) updates.atrio_id = inboundAtrioId;
    }
    if (inboundAtrioPlayersId) {
      updates.lead_atrio_players_id = inboundAtrioPlayersId;
      if (!norm(currentRow?.atrio_players_id)) {
        updates.atrio_players_id = inboundAtrioPlayersId;
      }
    }
    if (payloadFn) updates.fn = payloadFn;
    if (payloadLn) updates.ln = payloadLn;
    if (payloadEmail) updates.email = payloadEmail;
    // Fill promo_code if row didn't have it
    if (promoCode && isFullPromoCode(promoCode) && !cur?.promo_code) {
      updates.promo_code = promoCode;
    }
    if (
      !norm((cur as Record<string, unknown> | null)?.external_id) && cleanPhone
    ) {
      updates.external_id = await sha256(cleanPhone);
    }
    if (
      !norm((cur as Record<string, unknown> | null)?.assigned_gerencia_label)
    ) {
      const assignedPhone = norm(p.telefono_asignado) ||
        norm((cur as Record<string, unknown> | null)?.telefono_asignado);
      Object.assign(
        updates,
        snapshotPatch(
          firstAssignedGerenciaSnapshot(
            await resolveWhatsappCloudApiAssignmentSnapshot(
              db,
              landing.user_id,
              promoCode,
            ),
            await resolveAssignedGerenciaSnapshot(
              db,
              landing.user_id,
              assignedPhone,
              landing.id,
            ),
            snapshotFromAssignedGerenciaFields(p),
          ),
        ),
      );
    }
    updates.observaciones = appendObservation(
      appendObservation(cur?.observaciones ?? "", matchSourceToken),
      leadWorkspaceGuard.observation,
    );
    if (commercialOwner) {
      // A phone/time match can advance the Lead but cannot assign the Contact's owner.
      const matchedPromo = promoCodeIsFull && !leadWorkspaceGuard.conflict && leadMatchMode === "promo_code" &&
        canUsePromoForJourney(promoCoherence) && !promoIsConflicting;
      const scopedUpdate = (fields: Record<string, unknown>) => db.from("conversions")
        .update(matchedPromo ? {...fields, ...commercialIds} : fields, {count:"exact"})
        .eq("user_id", landing.user_id).eq("id",targetId)
        .or(`pbadmin_user_id.is.null,and(pbadmin_user_id.eq.${commercialOwner.userId},pbadmin_administration_id.eq.${commercialOwner.administrationId})`);
      const open = currentRow?.estado === "purchase" ? null : await scopedUpdate(updates).neq("estado","purchase");
      if (open?.error) throw open.error;
      if (!open?.count) {
        // The purchase may have won the race after our SELECT. Only append the
        // delayed Lead milestone; the payment keeps its state and captured fields.
        const paid = await scopedUpdate(leadEventFields).eq("estado","purchase");
        if (paid.error) throw paid.error;
        if (!paid.count) return textResponse("El contacto cambi\u00f3 de cliente durante el proceso. Reintent\u00e1 el env\u00edo.", 503);
      }
    } else {
      await db.from("conversions").update(updates).eq("id",targetId);
    }
  }

  // Geo enrichment
  const { data: row } = await db.from("conversions").select("*").eq(
    "id",
    targetId,
  ).single();
  if (!row) return textResponse("Error al leer fila LEAD", 500);
  if (ctx) ctx.conversionId = targetId ?? undefined;

  const effectiveConfig = resolveEffectiveConfigForPixel(
    config,
    pixelConfigs,
    row.pixel_id,
  );
  await ensureGeoOnRow(
    db,
    targetId!,
    row.phone,
    row.client_ip,
    {
      ct: row.ct,
      st: row.st,
      country: row.country,
      zip: row.zip,
      geo_city: row.geo_city,
      geo_region: row.geo_region,
      geo_country: row.geo_country,
    },
    norm((row as Record<string, unknown>).geo_source),
    effectiveConfig,
  );
  await ensureSexOnRow(db, targetId!, row.cuit_cuil, row.fn);

  const { data: fresh } = await db.from("conversions").select("*").eq(
    "id",
    targetId,
  ).single();
  const fullRow = (fresh ?? row) as ConversionRow;
  if (ctx) ctx.inboxPromoCode = norm(fullRow.promo_code);
  const allowLeadPixelFallback = hasContactContext(fullRow);
  const capiRow = fullRow;

  const whatsappPixel = trustedJourneyPixel(fullRow);
  const whatsappMapping = pixelConfigs.find((pixel) => norm(pixel.pixel_id) === whatsappPixel)
    ?.whatsapp_milestone_meta_events;
  const mappedFirstMessage = Boolean(
    isWhatsappFirstMessage && whatsappMapping && leadMatchMode === "promo_code" &&
    normalizedSourcePlatform(fullRow.source_platform) !== "whatsapp_cloud_api" &&
    !norm(fullRow.atrio_id) && !norm(fullRow.lead_atrio_id)
  );
  let ok = false;
  let originPending: boolean;
  // Start recording as soon as the Lead is durable, so a slow Meta call
  // doesn't hold up acquisition. Its result only affects the response after
  // the original CAPI handler finishes, including when registration fails.
  const eligibleOrigin = commercialOwner && !leadWorkspaceGuard?.conflict && promoCodeIsFull && !promoIsConflicting &&
    (leadMatchMode === "promo_code" && canUsePromoForJourney(promoCoherence) || leadMatchMode === "created_new");
  const enrollment = eligibleOrigin
    ? recordCommercialJourney(db, p, landing.user_id, cleanPhone, fullRow, promoCode, leadEventTime)
    : null;
  try {
    await writeLog(
      db,
      landing.user_id,
      "handleLead",
      "INFO",
      "LEAD procesado",
      JSON.stringify({
        phone: cleanPhone,
        promo_code_received: promoCode,
        promo_code_attributed: fullRow.promo_code,
        matched: !!targetId,
        match_mode: leadMatchMode,
        promo_coherence: promoCoherence,
        event_gerencia_id: eventGerencia.gerencia_id,
        event_gerencia_status: eventGerencia.resolution_status,
      }),
      targetId!,
      undefined,
      undefined,
      safePayloadRaw(p),
      `lead procesado (match: ${leadMatchMode})`,
    );

    if (leadWorkspaceGuard?.conflict) {
      await skipMetaCapiForWorkspaceConflict(
        db,
        fullRow,
        targetId!,
        "Lead",
        leadEventId,
        leadWorkspaceGuard,
        leadPayloadRaw,
      );
      return textResponse(
        `Fila LEAD procesada. CAPI omitido por conflicto de workspace. match_mode:${leadMatchMode}`,
      );
    }

    if (mappedFirstMessage) {
      if (fullRow.conversation_started_event_id === leadEventId) {
        await sendMktWhatsAppUsernameMeta(db, {
          leadId: norm(p.action_event_id) || leadEventId,
          userId: landing.user_id,
          conversionId: targetId!,
          phone: cleanPhone,
          promo: promoCode,
          occurredAt: leadEventTime,
          milestone: "first_message",
          inputTrace: {
            ...(["LEAD", "FIRST_CUSTOMER_MESSAGE"].includes(norm(p.action)) ? { action: norm(p.action) } : {}),
            ...(/^[1-9]\d{0,17}$/.test(norm(p.action_event_id)) ? { action_event_id: norm(p.action_event_id) } : {}),
            ...(/^[1-9]\d{0,17}$/.test(norm(p.manager_id)) ? { manager_id: norm(p.manager_id) } : {}),
            ...(/^[1-9]\d{0,17}$/.test(norm(p.agency_id)) ? { agency_id: norm(p.agency_id) } : {}),
          },
        });
      }
    } else {
      ok = await sendToMetaCAPI(
        db,
        effectiveConfig,
        pixelConfigs,
        capiRow,
        targetId!,
        "Lead",
        leadEventId,
        leadEventTime,
        undefined,
        testEventCode || undefined,
        {
          allowPixelFallback: allowLeadPixelFallback,
          pixelFallbackDisabledReason: "lead_without_contact_payload",
        },
      );
    }
  } finally {
    // Wait even when the CAPI path throws. Its original exception takes precedence.
    originPending = await enrollment === "pending";
  }
  if (originPending) return textResponse(COMMERCIAL_ORIGIN_PENDING, 503);
  if (mappedFirstMessage) return textResponse("Primer mensaje procesado.");
  if (ok) {
    const modeText = leadMatchMode === "promo_code"
      ? "promo_code"
      : leadMatchMode === "bot_phone_timestamp_fallback"
      ? "bot_phone+dateTime"
      : "created_new";
    return textResponse(
      leadMatchMode === "created_new"
        ? "No se encontro un Contact previo para este LEAD (sin match por promo_code ni por fallback de tiempo+telefono asignado). Se creo una nueva fila LEAD y se proceso correctamente. match_mode:created_new"
        : `Fila LEAD procesada. match_mode:${modeText}`,
    );
  }
  const modeText = leadMatchMode === "promo_code"
    ? "promo_code"
    : leadMatchMode === "bot_phone_timestamp_fallback"
    ? "bot_phone+dateTime"
    : "created_new";
  return textResponse(
    leadMatchMode === "created_new"
      ? "No se encontro un Contact previo para este LEAD (sin match por promo_code ni por fallback de tiempo+telefono asignado). Se creo una nueva fila LEAD, pero fallo el envio a Meta CAPI (revisar token, pixel o pestana Logs). match_mode:created_new"
      : `LEAD procesado. Error al enviar a Meta CAPI (revisar token, pixel o pestana Logs). match_mode:${modeText}`,
  );
}

async function handleCompleteRegistration(
  db: SupabaseClient,
  p: Params,
  landing: LandingRow,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  ctx?: ProcessingContext,
): Promise<Response> {
  const cleanPhone = sanitizePhone(p.phone);
  const botPhone = sanitizePhone(p.bot_phone);
  const inboundAgencyId = norm(p.agency_id);
  const playerUsername = playerUsernameFromPayload(p);
  const inboundAtrioPlayersId = atrioPlayersIdFromPayload(p);
  const promoCode = derivePromoCodeFromPayload(p);
  const promoCodeIsFull = isFullPromoCode(
    p.promo_code ?? p.promoCode ?? promoCode,
  );
  const registrationPayloadRaw = safePayloadRaw(p);
  const registrationEventId =
    norm(p.action_event_id || p.registration_event_id || p.event_id) ||
    generateEventId();
  const registrationEventTime = toValidEventTime(
    p.registration_event_time || p.event_time || Math.floor(Date.now() / 1000),
  );
  const inboundMetaPixelId = norm(p.meta_pixel_id || p.pixel_id);
  const inboundDatasetId = norm(p.dataset_id || p.meta_messaging_dataset_id);
  const inboundSourcePlatform = norm(p.source_platform);
  const inboundCtwaClid = ctwaClidForSource(p.ctwa_clid, inboundSourcePlatform);
  const eventGerencia = await resolveEventGerenciaSnapshot(
    db,
    landing.user_id,
    inboundAgencyId,
    botPhone,
  );

  if (!cleanPhone) {
    await writeLog(
      db,
      landing.user_id,
      "handleCompleteRegistration",
      "ERROR",
      "COMPLETEREGISTRATION rechazado: falta phone",
      safePayloadRaw(p),
      undefined,
      undefined,
      undefined,
      registrationPayloadRaw,
      "rechazado: falta phone",
    );
    return textResponse("Faltan parametros: phone requerido", 400);
  }

  let targetRow: ConversionRow | null = null;
  let matchMode = "none";
  let promoCoherence: PromoGerenciaCoherence = "not_found";

  if (promoCodeIsFull) {
    const { data } = await db
      .from("conversions")
      .select("*")
      .eq("user_id", landing.user_id)
      .eq("promo_code", promoCode)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    const promoRow = data as ConversionRow | null;
    promoCoherence = evaluatePromoGerenciaCoherence({
      promoFound: Boolean(promoRow?.id),
      promoPlayerPhone: promoRow?.phone,
      eventPlayerPhone: cleanPhone,
      promoGerenciaId: promoJourneyGerenciaId(promoRow),
      eventGerenciaId: eventGerencia.gerencia_id,
    });
    if (promoRow?.id && canUsePromoForJourney(promoCoherence)) {
      targetRow = promoRow;
      matchMode = `promo_${promoCoherence}`;
    }
  }

  if (!targetRow && !promoCodeIsFull) {
    const trustedLineage = await findLatestTrustedGerenciaLineage(
      db,
      landing.user_id,
      cleanPhone,
      eventGerencia.gerencia_id,
    );
    if (trustedLineage?.id) {
      targetRow = trustedLineage;
      matchMode = "trusted_gerencia_lineage";
    }
  }

  if (!targetRow && !promoCodeIsFull) {
    const { data } = await db
      .from("conversions")
      .select("*")
      .eq("user_id", landing.user_id)
      .eq("phone", cleanPhone)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    targetRow = data as ConversionRow | null;
    if (targetRow?.id) matchMode = "latest_phone_fallback";
  }

  const registrationStatus = matchMode === "none" ? "created_new" : matchMode;
  const { fn: payloadFn, ln: payloadLn } = deriveNameFromPayload(p);
  const payloadEmail = sanitizeEmail(p.email);
  const payloadCuitCuil = deriveCuitCuilFromPayload(p);
  const registrationWorkspaceResolution =
    await resolveCanonicalWorkspaceResolution(
      db,
      landing.user_id,
      p,
      landing,
      { eventGerencia, rows: [targetRow], promoCode },
    );
  const registrationWorkspaceCurrency =
    registrationWorkspaceResolution.currency;

  if (targetRow?.id) {
    const targetRegistrationWorkspaceResolution =
      await resolveCanonicalWorkspaceResolution(
        db,
        landing.user_id,
        p,
        landing,
        { eventGerencia, rows: [targetRow], promoCode },
      );
    const targetRegistrationWorkspaceCurrency =
      targetRegistrationWorkspaceResolution.currency;
    const updates: Record<string, unknown> = {
      phone: cleanPhone,
      estado: norm(targetRow.estado) === "purchase" ? "purchase" : "lead",
      ...urlAttribution(p, targetRow),
      ...metaOriginPatch(p, targetRow),
      registration_event_id: registrationEventId,
      registration_event_time: registrationEventTime,
      registration_payload_raw: registrationPayloadRaw,
      registration_player_username: playerUsername,
      registration_atrio_players_id: inboundAtrioPlayersId,
      ...eventGerenciaPatch(
        "registration",
        eventGerencia,
        promoCode,
        registrationStatus,
        targetRow.id,
      ),
    };
    if (inboundMetaPixelId && !trustedJourneyPixel(targetRow)) {
      updates.meta_pixel_id = inboundMetaPixelId;
      updates.pixel_id = inboundMetaPixelId;
    }
    const resolvedRegistrationCurrency = resolveConversionRowCurrency(
      config,
      pixelConfigs,
      inboundMetaPixelId || norm(targetRow.pixel_id),
      targetRegistrationWorkspaceCurrency,
      targetRow.currency,
    );
    if (resolvedRegistrationCurrency) {
      updates.currency = resolvedRegistrationCurrency;
      updates.workspace_resolution_source =
        targetRegistrationWorkspaceResolution.source;
    }
    if (inboundDatasetId && !norm(targetRow.dataset_id)) {
      updates.dataset_id = inboundDatasetId;
    }
    if (playerUsername && !norm(targetRow.lead_player_username)) {
      updates.lead_player_username = playerUsername;
    }
    if (inboundAtrioPlayersId) {
      updates.registration_atrio_players_id = inboundAtrioPlayersId;
      if (!norm(targetRow.atrio_players_id)) {
        updates.atrio_players_id = inboundAtrioPlayersId;
      }
    }
    if (payloadFn) updates.fn = payloadFn;
    if (payloadLn) updates.ln = payloadLn;
    if (payloadEmail) updates.email = payloadEmail;
    if (payloadCuitCuil) updates.cuit_cuil = payloadCuitCuil;
    await db.from("conversions").update(updates).eq("id", targetRow.id);
    if (ctx) {
      ctx.conversionId = targetRow.id;
      ctx.inboxPromoCode = norm(targetRow.promo_code || promoCode);
    }
    await writeLog(
      db,
      landing.user_id,
      "handleCompleteRegistration",
      "INFO",
      "COMPLETEREGISTRATION procesado",
      JSON.stringify({
        phone: cleanPhone,
        player_username: playerUsername,
        promo_code_received: promoCode,
        match_mode: matchMode,
        promo_coherence: promoCoherence,
        event_gerencia_id: eventGerencia.gerencia_id,
      }),
      targetRow.id,
      undefined,
      undefined,
      registrationPayloadRaw,
      `registro procesado (match: ${matchMode})`,
    );
    const { data: fresh } = await db
      .from("conversions")
      .select("*")
      .eq("id", targetRow.id)
      .single();
    const fullRow = (fresh ?? { ...targetRow, ...updates }) as ConversionRow;
    const effectiveConfig = resolveEffectiveConfigForPixel(
      config,
      pixelConfigs,
      fullRow.pixel_id || fullRow.meta_pixel_id,
    );
    if (
      norm(p.action) === "WHATSAPP_ACCOUNT_CREATED" && matchMode === "promo_code" &&
      pixelConfigs.some((pixel) => norm(pixel.pixel_id) === trustedJourneyPixel(fullRow) && pixel.whatsapp_milestone_meta_events)
    ) {
      return textResponse("Alta de cuenta registrada.");
    }
    const ok = await sendToMetaCAPI(
      db,
      effectiveConfig,
      pixelConfigs,
      fullRow,
      targetRow.id,
      "CompleteRegistration",
      registrationEventId,
      registrationEventTime,
      undefined,
      norm(fullRow.test_event_code) || undefined,
      {
        allowPixelFallback: hasContactContext(fullRow),
        pixelFallbackDisabledReason: "registration_without_contact_payload",
      },
    );
    return textResponse(
      ok
        ? `COMPLETEREGISTRATION procesado. match_mode:${matchMode}`
        : `COMPLETEREGISTRATION procesado, pero fallo el envio a Meta CAPI. match_mode:${matchMode}`,
    );
  }

  const resolvedPixelId = inboundMetaPixelId || config.pixel_id || "";
  const eventSourceUrl = await deriveEventSourceUrl(
    db,
    landing.name,
    norm(p.event_source_url),
  );
  const geo = resolveGeoForPayload(p);
  const payloadGeoSource: GeoSource = hasPayloadGeo(geo) ? "payload" : "none";
  const assignedGerencia = await resolveAssignedGerenciaSnapshot(
    db,
    landing.user_id,
    p.telefono_asignado,
    landing.id,
  );
  const generatedExternalId = norm(p.external_id) ||
    (cleanPhone ? await sha256(cleanPhone) : generateEventId());
  const newRow: Omit<ConversionRow, "id"> = {
    landing_id: landing.id?.trim() || null,
    user_id: landing.user_id,
    landing_name: landing.name,
    phone: cleanPhone,
    email: payloadEmail,
    form_fn: "",
    form_ln: "",
    form_email: "",
    form_phone: "",
    cuit_cuil: payloadCuitCuil,
    fn: payloadFn,
    ln: payloadLn,
    ct: norm(geo.ct),
    st: norm(geo.st),
    zip: norm(geo.zip || p.zip),
    country: norm(geo.country),
    fbp: norm(p.fbp),
    fbc: norm(p.fbc),
    ...metaOriginPatch(p),
    geo_source: payloadGeoSource,
    meta_pixel_id: resolvedPixelId,
    dataset_id: inboundDatasetId,
    pixel_attribution_source: "",
    pixel_attribution_conversion_id: null,
    source_platform: inboundSourcePlatform,
    ctwa_clid: inboundCtwaClid,
    pixel_id: resolvedPixelId,
    contact_event_id: "",
    contact_event_time: null,
    sendContactPixel: false,
    contact_payload_raw: "",
    lead_event_id: "",
    lead_event_time: null,
    lead_payload_raw: "",
    purchase_event_id: "",
    purchase_event_time: null,
    purchase_payload_raw: "",
    test_event_code: norm(p.test_event_code),
    client_ip: payloadClientIp(p),
    agent_user: inboundUserAgent(p),
    device_type: norm(p.device_type),
    event_source_url: eventSourceUrl,
    estado: "lead",
    valor: 0,
    currency: resolveConversionRowCurrency(
      config,
      pixelConfigs,
      resolvedPixelId,
      registrationWorkspaceCurrency,
    ),
    workspace_resolution_source: registrationWorkspaceResolution.source,
    contact_status_capi: "",
    lead_status_capi: "",
    purchase_status_capi: "",
    observaciones: "match_source:complete_registration_created_new",
    external_id: generatedExternalId,
    ...urlAttribution(p),
    utm_campaign: norm(p.utm_campaign),
    telefono_asignado: norm(p.telefono_asignado),
    ...snapshotPatch(assignedGerencia),
    lead_player_username: "",
    registration_event_id: registrationEventId,
    registration_event_time: registrationEventTime,
    registration_payload_raw: registrationPayloadRaw,
    registration_player_username: playerUsername,
    atrio_players_id: inboundAtrioPlayersId,
    registration_atrio_players_id: inboundAtrioPlayersId,
    ...eventGerenciaPatch(
      "registration",
      eventGerencia,
      promoCode,
      registrationStatus,
      null,
    ),
    purchase_player_username: "",
    promo_code: promoCodeIsFull ? promoCode : "",
    geo_city: geo.geo_city,
    geo_region: geo.geo_region,
    geo_country: geo.geo_country,
  };

  const { data: inserted, error } = await db
    .from("conversions")
    .insert(newRow)
    .select("id")
    .single();
  if (error || !inserted?.id) {
    await writeLog(
      db,
      landing.user_id,
      "handleCompleteRegistration",
      "ERROR",
      "COMPLETEREGISTRATION sin match y error al crear fila",
      JSON.stringify({
        phone: cleanPhone,
        player_username: playerUsername,
        error: error?.message ?? "unknown",
      }),
      undefined,
      undefined,
      undefined,
      registrationPayloadRaw,
      "registro sin match: fallo al crear fila",
    );
    return textResponse(
      "Error al crear fila COMPLETEREGISTRATION sin match",
      500,
    );
  }
  if (ctx) {
    ctx.conversionId = inserted.id;
    ctx.inboxPromoCode = newRow.promo_code;
  }
  await writeLog(
    db,
    landing.user_id,
    "handleCompleteRegistration",
    "INFO",
    "COMPLETEREGISTRATION sin match: creado nuevo",
    JSON.stringify({
      phone: cleanPhone,
      player_username: playerUsername,
      promo_code: promoCode,
      conversion_id: inserted.id,
    }),
    inserted.id,
    undefined,
    undefined,
    registrationPayloadRaw,
    "registro creado sin match",
  );
  const { data: fresh } = await db
    .from("conversions")
    .select("*")
    .eq("id", inserted.id)
    .single();
  const fullRow = (fresh ?? { ...newRow, id: inserted.id }) as ConversionRow;
  const effectiveConfig = resolveEffectiveConfigForPixel(
    config,
    pixelConfigs,
    fullRow.pixel_id || fullRow.meta_pixel_id,
  );
  const ok = await sendToMetaCAPI(
    db,
    effectiveConfig,
    pixelConfigs,
    fullRow,
    inserted.id,
    "CompleteRegistration",
    registrationEventId,
    registrationEventTime,
    undefined,
    norm(fullRow.test_event_code) || undefined,
    {
      allowPixelFallback: hasContactContext(fullRow),
      pixelFallbackDisabledReason: "registration_without_contact_payload",
    },
  );
  return textResponse(
    ok
      ? "COMPLETEREGISTRATION recibido sin match: fila creada"
      : "COMPLETEREGISTRATION recibido sin match: fila creada, pero fallo el envio a Meta CAPI",
  );
}

/** Only a stored link or an original campaign event can identify a historical journey root.
 * Derived repeat rows carry copied acquisition data and must not become a new root. */
function journeyWasOpen(row: ConversionRow | null | undefined, eventTime: number): boolean {
  if (!row) return false;
  const observed = [row.contact_event_time, row.lead_event_time, row.registration_event_time]
    .map(Number).filter(time => Number.isFinite(time) && time > 0);
  const openedAt = observed.length ? Math.min(...observed) : Date.parse(row.created_at ?? "") / 1000;
  return Number.isFinite(openedAt) && openedAt <= eventTime;
}

function purchaseJourneyStart(row: ConversionRow | null | undefined, eventTime: number, exactPromo = false): string | null {
  if (!row || row.estado !== "purchase") return null;
  const purchasedAt = Number(row.purchase_event_time) || Math.floor(Date.parse(row.created_at ?? "") / 1000);
  if (!exactPromo && (!purchasedAt || purchasedAt > eventTime)) return null;
  if (row.purchase_journey_start_id && UUID_PATTERN.test(row.purchase_journey_start_id)) return row.purchase_journey_start_id;
  const originalEvent = row.contact_event_id || row.lead_event_id || row.registration_event_id;
  return row.id && UUID_PATTERN.test(row.id) && isFullPromoCode(row.promo_code) && originalEvent ? row.id : null;
}

// Read purchase activity in business time. A late delivery may be the latest INSERT but belong to an older campaign.
async function latestBuyerPurchase(
  db: SupabaseClient, userId: string, phone: string, currency: string,
  account: {purchase_gerencia_id: number | null; purchase_player_username: string}, eventTime: number,
): Promise<{ any: boolean; latest: ConversionRow | null }> {
  const base = () => purchaseHistoryQuery(db, "*", userId, phone, currency, account)
    .order("purchase_event_time", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
  const {data, error} = await base().limit(1).maybeSingle();
  if (error) throw error;
  const latest = data as unknown as ConversionRow | null;
  const latestTime = latest && (Number(latest.purchase_event_time) || Date.parse(latest.created_at ?? "") / 1000);
  if (!latest || (latestTime && latestTime <= eventTime)) return {any: !!latest, latest};
  const cut = new Date(eventTime * 1000).toISOString();
  const previous = await base().or(`purchase_event_time.lte.${eventTime},and(purchase_event_time.is.null,created_at.lte.${cut})`)
    .limit(1).maybeSingle();
  if (previous.error) throw previous.error;
  return {any: true, latest: previous.data as unknown as ConversionRow | null};
}

function trustedBuyerPurchase(
  row: ConversionRow | null, gerenciaId: number | null, username: string,
): ConversionRow | null {
  return row && gerenciaId && rowIsTrustedLineageForGerencia(row, gerenciaId) &&
      purchaseLineageMatchesAccount(row, username, gerenciaId) ? row : null;
}

function commercialOwnerMatches(payload: Params, row: ConversionRow): boolean {
  const owner = verifiedPbadminContext(payload);
  return !owner || row.pbadmin_user_id == null && row.pbadmin_administration_id == null ||
    owner.userId === row.pbadmin_user_id && owner.administrationId === row.pbadmin_administration_id;
}

function purchaseLineageOwnerMatches(payload: Params, row: ConversionRow): boolean {
  if (normalizedSourcePlatform(payload.source_platform) === "atrio" && !compatibleAtrioIdentity(row, {
    purchase_atrio_id: atrioIdFromPayload(payload),
    purchase_atrio_players_id: atrioPlayersIdFromPayload(payload),
    atrio_client_id: atrioClientIdFromPayload(payload),
  })) return false;
  if (row.purchase_pbadmin_user_id == null && row.purchase_pbadmin_administration_id == null) {
    return commercialOwnerMatches(payload, row);
  }
  const owner = verifiedPbadminContext(payload);
  return !owner ||
    owner.userId === row.purchase_pbadmin_user_id && owner.administrationId === row.purchase_pbadmin_administration_id;
}

function purchaseSenderFields(payload: Params): Partial<ConversionRow> {
  const owner = verifiedPbadminContext(payload);
  return owner ? {
    purchase_pbadmin_administration_id: owner.administrationId,
    purchase_pbadmin_user_id: owner.userId,
    ...(owner.name ? {purchase_pbadmin_user_name: owner.name} : {}),
  } : {};
}

function commercialLookupParams(payload: Params, tenant: string, phone: string, currency: string, time: number) {
  const owner = verifiedPbadminContext(payload);
  if (!owner || !phone || !currency) return null;
  return { p_user_id: tenant, p_administration_id: owner.administrationId, p_pbadmin_user_id: owner.userId,
    p_phone: phone, p_currency: currency, p_event_time: time };
}

function commercialPixelScope(p: Params, phone: string, currency: string, agency: number | null) {
  const owner = verifiedPbadminContext(p);
  if (!owner) return undefined;
  return {pbadmin_administration_id: owner.administrationId, pbadmin_user_id: owner.userId,
    currency, phone, purchase_gerencia_id: agency};
}

const COMMERCIAL_ORIGIN_PENDING = "Primer mensaje procesado. Registro del origen pendiente de reintento.";

function signedLeadMatches(payload: Params, storedRaw: unknown): boolean {
  const owner = verifiedPbadminContext(payload);
  if (!owner || !norm(payload.action_event_id) || typeof storedRaw !== "string") return false;
  let stored: Params;
  try { stored = JSON.parse(storedRaw); } catch { return false; }
  if (!stored || typeof stored !== "object") return false;
  return Number(stored.pbadmin_administration_id) === owner.administrationId && Number(stored.pbadmin_user_id) === owner.userId &&
    ["action_event_id","manager_id","agency_id","event_time","dateTime","currency"].every(key => norm(stored[key]) === norm(payload[key])) &&
    sanitizePhone(stored.phone) === sanitizePhone(payload.phone) && derivePromoCodeFromPayload(stored) === derivePromoCodeFromPayload(payload);
}

async function recordCommercialJourney(
  db: SupabaseClient, p: Params, tenant: string, phone: string, row: ConversionRow, promo: string, time: number,
): Promise<"recorded" | "pending" | "ignored"> {
  const args = commercialLookupParams(p, tenant, phone, row.currency, time);
  if (!args || !row.id || row.promo_code !== promo || !isFullPromoCode(promo) || !commercialOwnerMatches(p, row)) return "ignored";
  try {
    const {data,error} = await db.rpc("record_pbadmin_contact_journey", {...args, p_promo_code: promo, p_conversion_id: row.id});
    if (!error) return data === true ? "recorded" : "ignored";
  } catch { /* Preserve an explicit, retryable receipt after the existing Lead handler finishes. */ }
  return "pending";
}

async function enrollExistingCommercialLead(db: SupabaseClient, p: Params, tenant: string, row: ConversionRow, landing?: LandingRow) {
  const owner = verifiedPbadminContext(p);
  if (!owner || !commercialOwnerMatches(p,row) || row.pbadmin_attribution_conversion_id || !row.lead_event_id ||
      row.lead_status_capi === WORKSPACE_CONFLICT_CAPI_STATUS || norm(row.observaciones).includes("workspace_conflict:")) return "ignored";
  const promo = derivePromoCodeFromPayload(p);
  const phone = sanitizePhone(p.phone);
  if (row.pbadmin_user_id != null) {
    if (!signedLeadMatches(p,row.lead_payload_raw)) return "ignored";
    return recordCommercialJourney(db,p,tenant,phone,row,promo,Number(row.lead_event_time));
  }
  // An earlier Lead matched only by phone/time is not proof of ownership.
  // The later signed first message can enroll its exact Contact independently,
  // without replacing the earlier Lead or sending that milestone a second time.
  const fallback = norm(row.lead_attribution_status).split("|")[0];
  if (!landing || !isFullPromoCode(promo) || row.promo_code !== promo || !phone || row.phone !== phone ||
      !hasContactContext(row) || norm(row.lead_incoming_promo_code) ||
      !["bot_phone_timestamp_fallback","whatsapp_cloud_api_phone_fallback"].includes(fallback)) return "ignored";
  const eventGerencia = await resolveEventGerenciaSnapshot(db,tenant,norm(p.agency_id),sanitizePhone(p.bot_phone));
  if (!eventGerencia.gerencia_id || eventGerencia.gerencia_id !== promoJourneyGerenciaId(row)) return "ignored";
  const workspace = await resolveGuardedWorkspaceResolution(db,tenant,p,landing,{eventGerencia,rows:[row],promoCode:promo});
  if (workspace.guard.conflict || workspace.resolution.currency !== row.currency) return "ignored";
  const time = toValidEventTime(p.lead_event_time || p.event_time || Math.floor(Date.now()/1000));
  return recordCommercialJourney(db,p,tenant,phone,row,promo,time);
}

// The commercial lookup can fail after the Lead has already reached Meta.
// An identical signed redelivery repairs just its enrollment, never the CAPI send.
async function recoverCommercialLeadInbox(db: SupabaseClient, p: Params, tenant: string, previous: {
  id: string; status: InboundStatus; response_body: string;
}, landing?: LandingRow): Promise<Response | null> {
  const owner = verifiedPbadminContext(p);
  const promo = derivePromoCodeFromPayload(p);
  if (!owner || !isFullPromoCode(promo) || !(previous.status === "received" ||
      previous.status === "error" && previous.response_body === COMMERCIAL_ORIGIN_PENDING)) return null;
  const receipt = await db.from("conversion_inbox").select("payload_raw")
    .eq("id",previous.id).eq("user_id",tenant).eq("action","LEAD").eq("pbadmin_tracking_verified",true).maybeSingle();
  if (receipt.error) return textResponse(COMMERCIAL_ORIGIN_PENDING,503);
  if (!signedLeadMatches(p,receipt.data?.payload_raw)) return null;
  const campaign = await db.from("conversions").select("*").eq("user_id",tenant).eq("phone",sanitizePhone(p.phone))
    .eq("promo_code",promo).or(`pbadmin_user_id.is.null,and(pbadmin_administration_id.eq.${owner.administrationId},pbadmin_user_id.eq.${owner.userId})`)
    .or("purchase_type.is.null,purchase_type.neq.repeat").order("created_at",{ascending:true}).limit(1).maybeSingle();
  if (campaign.error) return textResponse(COMMERCIAL_ORIGIN_PENDING,503);
  if (!campaign.data) return null;
  const result = await enrollExistingCommercialLead(db,p,tenant,campaign.data as ConversionRow,landing);
  if (result === "pending") return textResponse(COMMERCIAL_ORIGIN_PENDING,503);
  if (result === "ignored") return null;
  // A received inbox may belong to a running or interrupted CAPI handler.
  // Repairing its attribution is independent of completing that delivery.
  if (previous.status === "received") return null;
  const message = "Primer mensaje ya procesado. Origen registrado.";
  await finalizeInboundEvent(db,previous.id,"processed",200,message,campaign.data.id,promo);
  return textResponse(message);
}

function hasDirectCommercialJourney(source: ConversionRow | null): boolean {
  return Boolean(source?.promo_code || source?.contact_event_id || source?.lead_event_id ||
    source?.from_meta_ads || trustedJourneyPixel(source));
}

async function verifiedCommercialPurchaseJourney(
  db: SupabaseClient, p: Params, tenant: string, phone: string, currency: string, time: number, root?: string,
): Promise<Partial<ConversionRow>> {
  const context = commercialLookupParams(p, tenant, phone, currency, time);
  if (!context || !root) return {};
  const { data, error } = await db.rpc("verified_pbadmin_purchase_journey", {
    ...context,
    p_conversion_id: root,
  });
  if (error) throw error;
  return typeof data === "string" ? {purchase_pbadmin_journey_id: data} : {};
}

// The casino's player, campaign counter and purchase identity always stay on their own row.
// Only a unique, independently verified commercial journey can supply website ad metadata.
async function commercialPurchaseFields(
  db: SupabaseClient, p: Params, tenant: string, phone: string, currency: string, time: number,
  config: ConversionsConfig, pixels: PixelConfigRow[], allowCandidate: boolean, expectedSource?: string,
): Promise<Partial<ConversionRow>> {
  const args = commercialLookupParams(p, tenant, phone, currency, time);
  if (!args) return {};
  const {data, error} = await db.rpc("resolve_pbadmin_contact_origin", args).single();
  if (error) throw error;
  const origin = data as {has_ad_origin: boolean; candidate_conversion_id: string | null};
  const identity = {pbadmin_administration_id: args.p_administration_id, pbadmin_user_id: args.p_pbadmin_user_id,
    ...(verifiedPbadminContext(p)?.name ? {pbadmin_user_name: verifiedPbadminContext(p)?.name} : {}),
    ...purchaseSenderFields(p), pbadmin_contact_has_ad_origin: origin.has_ad_origin};
  if (!allowCandidate || !origin.has_ad_origin ||
      norm(p.pixel_id || p.meta_pixel_id || p.fbc || p.fbp || p.ctwa_clid || p.dataset_id) ||
      isClickToWhatsAppSource(p.source_platform) || metaOriginPatch(p).from_meta_ads) return identity;
  const expected = await verifiedCommercialPurchaseJourney(db,p,tenant,phone,currency,time,expectedSource);
  const candidateId = expectedSource ? expected.purchase_pbadmin_journey_id : origin.candidate_conversion_id;
  if (!candidateId) return identity;

  const candidate = await db.from("conversions").select(
    "id,phone,currency,promo_code,contact_event_id,contact_payload_raw,pixel_id,meta_pixel_id,pixel_attribution_source,pixel_attribution_conversion_id,fbp,fbc,from_meta_ads,meta_origin_evidence,source_platform,ctwa_clid,dataset_id,pbadmin_attribution_conversion_id,event_source_url,landing,landing_name,landing_resolution,facebook,portofolio,cp,campana,conjunto,anuncio,utm_campaign"
  ).eq("user_id",tenant)
    .eq("id",candidateId).eq("phone",phone).eq("currency",currency)
    .eq("pbadmin_administration_id",args.p_administration_id).eq("pbadmin_user_id",args.p_pbadmin_user_id).maybeSingle();
  if (candidate.error) throw candidate.error;
  const source = candidate.data as unknown as ConversionRow | null;
  if (!source || source.pbadmin_attribution_conversion_id || !source.from_meta_ads ||
      source.meta_origin_evidence?.classification !== "meta_ads" || isClickToWhatsAppSource(source.source_platform) ||
      source.ctwa_clid || source.dataset_id) return identity;
  const pixel = trustedJourneyPixel(source);
  const selected = pixels.find(item => norm(item.pixel_id) === pixel) ?? (norm(config.pixel_id) === pixel ? config : null);
  if (!pixel || !selected || norm(selected.meta_currency).toUpperCase() !== currency) return identity;
  return {...identity, pbadmin_attribution_conversion_id: source.id, pixel_id: pixel, meta_pixel_id: pixel,
    purchase_pbadmin_journey_id: source.id,
    pixel_attribution_source: "stored_attribution", pixel_attribution_conversion_id: source.id,
    fbc: source.fbc, fbp: source.fbp, ...metaOriginPatch(p, source), ...urlAttribution(p,source),
    utm_campaign: source.utm_campaign || "",
    ...(!norm(p.event_source_url) && source.event_source_url ? {event_source_url: source.event_source_url} : {})};
}

// The phone lookup used for the historical counter can find someone else's
// campaign. Only a compatible purchase and its actual root may supply ad data.
function buyerLineageResolver(
  db: SupabaseClient, userId: string, phone: string, currency: string,
  account: { purchase_gerencia_id: number | null; purchase_player_username: string }, eventTime: number, p: Params,
) {
  const username = casinoAccountUsername(account.purchase_player_username, phone);
  const checkedRoots = new Map<string, ConversionRow | null>();
  return async (row: ConversionRow | null): Promise<ConversionRow | null> => {
    if (!row || row.pbadmin_attribution_conversion_id || !purchaseLineageOwnerMatches(p, row) ||
        row.user_id !== userId || (currency && row.currency && row.currency !== currency) ||
        !purchaseLineageMatchesAccount(row, username, account.purchase_gerencia_id)) return null;
    const rootId = purchaseJourneyStart(row, eventTime, true);
    if (!rootId) return row;
    let root = checkedRoots.get(rootId);
    if (root === undefined) {
      const existingRoot = row.id === rootId ? row : undefined;
      root = await loadCompatiblePurchaseJourneyRoot(db, userId, phone, currency, rootId,
        { ...account, purchase_event_time: eventTime }, "", existingRoot) as ConversionRow | null;
      checkedRoots.set(rootId, root);
    }
    if (!root || root.pbadmin_attribution_conversion_id || !purchaseLineageOwnerMatches(p, root)) return null;
    const paidAgency = row.purchase_gerencia_id || promoJourneyGerenciaId(row);
    const rootAgency = root.purchase_gerencia_id || promoJourneyGerenciaId(root);
    return paidAgency && rootAgency && paidAgency !== rootAgency ? null : row;
  };
}

async function findPurchasePromoRow(
  db: SupabaseClient, userId: string, promoCode: string, currency: string, gerenciaId: number | null,
): Promise<ConversionRow | null> {
  const base = () => db.from("conversions").select("*").eq("user_id", userId).eq("promo_code", promoCode);
  const { data: primary, error } = await base().or("purchase_type.is.null,purchase_type.neq.repeat")
    .order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (error) throw error;
  if (primary) return primary as ConversionRow;
  let historical = base().eq("purchase_type", "repeat")
    .or("contact_event_id.neq.,lead_event_id.neq.,registration_event_id.neq.");
  if (currency) historical = historical.eq("currency", currency);
  if (gerenciaId) {
    const hasContact = "or(contact_event_id.neq.,contact_payload_raw.neq.)";
    const noContact = "and(or(contact_event_id.is.null,contact_event_id.eq.),or(contact_payload_raw.is.null,contact_payload_raw.eq.))";
    historical = historical.or([
      `purchase_gerencia_id.eq.${gerenciaId}`,
      `and(purchase_gerencia_id.is.null,${hasContact},assigned_gerencia_id.eq.${gerenciaId})`,
      `and(purchase_gerencia_id.is.null,or(assigned_gerencia_id.is.null,${noContact}),lead_gerencia_id.eq.${gerenciaId})`,
      `and(purchase_gerencia_id.is.null,lead_gerencia_id.is.null,assigned_gerencia_id.eq.${gerenciaId})`,
    ].join(","));
  }
  const { data, error: historyError } = await historical.order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (historyError) throw historyError;
  return data as ConversionRow | null;
}

async function attachPurchaseToOpenJourney(
  db: SupabaseClient, targetId: string, updates: Record<string, unknown>, p: Params,
): Promise<boolean> {
  let query = db.from("conversions").update(updates, { count: "exact" }).eq("id", targetId).neq("estado", "purchase")
    .or("purchase_event_id.eq.,purchase_event_id.is.null");
  const owner = verifiedPbadminContext(p);
  if (owner) query = query.or(`pbadmin_user_id.is.null,and(pbadmin_user_id.eq.${owner.userId},pbadmin_administration_id.eq.${owner.administrationId})`);
  const { count, error } = await query;
  if (error) throw error;
  return count === 1;
}

async function handlePurchase(
  db: SupabaseClient,
  p: Params,
  landing: LandingRow,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  ctx?: ProcessingContext,
  existingClaim?: PurchaseEventClaim,
): Promise<Response> {
  const cleanPhone = sanitizePhone(p.phone);
  const inboundMetaPixelId = norm(p.meta_pixel_id || p.pixel_id);
  const inboundDatasetId = norm(p.dataset_id || p.meta_messaging_dataset_id);
  const inboundSourcePlatform = norm(p.source_platform);
  const inboundCtwaClid = ctwaClidForSource(p.ctwa_clid, inboundSourcePlatform);
  const inboundAtrioId = atrioIdFromPayload(p);
  const inboundAtrioPlayersId = atrioPlayersIdFromPayload(p);
  const botPhone = sanitizePhone(p.bot_phone);
  const inboundAgencyId = norm(p.agency_id);
  const purchasePlayerUsername = playerUsernameFromPayload(p);
  const normalizedAmount = normalizePurchaseAmount(p.amount);
  const promoCode = derivePromoCodeFromPayload(p);
  const promoCodeIsFull = isFullPromoCode(
    p.promo_code ?? p.promoCode ?? promoCode,
  );
  const isAtrioSource = normalizedSourcePlatform(inboundSourcePlatform) ===
    "atrio";
  const allowNoPhonePromoMatch = isAtrioSource && promoCodeIsFull;
  const atrioAccountPurchase = allowNoPhonePromoMatch && hasAtrioPurchaseIdentity({
    purchase_atrio_id: inboundAtrioId, purchase_atrio_players_id: inboundAtrioPlayersId,
  });
  if (!normalizedAmount.ok || (!cleanPhone && !allowNoPhonePromoMatch)) {
    const rejectionReason = !normalizedAmount.ok
      ? normalizedAmount.reason
      : "missing_phone";
    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "ERROR",
      "PURCHASE rechazado: phone o amount invalido",
      JSON.stringify({
        reason: rejectionReason,
        amount_input_type: typeof p.amount,
      }),
      undefined,
      undefined,
      undefined,
      safePayloadRaw(p),
      `rechazado: ${rejectionReason}`,
    );
    return textResponse(
      "Faltan parametros validos: phone y amount monetario > 0",
      400,
    );
  }
  const amount = normalizedAmount.value;
  const testEventCode = norm(p.test_event_code);
  const purchasePayloadRaw = JSON.stringify(p);
  const coelsaId = normalizeCoelsaId(p.coelsa_id);
  const transactionId = normalizeTransactionId(p.transaction_id);
  const purchaseClaim = existingClaim ?? await claimPurchaseEvent(db, landing.user_id, p);
  if (!purchaseClaim.claimed) {
    if (
      purchaseIngestRequests.has(db) &&
      purchaseClaim.status === "processing" && !purchaseClaim.conversionId
    ) {
      // Another request has reserved this payment but has not persisted its
      // conversion yet. Keep our durable receipt recoverable, rather than
      // acknowledging a completed duplicate which may never be processed.
      return textResponse("Purchase en procesamiento; reintento pendiente", 503);
    }
    if (ctx) {
      ctx.conversionId = purchaseClaim.conversionId || undefined;
      ctx.inboxStatus = "deduplicated";
    }
    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "INFO",
      "PURCHASE concurrente deduplicado por reserva atomica",
      JSON.stringify({
        event_id: purchaseClaim.eventId,
        claim_id: purchaseClaim.claimId,
        claim_status: purchaseClaim.status,
        protected_by: purchaseClaim.protectedBy,
        existing_conversion_id: purchaseClaim.conversionId,
      }),
      purchaseClaim.conversionId || undefined,
      undefined,
      undefined,
      purchasePayloadRaw,
      "duplicado ignorado por reserva atomica",
    );
    return textResponse(
      "Duplicado ignorado (Purchase ya reservado o procesado)",
      200,
    );
  }
  if (ctx && purchaseClaim.claimId) ctx.purchaseClaimId = purchaseClaim.claimId;
  const recoveredPurchase = await recoverPersistedPurchaseIngest(db, landing.user_id, purchaseClaim, ctx);
  if (recoveredPurchase) return recoveredPurchase;

  // The bank's full_name belongs to the payer. Keep the original in
  // purchase_payload_raw without assigning it to the player.
  const { fn: payloadFn, ln: payloadLn } = isAtrioSource
    ? { fn: norm(p.fn), ln: norm(p.ln) }
    : deriveNameFromPayload(p);
  const payloadEmail = sanitizeEmail(p.email);
  const payloadCuitCuil = deriveCuitCuilFromPayload(p);
  const geo = resolveGeoForPayload(p);
  const payloadGeoSource: GeoSource = hasPayloadGeo(geo) ? "payload" : "none";
  const purchaseEventId = purchaseClaim.eventId;
  const purchaseEventTime = toValidEventTime(
    p.purchase_event_time || p.event_time || Math.floor(Date.now() / 1000),
  );
  const eventGerencia = await resolveEventGerenciaSnapshot(
    db,
    landing.user_id,
    inboundAgencyId,
    botPhone,
  );
  const preliminaryWorkspaceResolution =
    await resolveCanonicalWorkspaceResolution(
      db,
      landing.user_id,
      p,
      landing,
      { eventGerencia, promoCode },
    );
  const preliminaryWorkspaceCurrency = preliminaryWorkspaceResolution.currency;
  const purchaseAccount = {
    purchase_gerencia_id: eventGerencia.gerencia_id,
    purchase_player_username: purchasePlayerUsername,
  };
  const accountUsername = casinoAccountUsername(purchasePlayerUsername, cleanPhone);
  const compatibleLineage = buyerLineageResolver(db, landing.user_id, cleanPhone, preliminaryWorkspaceCurrency, purchaseAccount, purchaseEventTime, p);
  const history = cleanPhone || (eventGerencia.gerencia_id && accountUsername)
    ? await latestBuyerPurchase(db, landing.user_id, cleanPhone, preliminaryWorkspaceCurrency, purchaseAccount, purchaseEventTime)
    : {any: false, latest: null};
  const latestPurchaseRow = await compatibleLineage(history.latest);
  const hasPreviousPurchase = history.any;
  const receiverLeadRow = cleanPhone
    ? await compatibleLineage(await findLatestRowForEventGerencia(
      db,
      landing.user_id,
      cleanPhone,
      eventGerencia.gerencia_id,
      "lead",
      accountUsername,
      preliminaryWorkspaceCurrency,
    ))
    : null;
  const receiverPurchaseLineage = eventGerencia.gerencia_id
    ? trustedBuyerPurchase(latestPurchaseRow, eventGerencia.gerencia_id, accountUsername)
    : latestPurchaseRow;
  const trustedReceiverLineage = cleanPhone
    ? await compatibleLineage(await findLatestTrustedGerenciaLineage(
      db,
      landing.user_id,
      cleanPhone,
      eventGerencia.gerencia_id,
      accountUsername,
      purchaseEventTime,
      preliminaryWorkspaceCurrency,
    ))
    : null;
  const namedReceiverLineage = !isAtrioSource && cleanPhone && (!payloadFn || !payloadLn)
    ? await compatibleLineage(await findLatestNamedTrustedGerenciaLineage(
      db,
      landing.user_id,
      cleanPhone,
      eventGerencia.gerencia_id,
      accountUsername,
      preliminaryWorkspaceCurrency,
    ))
    : null;
  const lastPurchaseTime = history.latest
    ? Number(history.latest.purchase_event_time) || Date.parse(history.latest.created_at ?? "") / 1000
    : 0;
  const receiverLeadTime = receiverLeadRow
    ? Number(receiverLeadRow.lead_event_time) || Date.parse(receiverLeadRow.created_at ?? "") / 1000
    : 0;
  const leadIsAfterLatestPurchase = receiverLeadTime > lastPurchaseTime && receiverLeadTime <= purchaseEventTime;
  const canUseLeadFallback = (!hasPreviousPurchase || leadIsAfterLatestPurchase) && receiverLeadTime <= purchaseEventTime;
  const rawReceiverContactRow = cleanPhone && !promoCodeIsFull
    ? isAtrioSource
      ? await findAtrioContactPhoneFallback(db, {
        userId: landing.user_id,
        phone: cleanPhone,
        atrioId: inboundAtrioId,
        nowSeconds: Math.floor(Date.now() / 1000),
        windowSeconds: 24 * 60 * 60,
        currency: preliminaryWorkspaceCurrency,
      })
      : await findWhatsappCloudApiContactPhoneFallback(db, {
        userId: landing.user_id,
        phone: cleanPhone,
        eventGerenciaId: eventGerencia.gerencia_id,
        botPhone,
        nowSeconds: Math.floor(Date.now() / 1000),
        windowSeconds: 24 * 60 * 60,
        currency: preliminaryWorkspaceCurrency,
      })
    : null;
  const receiverContactTime = rawReceiverContactRow
    ? Number(rawReceiverContactRow.contact_event_time) || Date.parse(rawReceiverContactRow.created_at ?? "") / 1000
    : 0;
  const receiverContactRow = rawReceiverContactRow && (!history.latest || receiverContactTime > lastPurchaseTime) &&
      receiverContactTime <= purchaseEventTime &&
      (!eventGerencia.gerencia_id || !promoJourneyGerenciaId(rawReceiverContactRow) || promoJourneyGerenciaId(rawReceiverContactRow) === eventGerencia.gerencia_id) &&
      purchaseLineageMatchesAccount(rawReceiverContactRow, accountUsername, eventGerencia.gerencia_id)
    ? rawReceiverContactRow
    : null;

  if (isAtrioSource && !promoCodeIsFull && !receiverContactRow?.id) {
    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "ERROR",
      "PURCHASE Atrio no procesado: sin promo_code y sin match por phone + atrio_id",
      JSON.stringify({
        phone: cleanPhone,
        atrio_id: inboundAtrioId,
        window_hours: 24,
      }),
      undefined,
      undefined,
      undefined,
      purchasePayloadRaw,
      "rechazado: Atrio sin promo_code y sin match phone+atrio_id",
    );
    return textResponse(
      "PURCHASE Atrio rechazado: sin promo_code y sin match phone+atrio_id",
      400,
    );
  }

  // 1) Primary match by full promo_code only.
  let promoRow: ConversionRow | null = null;
  let promoCoherence: PromoGerenciaCoherence = "not_found";
  let whatsappCloudApiAssignmentLineage:
    | WhatsappCloudApiAssignmentLineage
    | null = null;
  if (promoCode && promoCodeIsFull) {
    promoRow = await findPurchasePromoRow(db, landing.user_id, promoCode, preliminaryWorkspaceCurrency, eventGerencia.gerencia_id);
    if (
      isAtrioSource &&
      promoRow?.id &&
      inboundAtrioId &&
      !atrioIdsCompatible(promoRow.atrio_id, inboundAtrioId)
    ) {
      await writeLog(
        db,
        landing.user_id,
        "handlePurchase",
        "ERROR",
        "PURCHASE Atrio rechazado: atrio_id incompatible con Contact",
        JSON.stringify({
          promo_code: promoCode,
          inbound_atrio_id: inboundAtrioId,
          contact_atrio_id: promoRow.atrio_id ?? "",
          conversion_id: promoRow.id,
        }),
        promoRow.id,
        undefined,
        undefined,
        purchasePayloadRaw,
        "rechazado: atrio_id incompatible con Contact",
      );
      return textResponse(
        "PURCHASE Atrio rechazado: atrio_id incompatible con Contact",
        400,
      );
    }
    promoCoherence = evaluatePromoGerenciaCoherence({
      promoFound: Boolean(promoRow?.id),
      promoPlayerPhone: promoRow?.phone,
      eventPlayerPhone: cleanPhone,
      promoGerenciaId: promoJourneyGerenciaId(promoRow),
      eventGerenciaId: eventGerencia.gerencia_id,
    });
    if (promoCoherence === "player_phone_conflict" && promoRow?.estado === "purchase" && eventGerencia.gerencia_id && accountUsername &&
        (promoRow.purchase_gerencia_id ?? promoJourneyGerenciaId(promoRow)) === eventGerencia.gerencia_id &&
        purchaseJourneyStart(promoRow, purchaseEventTime, true) && await compatibleLineage(promoRow)) {
      promoCoherence = "coherent";
    }
    // A verified Atrio payment awaiting its landing must not match a
    // WhatsApp assignment just because it uses a similar campaign code.
    if (promoCoherence === "not_found" && !atrioAccountPurchase) {
      whatsappCloudApiAssignmentLineage =
        await findWhatsappCloudApiAssignmentLineage(
          db,
          landing.user_id,
          promoCode,
        );
      if (whatsappCloudApiAssignmentLineage) {
        promoRow = whatsappCloudApiAssignmentLineage.row;
        promoCoherence = evaluatePromoGerenciaCoherence({
          promoFound: true,
          promoPlayerPhone: promoRow.phone,
          eventPlayerPhone: cleanPhone,
          promoGerenciaId: promoJourneyGerenciaId(promoRow),
          eventGerenciaId: eventGerencia.gerencia_id,
        });
      }
    }
    if (whatsappCloudApiAssignmentLineage && !promoRow?.id && !journeyWasOpen(promoRow, purchaseEventTime)) {
      promoCoherence = "assignment_after_purchase";
      whatsappCloudApiAssignmentLineage = null;
    }
    if (promoRow?.currency && preliminaryWorkspaceCurrency && promoRow.currency !== preliminaryWorkspaceCurrency) {
      promoCoherence = "workspace_conflict";
      whatsappCloudApiAssignmentLineage = null;
    }
    const missingAdvisor = atrioAccountPurchase && promoRow &&
      !norm(promoRow.atrio_id || promoRow.lead_atrio_id || promoRow.registration_atrio_id || promoRow.purchase_atrio_id);
    if (promoRow && canUsePromoForJourney(promoCoherence) && (missingAdvisor || !await compatibleLineage(promoRow))) {
      promoCoherence = "player_account_conflict";
      whatsappCloudApiAssignmentLineage = null;
    }
  } else if (promoCode) {
    const fallbackCandidateId = receiverLeadRow?.id ?? latestPurchaseRow?.id ??
      undefined;
    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "INFO",
      "PURCHASE promo_code incompleto: fallback por phone/lead",
      JSON.stringify({ promo_code: promoCode, phone: cleanPhone }),
      fallbackCandidateId,
      undefined,
      undefined,
      safePayloadRaw(p),
      "fallback por phone/lead (match pendiente)",
    );
  }

  if (
    isAtrioSource && promoCodeIsFull &&
    (!promoRow?.id || !canUsePromoForJourney(promoCoherence))
  ) {
    // Only the durable ingest worker can retry (eight attempts). An explicit
    // conflict is terminal. Never fall back to the phone or another campaign.
    if (!promoRow?.id && promoCoherence === "not_found" && purchaseIngestRequests.has(db) && atrioAccountPurchase) {
      await writeLog(db, landing.user_id, "handlePurchase", "WARN",
        "PURCHASE Atrio pendiente: todavía no llegó el Contact de la promoción",
        JSON.stringify({ reason: "atrio_contact_pending", event_id: purchaseClaim.eventId }));
      return textResponse("PURCHASE Atrio pendiente de Contact", 503);
    }
    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "ERROR",
      "PURCHASE Atrio no procesado: promo_code sin Contact previo usable",
      JSON.stringify({
        promo_code: promoCode,
        promo_coherence: promoCoherence,
        source_platform: inboundSourcePlatform,
      }),
      undefined,
      undefined,
      undefined,
      purchasePayloadRaw,
      "rechazado: Atrio sin Contact previo usable para promo_code",
    );
    return textResponse(
      "PURCHASE Atrio rechazado: promo_code sin Contact previo usable",
      400,
    );
  }

  const promoIsConflicting = promoCoherence === "gerencia_conflict" || promoCoherence === "workspace_conflict" || promoCoherence === "assignment_after_purchase" ||
    promoCoherence === "player_phone_conflict" || promoCoherence === "player_account_conflict";
  if (promoIsConflicting) {
    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "WARN",
      "PURCHASE con promo_code incompatible con el bot receptor",
      JSON.stringify({
        promo_code: promoCode,
        promo_conversion_id: promoRow?.id ?? null,
        promo_gerencia_id: promoJourneyGerenciaId(promoRow),
        event_gerencia_id: eventGerencia.gerencia_id,
        agency_id: inboundAgencyId,
        bot_phone: botPhone,
        coherence: promoCoherence,
      }),
      promoRow?.id,
      undefined,
      undefined,
      purchasePayloadRaw,
      "promo recibido conservado solo como trazabilidad; prevalece el receptor real",
    );
  }

  const assignmentRoot = whatsappCloudApiAssignmentLineage && canUsePromoForJourney(promoCoherence) &&
      UUID_PATTERN.test(whatsappCloudApiAssignmentLineage.assignmentId) && !promoRow?.id
    ? whatsappCloudApiAssignmentLineage.assignmentId : null;
  const decision = choosePurchaseJourney({
    promoRowId: promoRow?.id,
    promoRowAlreadyPurchased:
      norm(promoRow?.estado).toLowerCase() === "purchase",
    promoCoherence,
    receiverLeadId: receiverLeadRow?.id,
    receiverLeadIsEligible: canUseLeadFallback,
    receiverLeadHasTrustedPromo: leadHasTrustedPromo(receiverLeadRow),
    receiverContactId: receiverContactRow?.id,
    receiverContactHasTrustedPromo: isFullPromoCode(receiverContactRow?.promo_code),
    hasPreviousPurchase,
    newAssignmentJourney: Boolean(assignmentRoot),
  });
  const targetId = decision.targetId;
  const purchaseType = decision.purchaseType;
  const matchMethod = decision.matchMethod;
  const receiverAttributionSource = targetId
    ? receiverLeadRow?.id === targetId
      ? receiverLeadRow
      : receiverContactRow?.id === targetId
      ? receiverContactRow
      : promoRow
    : (whatsappCloudApiAssignmentLineage &&
        canUsePromoForJourney(promoCoherence)
      ? whatsappCloudApiAssignmentLineage.row
      : (receiverPurchaseLineage ?? trustedReceiverLineage));
  const opensJourney = purchaseType === "first" && Boolean(
    matchMethod === "promo_code" || (matchMethod === "receiver_lead" && leadHasTrustedPromo(receiverLeadRow)) ||
    (matchMethod === "receiver_contact" && isFullPromoCode(receiverContactRow?.promo_code)) || assignmentRoot,
  ) && (assignmentRoot !== null || journeyWasOpen(receiverAttributionSource, purchaseEventTime));
  const exactPromoPurchase = promoRow?.id && canUsePromoForJourney(promoCoherence) && promoRow.estado === "purchase";
  const journeyStartId = opensJourney
    ? (targetId ?? assignmentRoot)
    : exactPromoPurchase
    ? purchaseJourneyStart(promoRow, purchaseEventTime, true)
    : purchaseJourneyStart(latestPurchaseRow, purchaseEventTime) ?? purchaseJourneyStart(receiverAttributionSource, purchaseEventTime);
  const attributedPromoCode =
    promoRow?.id && canUsePromoForJourney(promoCoherence)
      ? promoCode
      : (isFullPromoCode(receiverAttributionSource?.promo_code)
        ? norm(receiverAttributionSource?.promo_code)
        : (promoCodeIsFull && promoCoherence === "not_found" ? promoCode : ""));
  const fallbackSendContactPixel = toBool(
    receiverAttributionSource?.sendContactPixel ??
      latestPurchaseRow?.sendContactPixel,
  );
  let purchaseWorkspaceGuard: WorkspaceGuard | null = null;

  // 2.b) If the matching LEAD is still waiting for its CONTACT window, keep PURCHASE queued.
  // PURCHASE never uses the CONTACT->LEAD time window directly; it only waits for the LEAD to settle.
  if (
    !targetId &&
    !(promoRow?.id && canUsePromoForJourney(promoCoherence) &&
      purchaseType === "repeat")
  ) {
    const deferredLead = await findDeferredLeadInboundByPhone(
      db,
      landing.user_id,
      cleanPhone,
      inboundAgencyId,
      botPhone,
    );
    if (deferredLead) {
      if (ctx) ctx.inboxStatus = "deferred";
      await writeLog(
        db,
        landing.user_id,
        "handlePurchase",
        "INFO",
        "PURCHASE en espera por LEAD diferido del mismo phone",
        JSON.stringify({
          phone: cleanPhone,
          promo_code: promoCode,
          deferred_lead_inbox_id: deferredLead.id,
          deferred_lead_created_at: deferredLead.created_at,
        }),
        undefined,
        undefined,
        undefined,
        safePayloadRaw(p),
        "purchase en espera: lead diferido pendiente",
      );
      return textResponse(
        "PURCHASE recibido y en espera: hay un LEAD pendiente para este phone",
        202,
      );
    }
  }

  const directJourneyRoot = (source: ConversionRow | null) => {
    if (promoCodeIsFull && canUsePromoForJourney(promoCoherence)) return promoRow?.id;
    return source?.purchase_pbadmin_journey_id ?? (promoCode ? undefined : source?.id);
  };
  const commercialFields = async (currency: string, directSource: ConversionRow | null, conflict: boolean) => {
    const repeatedPromo = promoCodeIsFull && promoCoherence === "gerencia_conflict" ? promoRow?.id : undefined;
    const allow = Boolean(eventGerencia.gerencia_id) && !conflict && !hasDirectCommercialJourney(directSource) &&
      (!promoCode || Boolean(repeatedPromo));
    const fields = await commercialPurchaseFields(db,p,landing.user_id,cleanPhone,currency,purchaseEventTime,config,pixelConfigs,allow,repeatedPromo);
    if (conflict || fields.purchase_pbadmin_journey_id) return fields;
    return {...fields, ...await verifiedCommercialPurchaseJourney(db,p,landing.user_id,cleanPhone,currency,purchaseEventTime,directJourneyRoot(directSource))};
  };

  // 3) Update the coherent promo row or the latest Lead of the real receiver.
  if (targetId) {
    const { data: existing } = await db
      .from("conversions")
      .select("*")
      .eq("id", targetId)
      .single();
    const existingRow = existing as ConversionRow;
    const guardedTargetWorkspaceResolution =
      await resolveGuardedWorkspaceResolution(
        db,
        landing.user_id,
        p,
        landing,
        {
          eventGerencia,
          rows: [
            existingRow,
            promoRow,
            receiverAttributionSource,
            receiverContactRow,
            whatsappCloudApiAssignmentLineage?.row,
            latestPurchaseRow,
          ],
          promoCode,
        },
      );
    const targetWorkspaceResolution =
      guardedTargetWorkspaceResolution.resolution;
    purchaseWorkspaceGuard = guardedTargetWorkspaceResolution.guard;
    const targetWorkspaceCurrency = targetWorkspaceResolution.currency;
    const purchaseCurrency = resolveConversionRowCurrency(
      config,
      pixelConfigs,
      inboundMetaPixelId || norm(existingRow?.pixel_id),
      targetWorkspaceCurrency,
      existingRow?.currency,
    );
    const attributionSourceId =
      norm(existingRow?.lead_attribution_conversion_id) || targetId;
    const purchaseAttributionStatus = promoIsConflicting
      ? `promo_${promoCoherence}_${matchMethod}`
      : `${matchMethod}_${promoCoherence}`;

    const updates: Record<string, unknown> = {
      phone: cleanPhone || existingRow?.phone || "",
      ...urlAttribution(p, existingRow),
      estado: "purchase",
      valor: amount,
      currency: purchaseCurrency,
      workspace_resolution_source: targetWorkspaceResolution.source,
      event_source_url: await resolvePurchaseEventSourceUrl(db, {
        userId: landing.user_id,
        explicitUrl: p.event_source_url,
        matchedRow: existingRow,
        landingName: landing.attribution_scope_resolved ? landing.name : "",
      }),
      purchase_event_id: purchaseEventId,
      purchase_event_time: purchaseEventTime,
      purchase_payload_raw: purchasePayloadRaw,
      purchase_player_username: purchasePlayerUsername,
      purchase_atrio_id: inboundAtrioId,
      purchase_atrio_players_id: inboundAtrioPlayersId,
      purchase_coelsa_id: coelsaId,
      purchase_transaction_id: transactionId,
      purchase_type: purchaseType,
      purchase_starts_legacy_journey: opensJourney,
      purchase_journey_start_id: journeyStartId,
      purchase_capi_route: "",
      purchase_capi_route_reason: "",
      ...eventGerenciaPatch(
        "purchase",
        eventGerencia,
        promoCode,
        purchaseAttributionStatus,
        attributionSourceId,
      ),
    };
    if (inboundMetaPixelId && !trustedJourneyPixel(existingRow)) {
      updates.meta_pixel_id = inboundMetaPixelId;
      updates.pixel_id = inboundMetaPixelId;
    }
    if (inboundDatasetId && !norm(existingRow?.dataset_id)) {
      updates.dataset_id = inboundDatasetId;
    }
    if (inboundAtrioId) {
      updates.purchase_atrio_id = inboundAtrioId;
      if (!norm(existingRow?.atrio_id)) updates.atrio_id = inboundAtrioId;
    }
    if (inboundAtrioPlayersId) {
      updates.purchase_atrio_players_id = inboundAtrioPlayersId;
      if (!norm(existingRow?.atrio_players_id)) {
        updates.atrio_players_id = inboundAtrioPlayersId;
      }
    }
    const currentOriginSource = norm(existingRow?.source_platform);
    const effectiveOriginSource = currentOriginSource || inboundSourcePlatform;
    if (!currentOriginSource && inboundSourcePlatform) {
      updates.source_platform = inboundSourcePlatform;
    }
    if (
      isClickToWhatsAppSource(effectiveOriginSource) &&
      !normalizeCtwaClid(existingRow?.ctwa_clid) &&
      inboundCtwaClid
    ) {
      updates.ctwa_clid = inboundCtwaClid;
    }
    Object.assign(updates, metaOriginPatch(p, existingRow));
    if (testEventCode) updates.test_event_code = testEventCode;
    if (existingRow?.lead_event_id) {
      updates.lead_event_id = existingRow.lead_event_id;
      if (existingRow.lead_event_time) {
        updates.lead_event_time = existingRow.lead_event_time;
      }
    }
    if (payloadFn) updates.fn = payloadFn;
    else if (!norm(existingRow?.fn) && norm(namedReceiverLineage?.fn)) {
      updates.fn = norm(namedReceiverLineage?.fn);
    }
    if (payloadLn) updates.ln = payloadLn;
    else if (!norm(existingRow?.ln) && norm(namedReceiverLineage?.ln)) {
      updates.ln = norm(namedReceiverLineage?.ln);
    }
    if (payloadEmail) updates.email = payloadEmail;
    if (payloadCuitCuil) updates.cuit_cuil = payloadCuitCuil;
    if (geo.ct) updates.ct = geo.ct;
    if (geo.st) updates.st = geo.st;
    if (geo.zip) updates.zip = geo.zip;
    if (geo.country) updates.country = geo.country;
    if (geo.geo_city) updates.geo_city = geo.geo_city;
    if (geo.geo_region) updates.geo_region = geo.geo_region;
    if (geo.geo_country) updates.geo_country = geo.geo_country;
    if (hasPayloadGeo(geo)) updates.geo_source = "payload";
    if (attributedPromoCode && !existingRow?.promo_code) {
      updates.promo_code = attributedPromoCode;
    }
    if (!norm(existingRow?.assigned_gerencia_label)) {
      Object.assign(
        updates,
        snapshotPatch(
          firstAssignedGerenciaSnapshot(
            snapshotFromAssignedGerenciaFields(
              receiverAttributionSource as Record<string, unknown> | null,
            ),
            await resolveWhatsappCloudApiAssignmentSnapshot(
              db,
              landing.user_id,
              attributedPromoCode || promoCode,
            ),
            await resolveAssignedGerenciaSnapshot(
              db,
              landing.user_id,
              existingRow?.telefono_asignado,
              landing.id,
            ),
            snapshotFromAssignedGerenciaFields(p),
          ),
        ),
      );
    }
    if (purchaseWorkspaceGuard.observation) {
      updates.observaciones = appendObservation(
        existingRow?.observaciones ?? "",
        purchaseWorkspaceGuard.observation,
      );
    }
    Object.assign(updates, purchaseSenderFields(p), await verifiedCommercialPurchaseJourney(
      db,p,landing.user_id,cleanPhone,purchaseCurrency,purchaseEventTime,
      purchaseWorkspaceGuard.conflict ? undefined : directJourneyRoot(existingRow ?? receiverAttributionSource),
    ));
    // Two independent payments can select the same open campaign row.
    // Re-evaluate the loser with its original payment claim.
    if (!await attachPurchaseToOpenJourney(db, targetId, updates, p)) {
      if (existingClaim) return textResponse("Purchase en procesamiento; reintento pendiente", 503);
      return handlePurchase(db, p, landing, config, pixelConfigs, ctx, purchaseClaim);
    }

    const { data: row } = await db.from("conversions").select("*").eq(
      "id",
      targetId,
    ).single();
    if (!row) return textResponse("Error al leer fila PURCHASE", 500);
    if (ctx) ctx.conversionId = targetId;
    const effectiveConfig = resolveEffectiveConfigForPixel(
      config,
      pixelConfigs,
      row.pixel_id,
    );
    await ensureGeoOnRow(
      db,
      targetId,
      row.phone,
      row.client_ip,
      {
        ct: row.ct,
        st: row.st,
        country: row.country,
        zip: row.zip,
        geo_city: row.geo_city,
        geo_region: row.geo_region,
        geo_country: row.geo_country,
      },
      norm((row as Record<string, unknown>).geo_source),
      effectiveConfig,
    );
    await ensureSexOnRow(db, targetId, row.cuit_cuil, row.fn);

    const { data: fresh } = await db.from("conversions").select("*").eq(
      "id",
      targetId,
    ).single();
    const fullRow = (fresh ?? row) as ConversionRow;
    const purchasePixel = await resolveAndPersistJourneyPixel(
      db,
      config,
      pixelConfigs,
      fullRow,
      targetId,
      {
        inboundPixelId: inboundMetaPixelId,
        promoCode: attributedPromoCode,
        landingId: fullRow.landing_id ?? landing.id,
        eventTime: purchaseEventTime,
        usePurchaseSender: true,
      },
    );
    const capiRow = purchasePixel.row;
    const purchaseConfig = resolveEffectiveConfigForPixel(
      config,
      pixelConfigs,
      capiRow.pixel_id,
    );
    const storedType = capiRow.purchase_type ?? purchaseType;
    const customData = {
      currency: purchaseConfig.meta_currency,
      value: amount,
      purchase_type: storedType,
    };

    await traceUnprotectedPurchase(
      db,
      landing.user_id,
      targetId,
      p,
      purchaseClaim,
    );

    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "INFO",
      storedType === "first"
        ? "Primera compra procesada"
        : "Recompra procesada",
      JSON.stringify({
        phone: cleanPhone,
        amount,
        promo_code_received: promoCode,
        promo_code_attributed: attributedPromoCode,
        promo_coherence: promoCoherence,
        agency_id: inboundAgencyId,
        bot_phone: botPhone,
        event_gerencia_id: eventGerencia.gerencia_id,
        purchase_type: storedType,
        match_method: matchMethod,
      }),
      targetId,
      undefined,
      undefined,
      safePayloadRaw(p),
      `${
        storedType === "first" ? "primera compra" : "recompra"
      } procesada (match: ${matchMethod})`,
    );

    if (purchaseWorkspaceGuard?.conflict) {
      await skipMetaCapiForWorkspaceConflict(
        db,
        fullRow,
        targetId,
        "Purchase",
        purchaseEventId,
        purchaseWorkspaceGuard,
        purchasePayloadRaw,
      );
      return textResponse(
        `Fila PURCHASE procesada. CAPI omitido por conflicto de workspace. match_mode:${matchMethod}`,
      );
    }

    const ok = await sendToMetaCAPI(
      db,
      purchaseConfig,
      pixelConfigs,
      capiRow,
      targetId,
      "Purchase",
      purchaseEventId,
      purchaseEventTime,
      customData,
      testEventCode || undefined,
      {
        allowPixelFallback: false,
        pixelFallbackDisabledReason: "purchase_without_contact_payload",
      },
    );
    return textResponse(
      ok
        ? `Fila PURCHASE procesada. match_mode:${matchMethod}`
        : `PURCHASE procesado. Error al enviar a Meta CAPI (revisar token, pixel o Logs). match_mode:${matchMethod}`,
    );
  }

  // 4) No existing row was selected: create a first or repeat row according
  // to the buyer's history, inheriting only from the real receiver.
  if (purchaseType === "first") {
    const firstSource = promoRow && canUsePromoForJourney(promoCoherence)
      ? promoRow
      : trustedReceiverLineage;
    const firstPixel = trustedJourneyPixel(firstSource) || inboundMetaPixelId ||
      norm(firstSource?.pixel_id || firstSource?.meta_pixel_id);
    const guardedFirstWorkspaceResolution =
      await resolveGuardedWorkspaceResolution(
        db,
        landing.user_id,
        p,
        landing,
        {
          eventGerencia,
          rows: [
            firstSource,
            promoRow,
            whatsappCloudApiAssignmentLineage?.row,
            latestPurchaseRow,
          ],
          promoCode,
        },
      );
    const firstWorkspaceResolution = guardedFirstWorkspaceResolution.resolution;
    purchaseWorkspaceGuard = guardedFirstWorkspaceResolution.guard;
    const firstWorkspaceCurrency = firstWorkspaceResolution.currency;
    const firstExternalId = norm(p.external_id) ||
      norm(firstSource?.external_id) || await sha256(cleanPhone);
    const newRow: Omit<ConversionRow, "id"> = {
      ...(assignmentRoot ? { id: assignmentRoot } : {}),
      purchase_journey_start_id: journeyStartId,
      purchase_starts_legacy_journey: opensJourney,
      landing_id: firstSource?.landing_id ?? (landing.id?.trim() || null),
      user_id: landing.user_id,
      ...(firstSource?.landing_meta_matrix ? { landing_meta_matrix: firstSource.landing_meta_matrix } : {}),
      landing_name: firstSource?.landing_name || landing.name,
      phone: cleanPhone || firstSource?.phone || "",
      email: payloadEmail || firstSource?.email || "",
      form_fn: firstSource?.form_fn || "",
      form_ln: firstSource?.form_ln || "",
      form_email: firstSource?.form_email || "",
      form_phone: firstSource?.form_phone || "",
      cuit_cuil: payloadCuitCuil || firstSource?.cuit_cuil || "",
      fn: lineageNameValue(
        payloadFn,
        firstSource?.fn,
        namedReceiverLineage?.fn,
      ),
      ln: lineageNameValue(
        payloadLn,
        firstSource?.ln,
        namedReceiverLineage?.ln,
      ),
      ct: geo.ct || firstSource?.ct || "",
      st: geo.st || firstSource?.st || "",
      zip: geo.zip || firstSource?.zip || "",
      country: geo.country || firstSource?.country || "",
      fbp: firstSource?.fbp || "",
      fbc: firstSource?.fbc || "",
      ...metaOriginPatch(p, firstSource),
      geo_source: payloadGeoSource !== "none"
        ? payloadGeoSource
        : (norm(firstSource?.geo_source) || "none"),
      meta_pixel_id: firstPixel,
      dataset_id: inboundDatasetId || norm(firstSource?.dataset_id),
      pixel_attribution_source: firstSource ? "stored_attribution" : "",
      pixel_attribution_conversion_id: firstSource?.id ?? null,
      source_platform: preserveJourneyOrigin(firstSource?.source_platform,inboundSourcePlatform),
      ctwa_clid: inboundCtwaClid || firstSource?.ctwa_clid || "",
      atrio_id: inboundAtrioId || firstSource?.atrio_id || "",
      atrio_client_id: firstSource?.atrio_client_id ?? null,
      atrio_slug: firstSource?.atrio_slug || "",
      atrio_players_id: inboundAtrioPlayersId ||
        firstSource?.atrio_players_id || "",
      pixel_id: firstPixel,
      contact_event_id: "",
      contact_event_time: null,
      sendContactPixel: fallbackSendContactPixel,
      contact_payload_raw: "",
      lead_event_id: "",
      lead_event_time: null,
      lead_payload_raw: "",
      purchase_event_id: purchaseEventId,
      purchase_event_time: purchaseEventTime,
      purchase_payload_raw: purchasePayloadRaw,
      purchase_player_username: purchasePlayerUsername,
      purchase_atrio_id: inboundAtrioId,
      purchase_atrio_players_id: inboundAtrioPlayersId,
      purchase_coelsa_id: coelsaId,
      purchase_transaction_id: transactionId,
      test_event_code: testEventCode,
      purchase_type: "first",
      purchase_capi_route: "",
      purchase_capi_route_reason: "",
      client_ip: firstSource?.client_ip || "",
      agent_user: firstSource?.agent_user || "",
      device_type: firstSource?.device_type || "",
      event_source_url: await resolvePurchaseEventSourceUrl(db, {
        userId: landing.user_id,
        explicitUrl: p.event_source_url,
        matchedRow: firstSource,
        landingName: landing.attribution_scope_resolved ? landing.name : "",
      }),
      estado: "purchase",
      valor: amount,
      currency: resolveConversionRowCurrency(
        config,
        pixelConfigs,
        firstPixel,
        firstWorkspaceCurrency,
        firstSource?.currency,
      ),
      workspace_resolution_source: firstWorkspaceResolution.source,
      contact_status_capi: "",
      lead_status_capi: "",
      purchase_status_capi: "",
      observaciones: appendObservation(
        purchaseWorkspaceGuard.observation,
        promoIsConflicting
          ? `promo_conflict:${promoCoherence}`
          : "",
      ),
      external_id: firstExternalId,
      ...urlAttribution(p, firstSource),
      utm_campaign: firstSource?.utm_campaign || "",
      telefono_asignado: firstSource?.telefono_asignado || "",
      assigned_gerencia_id: firstSource?.assigned_gerencia_id ?? null,
      assigned_gerencia_external_id:
        firstSource?.assigned_gerencia_external_id ?? null,
      assigned_gerencia_name: firstSource?.assigned_gerencia_name ?? "",
      assigned_gerencia_label: firstSource?.assigned_gerencia_label ?? "",
      ...eventGerenciaPatch(
        "purchase",
        eventGerencia,
        promoCode,
        `created_first_${promoCoherence}`,
        firstSource?.id ?? null,
      ),
      promo_code: attributedPromoCode,
      geo_city: geo.geo_city || firstSource?.geo_city || "",
      geo_region: geo.geo_region || firstSource?.geo_region || "",
      geo_country: geo.geo_country || firstSource?.geo_country || "",
    };
    Object.assign(newRow, await commercialFields(newRow.currency, firstSource, purchaseWorkspaceGuard.conflict));
    const { data: ins, error } = await db.from("conversions").insert(newRow)
      .select("id").single();
    if (assignmentRoot && error?.code === "23505" && !existingClaim) {
      return handlePurchase(db, p, landing, config, pixelConfigs, ctx, purchaseClaim);
    }
    if (error || !ins) return textResponse("Error al crear fila PURCHASE", 500);
    const createdId = ins.id;
    if (ctx) ctx.conversionId = createdId;
    await linkWhatsappCloudApiAssignmentToConversion(
      db,
      whatsappCloudApiAssignmentLineage,
      createdId,
    );

    const { data: row } = await db.from("conversions").select("*").eq(
      "id",
      createdId,
    ).single();
    if (!row) return textResponse("Error al leer fila PURCHASE", 500);
    const effectiveConfig = resolveEffectiveConfigForPixel(
      config,
      pixelConfigs,
      row.pixel_id,
    );
    await ensureGeoOnRow(
      db,
      createdId,
      row.phone,
      row.client_ip,
      {
        ct: row.ct,
        st: row.st,
        country: row.country,
        zip: row.zip,
        geo_city: row.geo_city,
        geo_region: row.geo_region,
        geo_country: row.geo_country,
      },
      norm((row as Record<string, unknown>).geo_source),
      effectiveConfig,
    );
    await ensureSexOnRow(db, createdId, row.cuit_cuil, row.fn);

    const { data: fresh } = await db.from("conversions").select("*").eq(
      "id",
      createdId,
    ).single();
    const fullRow = (fresh ?? row) as ConversionRow;
    const purchasePixel = await resolveAndPersistJourneyPixel(
      db,
      config,
      pixelConfigs,
      fullRow,
      createdId,
      {
        inboundPixelId: inboundMetaPixelId,
        promoCode: attributedPromoCode,
        landingId: fullRow.landing_id ?? landing.id,
        eventTime: purchaseEventTime,
      },
    );
    const capiRow = purchasePixel.row;
    const purchaseConfig = resolveEffectiveConfigForPixel(
      config,
      pixelConfigs,
      capiRow.pixel_id,
    );
    const storedType = capiRow.purchase_type ?? "first";
    const storedMatch = storedType === "repeat" ? "created_repeat" : "created_first";
    const customData = {
      currency: purchaseConfig.meta_currency,
      value: amount,
      purchase_type: storedType,
    };

    await traceUnprotectedPurchase(
      db,
      landing.user_id,
      createdId,
      p,
      purchaseClaim,
    );

    await writeLog(
      db,
      landing.user_id,
      "handlePurchase",
      "INFO",
      "Compra procesada",
      JSON.stringify({
        phone: cleanPhone,
        amount,
        promo_code_received: promoCode,
        promo_code_attributed: attributedPromoCode,
        promo_coherence: promoCoherence,
        agency_id: inboundAgencyId,
        bot_phone: botPhone,
        event_gerencia_id: eventGerencia.gerencia_id,
        attribution_source_conversion_id: firstSource?.id ?? null,
        whatsapp_cloud_api_assignment_id:
          whatsappCloudApiAssignmentLineage?.assignmentId ?? null,
        purchase_type: storedType,
        match_method: storedMatch,
      }),
      createdId,
      undefined,
      undefined,
      safePayloadRaw(p),
      `compra procesada (match: ${storedMatch})`,
    );

    if (purchaseWorkspaceGuard?.conflict) {
      await skipMetaCapiForWorkspaceConflict(
        db,
        fullRow,
        createdId,
        "Purchase",
        purchaseEventId,
        purchaseWorkspaceGuard,
        purchasePayloadRaw,
      );
      return textResponse(
        `Fila PURCHASE procesada. CAPI omitido por conflicto de workspace. match_mode:${storedMatch}`,
      );
    }

    const ok = await sendToMetaCAPI(
      db,
      purchaseConfig,
      pixelConfigs,
      capiRow,
      createdId,
      "Purchase",
      purchaseEventId,
      purchaseEventTime,
      customData,
      testEventCode || undefined,
      {
        allowPixelFallback: false,
        pixelFallbackDisabledReason: "purchase_without_contact_payload",
      },
    );
    return textResponse(
      ok
        ? `Fila PURCHASE creada y procesada. match_mode:${storedMatch}`
        : `Fila PURCHASE creada. Fallo el envio a Meta CAPI. match_mode:${storedMatch}`,
    );
  }

  // An exact coherent promo owns the whole context, for WhatsApp and Atrio.
  // Resolving its pixel separately must never combine A's pixel with B's FBC.
  const repeatSourceRow = promoRow?.id &&
      canUsePromoForJourney(promoCoherence)
    ? promoRow
    : whatsappCloudApiAssignmentLineage &&
        canUsePromoForJourney(promoCoherence)
    ? whatsappCloudApiAssignmentLineage.row
    : (receiverPurchaseLineage ?? trustedReceiverLineage);
  const repeatNames = repeatSourceRow ? purchasePlayerNames(repeatSourceRow) : null;
  const repeatAttribution = await resolveJourneyPixelAttribution(db, {
    userId: landing.user_id,
    inboundPixelId: inboundMetaPixelId,
    currentRow: repeatSourceRow,
    identityContext: commercialPixelScope(p, cleanPhone, preliminaryWorkspaceCurrency, eventGerencia.gerencia_id),
    usePurchaseSender: true,
    eventTime: purchaseEventTime,
    promoCode: attributedPromoCode,
    landingId: repeatSourceRow?.landing_id ?? landing.id,
    configuredPixelIds: configuredPixelIds(config, pixelConfigs),
  });
  const repeatInheritedPixel = repeatAttribution?.pixelId ?? "";
  const repeatOriginSource = preserveJourneyOrigin(repeatSourceRow?.source_platform,inboundSourcePlatform);
  const repeatCtwaClid = isClickToWhatsAppSource(repeatOriginSource)
    ? inboundCtwaClid || normalizeCtwaClid(repeatSourceRow?.ctwa_clid)
    : "";
  const guardedRepeatWorkspaceResolution =
    await resolveGuardedWorkspaceResolution(
      db,
      landing.user_id,
      p,
      landing,
      {
        eventGerencia,
        rows: [
          repeatSourceRow,
          promoRow,
          whatsappCloudApiAssignmentLineage?.row,
          latestPurchaseRow,
        ],
        promoCode,
      },
    );
  const repeatWorkspaceResolution = guardedRepeatWorkspaceResolution.resolution;
  purchaseWorkspaceGuard = guardedRepeatWorkspaceResolution.guard;
  const repeatWorkspaceCurrency = repeatWorkspaceResolution.currency;

  const newRow: Omit<ConversionRow, "id"> = {
    purchase_journey_start_id: journeyStartId,
    landing_id: repeatSourceRow?.landing_id ?? (landing.id?.trim() || null),
    user_id: landing.user_id,
    ...(repeatSourceRow?.landing_meta_matrix ? { landing_meta_matrix: repeatSourceRow.landing_meta_matrix } : {}),
    landing_name: repeatSourceRow?.landing_name ?? landing.name,
    phone: cleanPhone || repeatSourceRow?.phone || "",
    email: payloadEmail || repeatSourceRow?.email || "",
    form_fn: repeatSourceRow?.form_fn || "",
    form_ln: repeatSourceRow?.form_ln || "",
    form_email: repeatSourceRow?.form_email || "",
    form_phone: repeatSourceRow?.form_phone || "",
    cuit_cuil: payloadCuitCuil || repeatSourceRow?.cuit_cuil || "",
    fn: lineageNameValue(
      payloadFn,
      repeatNames?.fn,
      namedReceiverLineage?.fn,
    ),
    ln: lineageNameValue(
      payloadLn,
      repeatNames?.ln,
      namedReceiverLineage?.ln,
    ),
    ct: geo.ct || repeatSourceRow?.ct || "",
    st: geo.st || repeatSourceRow?.st || "",
    zip: geo.zip || repeatSourceRow?.zip || "",
    country: geo.country || repeatSourceRow?.country || "",
    fbp: repeatSourceRow?.fbp ?? "",
    fbc: repeatSourceRow?.fbc ?? "",
    ...metaOriginPatch(p, repeatSourceRow),
    geo_source: payloadGeoSource !== "none"
      ? payloadGeoSource
      : (norm(repeatSourceRow?.geo_source) || "none"),
    meta_pixel_id: repeatInheritedPixel,
    dataset_id: inboundDatasetId || norm(repeatSourceRow?.dataset_id),
    pixel_attribution_source: repeatAttribution?.source ?? "",
    pixel_attribution_conversion_id: repeatAttribution?.sourceConversionId ??
      null,
    source_platform: repeatOriginSource,
    ctwa_clid: repeatCtwaClid,
    atrio_id: inboundAtrioId || repeatSourceRow?.atrio_id || "",
    atrio_client_id: repeatSourceRow?.atrio_client_id ?? null,
    atrio_slug: repeatSourceRow?.atrio_slug || "",
    atrio_players_id: inboundAtrioPlayersId ||
      repeatSourceRow?.atrio_players_id || "",
    pixel_id: repeatInheritedPixel,
    // DO NOT inherit event IDs
    contact_event_id: "",
    contact_event_time: null,
    sendContactPixel: toBool(repeatSourceRow?.sendContactPixel),
    contact_payload_raw: "",
    lead_event_id: "",
    lead_event_time: null,
    lead_payload_raw: "",
    purchase_event_id: purchaseEventId,
    purchase_event_time: purchaseEventTime,
    purchase_payload_raw: purchasePayloadRaw,
    purchase_player_username: purchasePlayerUsername,
    purchase_atrio_id: inboundAtrioId,
    purchase_atrio_players_id: inboundAtrioPlayersId,
    purchase_coelsa_id: coelsaId,
    purchase_transaction_id: transactionId,
    test_event_code: testEventCode || repeatSourceRow?.test_event_code || "",
    purchase_type: "repeat",
    purchase_capi_route: "",
    purchase_capi_route_reason: "",
    client_ip: repeatSourceRow?.client_ip ?? "",
    agent_user: repeatSourceRow?.agent_user ?? "",
    device_type: repeatSourceRow?.device_type ?? "",
    event_source_url: await resolvePurchaseEventSourceUrl(db, {
      userId: landing.user_id,
      explicitUrl: p.event_source_url,
      matchedRow: repeatSourceRow,
      landingName: landing.attribution_scope_resolved ? landing.name : "",
    }),
    estado: "purchase",
    valor: amount,
    currency: resolveConversionRowCurrency(
      config,
      pixelConfigs,
      repeatInheritedPixel,
      repeatWorkspaceCurrency,
      repeatSourceRow?.currency,
    ),
    workspace_resolution_source: repeatWorkspaceResolution.source,
    // DO NOT inherit statuses
    contact_status_capi: "",
    lead_status_capi: "",
    purchase_status_capi: "",
    observaciones: appendObservation(
      appendObservation("REPEAT", purchaseWorkspaceGuard.observation),
      promoIsConflicting
        ? `promo_conflict:${promoCoherence}`
        : "",
    ),
    external_id: norm(p.external_id) || repeatSourceRow?.external_id ||
      await sha256(cleanPhone),
    ...urlAttribution(p, repeatSourceRow),
    utm_campaign: repeatSourceRow?.utm_campaign ?? "",
    telefono_asignado: repeatSourceRow?.telefono_asignado ?? "",
    assigned_gerencia_id: repeatSourceRow?.assigned_gerencia_id ?? null,
    assigned_gerencia_external_id:
      repeatSourceRow?.assigned_gerencia_external_id ?? null,
    assigned_gerencia_name: repeatSourceRow?.assigned_gerencia_name ?? "",
    assigned_gerencia_label: repeatSourceRow?.assigned_gerencia_label ?? "",
    ...eventGerenciaPatch(
      "purchase",
      eventGerencia,
      promoCode,
      `created_repeat_${promoCoherence}`,
      repeatSourceRow?.id ?? null,
    ),
    promo_code: attributedPromoCode,
    geo_city: geo.geo_city || repeatSourceRow?.geo_city || "",
    geo_region: geo.geo_region || repeatSourceRow?.geo_region || "",
    geo_country: geo.geo_country || repeatSourceRow?.geo_country || "",
  };

  Object.assign(newRow, await commercialFields(newRow.currency, repeatSourceRow, purchaseWorkspaceGuard.conflict));
  const { data: ins, error } = await db.from("conversions").insert(newRow)
    .select("id").single();
  if (error || !ins) return textResponse("Error al crear fila recompra", 500);
  const newId = ins.id;
  if (ctx) ctx.conversionId = newId;
  await linkWhatsappCloudApiAssignmentToConversion(
    db,
    whatsappCloudApiAssignmentLineage,
    newId,
  );

  const effectiveRepeatConfig = resolveEffectiveConfigForPixel(
    config,
    pixelConfigs,
    newRow.pixel_id,
  );
  await ensureGeoOnRow(
    db,
    newId,
    newRow.phone,
    newRow.client_ip,
    {
      ct: newRow.ct,
      st: newRow.st,
      country: newRow.country,
      zip: newRow.zip,
      geo_city: newRow.geo_city,
      geo_region: newRow.geo_region,
      geo_country: newRow.geo_country,
    },
    newRow.geo_source ?? "",
    effectiveRepeatConfig,
  );
  await ensureSexOnRow(db, newId, newRow.cuit_cuil, newRow.fn);

  const { data: fresh } = await db.from("conversions").select("*").eq(
    "id",
    newId,
  ).single();
  const fullRow = (fresh ?? newRow) as ConversionRow;
  const customData: Record<string, unknown> = {
    currency: effectiveRepeatConfig.meta_currency,
    value: amount,
    purchase_type: "repeat",
  };
  const repeatCapiRow = repeatInheritedPixel || fullRow.pbadmin_attribution_conversion_id
    ? fullRow
    : clearUntrustedStoredPixel(fullRow);

  await traceUnprotectedPurchase(
    db,
    landing.user_id,
    newId,
    p,
    purchaseClaim,
  );

  await writeLog(
    db,
    landing.user_id,
    "handlePurchase",
    "INFO",
    "Recompra procesada",
    JSON.stringify({
      phone: cleanPhone,
      amount,
      promo_code_received: promoCode,
      promo_code_attributed: attributedPromoCode,
      promo_coherence: promoCoherence,
      agency_id: inboundAgencyId,
      bot_phone: botPhone,
      event_gerencia_id: eventGerencia.gerencia_id,
      inherited_from: repeatSourceRow?.id ?? null,
      whatsapp_cloud_api_assignment_id:
        whatsappCloudApiAssignmentLineage?.assignmentId ?? null,
      match_method: "created_repeat",
    }),
    newId,
    undefined,
    undefined,
    safePayloadRaw(p),
    "recompra procesada (match: created_repeat)",
  );

  if (repeatAttribution) {
    await writeLog(
      db,
      landing.user_id,
      "resolveJourneyPixelAttribution",
      "INFO",
      "Pixel del recorrido resuelto",
      JSON.stringify({
        pixel_id: repeatAttribution.pixelId,
        source: repeatAttribution.source,
        source_conversion_id: repeatAttribution.sourceConversionId,
        promo_code: attributedPromoCode,
        landing_id: norm(repeatSourceRow?.landing_id ?? landing.id),
      }),
      newId,
    );
  }

  if (purchaseWorkspaceGuard?.conflict) {
    await skipMetaCapiForWorkspaceConflict(
      db,
      fullRow,
      newId,
      "Purchase",
      purchaseEventId,
      purchaseWorkspaceGuard,
      purchasePayloadRaw,
    );
    return textResponse(
      "Fila PURCHASE procesada. CAPI omitido por conflicto de workspace. match_mode:created_repeat",
    );
  }

  const ok = await sendToMetaCAPI(
    db,
    effectiveRepeatConfig,
    pixelConfigs,
    repeatCapiRow,
    newId,
    "Purchase",
    purchaseEventId,
    purchaseEventTime,
    customData,
    testEventCode || undefined,
    {
      allowPixelFallback: false,
      pixelFallbackDisabledReason: "purchase_without_contact_payload",
    },
  );
  return textResponse(
    ok
      ? "Fila PURCHASE procesada. match_mode:created_repeat"
      : "PURCHASE procesado. Error al enviar a Meta CAPI (revisar token, pixel o Logs). match_mode:created_repeat",
  );
}

async function handleSimplePurchase(
  db: SupabaseClient,
  p: Params,
  landing: LandingRow,
  config: ConversionsConfig,
  pixelConfigs: PixelConfigRow[],
  ctx?: ProcessingContext,
): Promise<Response> {
  const cleanPhone = sanitizePhone(p.phone);
  const inboundMetaPixelId = norm(p.meta_pixel_id || p.pixel_id);
  const inboundDatasetId = norm(p.dataset_id || p.meta_messaging_dataset_id);
  const inboundSourcePlatform = norm(p.source_platform);
  const inboundCtwaClid = ctwaClidForSource(p.ctwa_clid, inboundSourcePlatform);
  const inboundAtrioId = atrioIdFromPayload(p);
  const inboundAtrioPlayersId = atrioPlayersIdFromPayload(p);
  const botPhone = sanitizePhone(p.bot_phone);
  const inboundAgencyId = norm(p.agency_id);
  const purchasePlayerUsername = playerUsernameFromPayload(p);
  const normalizedAmount = normalizePurchaseAmount(p.amount);
  if (!cleanPhone || !normalizedAmount.ok) {
    let rejectionReason = "missing_phone";
    if (cleanPhone && !normalizedAmount.ok) {
      rejectionReason = normalizedAmount.reason;
    }
    await writeLog(
      db,
      landing.user_id,
      "handleSimplePurchase",
      "ERROR",
      "PURCHASE simple rechazado: phone o amount invalido",
      JSON.stringify({
        reason: rejectionReason,
        amount_input_type: typeof p.amount,
      }),
      undefined,
      undefined,
      undefined,
      safePayloadRaw(p),
      `rechazado: ${rejectionReason}`,
    );
    return textResponse(
      "Faltan parametros validos: phone y amount monetario > 0",
      400,
    );
  }
  const amount = normalizedAmount.value;
  const testEventCode = norm(p.test_event_code);
  const purchasePayloadRaw = JSON.stringify(p);
  const coelsaId = normalizeCoelsaId(p.coelsa_id);
  const transactionId = normalizeTransactionId(p.transaction_id);
  const purchaseClaim = await claimPurchaseEvent(db, landing.user_id, p);
  if (!purchaseClaim.claimed) {
    if (
      purchaseIngestRequests.has(db) &&
      purchaseClaim.status === "processing" && !purchaseClaim.conversionId
    ) {
      return textResponse("Purchase en procesamiento; reintento pendiente", 503);
    }
    if (ctx) {
      ctx.conversionId = purchaseClaim.conversionId || undefined;
      ctx.inboxStatus = "deduplicated";
    }
    await writeLog(
      db,
      landing.user_id,
      "handleSimplePurchase",
      "INFO",
      "PURCHASE simple concurrente deduplicado por reserva atomica",
      JSON.stringify({
        event_id: purchaseClaim.eventId,
        claim_id: purchaseClaim.claimId,
        claim_status: purchaseClaim.status,
        protected_by: purchaseClaim.protectedBy,
        existing_conversion_id: purchaseClaim.conversionId,
      }),
      purchaseClaim.conversionId || undefined,
      undefined,
      undefined,
      purchasePayloadRaw,
      "duplicado ignorado por reserva atomica",
    );
    return textResponse(
      "Duplicado ignorado (Purchase ya reservado o procesado)",
      200,
    );
  }
  if (ctx && purchaseClaim.claimId) ctx.purchaseClaimId = purchaseClaim.claimId;
  const recoveredPurchase = await recoverPersistedPurchaseIngest(db, landing.user_id, purchaseClaim, ctx);
  if (recoveredPurchase) return recoveredPurchase;

  const payloadEmail = sanitizeEmail(p.email);
  const payloadCuitCuil = deriveCuitCuilFromPayload(p);
  const { fn: payloadFn, ln: payloadLn } = normalizedSourcePlatform(inboundSourcePlatform) === "atrio"
    ? { fn: norm(p.fn), ln: norm(p.ln) }
    : deriveNameFromPayload(p);
  const eventGerencia = await resolveEventGerenciaSnapshot(
    db,
    landing.user_id,
    inboundAgencyId,
    botPhone,
  );
  const simpleWorkspaceResolution = await resolveCanonicalWorkspaceResolution(
    db,
    landing.user_id,
    p,
    landing,
    { eventGerencia },
  );
  const simpleWorkspaceCurrency = simpleWorkspaceResolution.currency;
  const purchaseAccount = {
    purchase_gerencia_id: eventGerencia.gerencia_id,
    purchase_player_username: purchasePlayerUsername,
  };
  const purchaseEventTime = toValidEventTime(
    p.purchase_event_time || p.event_time || Math.floor(Date.now() / 1000),
  );
  const history = await latestBuyerPurchase(db, landing.user_id, cleanPhone, simpleWorkspaceCurrency, purchaseAccount, purchaseEventTime);
  const isRepeatSimple = history.any;
  const compatibleLineage = buyerLineageResolver(db, landing.user_id, cleanPhone, simpleWorkspaceCurrency, purchaseAccount, purchaseEventTime, p);
  const latestPurchase = await compatibleLineage(history.latest);

  // Legacy payloads without action still inherit only from the real receiver
  // when agency_id/bot_phone are available.
  let latestAnyQuery = db
    .from("conversions")
    .select("*")
    .eq("user_id", landing.user_id)
    .eq("phone", cleanPhone)
    .order("created_at", { ascending: false })
    .limit(1);
  if (simpleWorkspaceCurrency) latestAnyQuery = latestAnyQuery.eq("currency", simpleWorkspaceCurrency);
  const { data: latestAnyRow } = eventGerencia.gerencia_id ? {data: null} : await latestAnyQuery.maybeSingle();
  const accountUsername = casinoAccountUsername(purchasePlayerUsername, cleanPhone);
  const sourceCandidate = eventGerencia.gerencia_id
    ? trustedBuyerPurchase(latestPurchase, eventGerencia.gerencia_id, accountUsername) ?? await findLatestTrustedGerenciaLineage(
      db,
      landing.user_id,
      cleanPhone,
      eventGerencia.gerencia_id,
      accountUsername,
      purchaseEventTime,
      simpleWorkspaceCurrency,
    )
    : (latestAnyRow as ConversionRow | null);
  const srcRow = await compatibleLineage(sourceCandidate);
  const srcNames = srcRow ? purchasePlayerNames(srcRow) : null;
  const namedSimpleLineage =
    normalizedSourcePlatform(inboundSourcePlatform) !== "atrio" &&
      (!payloadFn || !payloadLn) && eventGerencia.gerencia_id
      ? await compatibleLineage(await findLatestNamedTrustedGerenciaLineage(
        db,
        landing.user_id,
        cleanPhone,
        eventGerencia.gerencia_id,
        accountUsername,
        simpleWorkspaceCurrency,
      ))
      : null;
  const simpleSourceRow = srcRow as ConversionRow | null;
  const simpleAttribution = await resolveJourneyPixelAttribution(db, {
    userId: landing.user_id,
    inboundPixelId: inboundMetaPixelId,
    currentRow: simpleSourceRow,
    identityContext: commercialPixelScope(p, cleanPhone, simpleWorkspaceCurrency, eventGerencia.gerencia_id),
    usePurchaseSender: true,
    eventTime: purchaseEventTime,
    promoCode: "",
    landingId: simpleSourceRow?.landing_id ?? landing.id,
    configuredPixelIds: configuredPixelIds(config, pixelConfigs),
  });
  const simpleInheritedPixel = simpleAttribution?.pixelId ?? "";
  const simpleOriginSource = preserveJourneyOrigin(srcRow?.source_platform,inboundSourcePlatform);
  const simpleCtwaClid = isClickToWhatsAppSource(simpleOriginSource)
    ? inboundCtwaClid || normalizeCtwaClid(srcRow?.ctwa_clid)
    : "";
  const guardedSimpleWorkspaceResolution =
    await resolveGuardedWorkspaceResolution(
      db,
      landing.user_id,
      p,
      landing,
      {
        eventGerencia,
        rows: [simpleSourceRow],
      },
    );
  const simpleRowWorkspaceResolution =
    guardedSimpleWorkspaceResolution.resolution;
  const simpleWorkspaceGuard = guardedSimpleWorkspaceResolution.guard;
  const simpleRowWorkspaceCurrency = simpleRowWorkspaceResolution.currency;

  const purchaseEventId = purchaseClaim.eventId;

  const newRow: Omit<ConversionRow, "id"> = {
    purchase_journey_start_id: purchaseJourneyStart(latestPurchase, purchaseEventTime),
    landing_id: srcRow?.landing_id ?? (landing.id?.trim() || null),
    user_id: landing.user_id,
    ...(srcRow?.landing_meta_matrix ? { landing_meta_matrix: srcRow.landing_meta_matrix } : {}),
    landing_name: srcRow?.landing_name || landing.name,
    phone: cleanPhone,
    email: payloadEmail || srcRow?.email || "",
    form_fn: srcRow?.form_fn || "",
    form_ln: srcRow?.form_ln || "",
    form_email: srcRow?.form_email || "",
    form_phone: srcRow?.form_phone || "",
    cuit_cuil: payloadCuitCuil || srcRow?.cuit_cuil || "",
    fn: lineageNameValue(payloadFn, srcNames?.fn, namedSimpleLineage?.fn),
    ln: lineageNameValue(payloadLn, srcNames?.ln, namedSimpleLineage?.ln),
    ct: srcRow?.ct ?? "",
    st: srcRow?.st ?? "",
    zip: srcRow?.zip ?? "",
    country: srcRow?.country ?? "",
    fbp: srcRow?.fbp ?? "",
    fbc: srcRow?.fbc ?? "",
    ...metaOriginPatch(p, srcRow),
    geo_source: norm((srcRow as Record<string, unknown> | null)?.geo_source) ||
      "none",
    meta_pixel_id: simpleInheritedPixel,
    dataset_id: inboundDatasetId || norm(srcRow?.dataset_id),
    pixel_attribution_source: simpleAttribution?.source ?? "",
    pixel_attribution_conversion_id: simpleAttribution?.sourceConversionId ??
      null,
    source_platform: simpleOriginSource,
    ctwa_clid: simpleCtwaClid,
    atrio_id: inboundAtrioId || srcRow?.atrio_id || "",
    atrio_client_id: srcRow?.atrio_client_id ?? null,
    atrio_slug: srcRow?.atrio_slug || "",
    atrio_players_id: inboundAtrioPlayersId || srcRow?.atrio_players_id || "",
    pixel_id: simpleInheritedPixel,
    contact_event_id: "",
    contact_event_time: null,
    sendContactPixel: toBool(srcRow?.sendContactPixel),
    contact_payload_raw: "",
    lead_event_id: "",
    lead_event_time: null,
    lead_payload_raw: "",
    purchase_event_id: purchaseEventId,
    purchase_event_time: purchaseEventTime,
    purchase_payload_raw: purchasePayloadRaw,
    purchase_player_username: purchasePlayerUsername,
    purchase_atrio_id: inboundAtrioId,
    purchase_atrio_players_id: inboundAtrioPlayersId,
    purchase_coelsa_id: coelsaId,
    purchase_transaction_id: transactionId,
    test_event_code: testEventCode,
    purchase_type: isRepeatSimple ? "repeat" : "first",
    purchase_capi_route: "",
    purchase_capi_route_reason: "",
    client_ip: srcRow?.client_ip ?? "",
    agent_user: srcRow?.agent_user ?? "",
    device_type: srcRow?.device_type ?? "",
    event_source_url: await resolvePurchaseEventSourceUrl(db, {
      userId: landing.user_id,
      explicitUrl: p.event_source_url,
      matchedRow: srcRow,
      landingName: landing.attribution_scope_resolved ? landing.name : "",
    }),
    estado: "purchase",
    valor: amount,
    currency: resolveConversionRowCurrency(
      config,
      pixelConfigs,
      simpleInheritedPixel,
      simpleRowWorkspaceCurrency,
      srcRow?.currency,
    ),
    workspace_resolution_source: simpleRowWorkspaceResolution.source,
    contact_status_capi: "",
    lead_status_capi: "",
    purchase_status_capi: "",
    observaciones: simpleWorkspaceGuard.observation,
    external_id: norm(p.external_id) || srcRow?.external_id ||
      await sha256(cleanPhone),
    ...urlAttribution(p, srcRow),
    utm_campaign: srcRow?.utm_campaign ?? "",
    telefono_asignado: srcRow?.telefono_asignado ?? "",
    assigned_gerencia_id: srcRow?.assigned_gerencia_id ?? null,
    assigned_gerencia_external_id: srcRow?.assigned_gerencia_external_id ??
      null,
    assigned_gerencia_name: srcRow?.assigned_gerencia_name ?? "",
    assigned_gerencia_label: srcRow?.assigned_gerencia_label ?? "",
    ...eventGerenciaPatch(
      "purchase",
      eventGerencia,
      "",
      `simple_${isRepeatSimple ? "repeat" : "first"}`,
      srcRow?.id ?? null,
    ),
    promo_code: "",
    geo_city: srcRow?.geo_city ?? "",
    geo_region: srcRow?.geo_region ?? "",
    geo_country: srcRow?.geo_country ?? "",
  };

  Object.assign(newRow, await commercialPurchaseFields(db, p, landing.user_id, cleanPhone, newRow.currency, purchaseEventTime,
    config, pixelConfigs, Boolean(eventGerencia.gerencia_id) && !simpleWorkspaceGuard.conflict && !hasDirectCommercialJourney(srcRow) && !derivePromoCodeFromPayload(p)));
  const { data: ins, error } = await db.from("conversions").insert(newRow)
    .select("id").single();
  if (error || !ins) {
    return textResponse("Error al crear fila purchase simple", 500);
  }
  const newId = ins.id;
  if (ctx) ctx.conversionId = newId;

  const effectiveSimpleConfig = resolveEffectiveConfigForPixel(
    config,
    pixelConfigs,
    newRow.pixel_id,
  );
  await ensureGeoOnRow(
    db,
    newId,
    newRow.phone,
    newRow.client_ip,
    {
      ct: newRow.ct,
      st: newRow.st,
      country: newRow.country,
      zip: newRow.zip,
      geo_city: newRow.geo_city,
      geo_region: newRow.geo_region,
      geo_country: newRow.geo_country,
    },
    newRow.geo_source ?? "",
    effectiveSimpleConfig,
  );
  await ensureSexOnRow(db, newId, newRow.cuit_cuil, newRow.fn);

  const { data: fresh } = await db.from("conversions").select("*").eq(
    "id",
    newId,
  ).single();
  const fullRow = (fresh ?? newRow) as ConversionRow;
  const customData = {
    currency: effectiveSimpleConfig.meta_currency,
    value: amount,
    purchase_type: fullRow.purchase_type ?? (isRepeatSimple ? "repeat" : "first"),
  };
  const simpleCapiRow = simpleInheritedPixel || fullRow.pbadmin_attribution_conversion_id
    ? fullRow
    : clearUntrustedStoredPixel(fullRow);

  await traceUnprotectedPurchase(
    db,
    landing.user_id,
    newId,
    p,
    purchaseClaim,
  );

  await writeLog(
    db,
    landing.user_id,
    "handleSimplePurchase",
    "INFO",
    "Purchase simple procesado",
    JSON.stringify({
      phone: cleanPhone,
      amount,
      agency_id: inboundAgencyId,
      bot_phone: botPhone,
      event_gerencia_id: eventGerencia.gerencia_id,
      inherited_from: srcRow?.id ?? null,
    }),
    newId,
  );

  if (simpleAttribution) {
    await writeLog(
      db,
      landing.user_id,
      "resolveJourneyPixelAttribution",
      "INFO",
      "Pixel del recorrido resuelto",
      JSON.stringify({
        pixel_id: simpleAttribution.pixelId,
        source: simpleAttribution.source,
        source_conversion_id: simpleAttribution.sourceConversionId,
        promo_code: "",
        landing_id: norm(simpleSourceRow?.landing_id ?? landing.id),
      }),
      newId,
    );
  }

  if (simpleWorkspaceGuard.conflict) {
    await skipMetaCapiForWorkspaceConflict(
      db,
      fullRow,
      newId,
      "Purchase",
      purchaseEventId,
      simpleWorkspaceGuard,
      purchasePayloadRaw,
    );
    return textResponse(
      "Purchase procesado. CAPI omitido por conflicto de workspace.",
    );
  }

  const ok = await sendToMetaCAPI(
    db,
    effectiveSimpleConfig,
    pixelConfigs,
    simpleCapiRow,
    newId,
    "Purchase",
    purchaseEventId,
    purchaseEventTime,
    customData,
    testEventCode || undefined,
    {
      allowPixelFallback: false,
      pixelFallbackDisabledReason: "purchase_without_contact_payload",
    },
  );
  return textResponse(
    ok
      ? "Evento Purchase enviado"
      : "Purchase procesado. Error al enviar a Meta CAPI (revisar token, pixel o Logs).",
  );
}

async function handleConversions(
  req: Request,
  diagnostics: TrackingDiagnostics,
  purchaseIngest?: PurchaseIngestContext,
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return textResponse("Solo se permite POST", 405);
  }

  let publicPurchase = false;
  const requestStartedAt = performance.now();
  try {
    const url = new URL(req.url);
    const name = url.searchParams.get("name")?.trim();
    if (!name) return textResponse("Falta parametro 'name' en la URL", 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return textResponse("Configuracion del servidor incompleta", 500);
    }

    const rawBody = await req.text();
    let params: Params;
    try { params = JSON.parse(rawBody); } catch { params = {}; }
    if (!params || typeof params !== "object" || Array.isArray(params)) return textResponse("Payload invalido",400);
    const internalConversation = norm(params.action).toUpperCase() === INTERNAL_CONVERSATION_ACTION;
    if (internalConversation && !await verifyInternalConversationSignature(rawBody, req.headers, Deno.env.get("ATRIO_INTERNAL_EVENTS_SECRET") || "")) {
      return textResponse("Firma interna invalida",401);
    }
    // Freeze the occurrence time at acceptance, never when cron later resumes.
    params = ensurePayloadEventTime(params, Math.floor(Date.now() / 1000));
    params = canonicalizeInboundTrackingPayload(params, {
      clientIpAddress: payloadClientIp(params),
      userAgent: inboundUserAgent(params),
    });
    diagnostics.setEvent(params);
    if (purchaseIngest?.pbadminTrackingVerified ||
        (!purchaseIngest && req.headers.has("x-pbadmin-tracking-signature") &&
          await verifyPbadminTrackingSignature(name, rawBody, req.headers.get("x-pbadmin-tracking-signature"), Deno.env.get("PBADMIN_EXTENSIONS_SECRET")))) {
      bindVerifiedPbadminContext(params);
    }
    publicPurchase = !purchaseIngest &&
      (canonicalInboundAction(params.action) === "PURCHASE" ||
        (!canonicalInboundAction(params.action) && Boolean(params.phone && params.amount))) &&
      !(toBool(params.__deferred_retry) &&
        req.headers.get("authorization") === `Bearer ${serviceRoleKey}`);

    const db = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      ...(publicPurchase ? {
        global: {
          fetch: (input: RequestInfo | URL, init?: RequestInit) => {
            const remaining = Math.ceil(8_000 - (performance.now() - requestStartedAt));
            if (remaining <= 0) throw new Error("Purchase acceptance deadline exceeded");
            return fetch(input, {
              ...init,
              signal: AbortSignal.any([
                AbortSignal.timeout(remaining),
                ...(init?.signal ? [init.signal] : []),
              ]),
            });
          },
        },
      } : {}),
    });
    requestDiagnostics.set(db, diagnostics);
    if (purchaseIngest) purchaseIngestRequests.set(db, purchaseIngest);

    const usernameAction = norm(params.action).toUpperCase();
    if (!purchaseIngest && [MKT_WHATSAPP_USERNAME_ACTION, PLAYER_USERNAME_ACTION].includes(usernameAction)) {
      return await recordMktWhatsAppUsername(
        db, name, { ...params, action: usernameAction }, Deno.env.get("PBADMIN_EXTENSIONS_SECRET"),
        (lead) => sendMktWhatsAppUsernameMeta(db, lead),
      );
    }

    // Lookup client by nombre in profiles.
    const profileQuery = db
      .from("profiles")
      .select("id, nombre");
    // Only an in-process worker receives this context. A renamed profile must
    // retain its original receiver; neither the payload nor URL can retarget it.
    const { data: profile, error: profileError } = await (purchaseIngest
      ? profileQuery.eq("id", purchaseIngest.userId)
      : profileQuery.eq("nombre", name)).maybeSingle();

    if (profileError) {
      console.error("[conversions] profile lookup failed", {
        name,
        error: profileError.message,
      });
      return textResponse("Error al buscar cliente", publicPurchase || purchaseIngest ? 503 : 500);
    }

    if (!profile) return textResponse("Cliente no encontrado", 404);

    const userId: string = profile.id;

    // landing_name can come from the payload (to track which landing sent this)
    const landingName = norm(params.landing_name || params.landingName || "");

    const tenantGuard = await validateInboundTenantOwnership(
      db,
      userId,
      params,
    );
    if (!tenantGuard.allowed) {
      const unavailable = tenantGuard.unavailable === true;
      diagnostics.failure = {
        error_code: unavailable
          ? "tenant_validation_unavailable"
          : "tenant_identifier_mismatch",
        message: unavailable
          ? "No se pudo validar el cliente receptor; reintente mas tarde"
          : "Los identificadores no corresponden al cliente receptor",
        retryable: unavailable,
        details: { signal: tenantGuard.signal, reason: tenantGuard.reason },
      };
      await writeLog(
        db,
        userId,
        "main",
        unavailable ? "ERROR" : "WARN",
        unavailable
          ? "No se pudo validar pertenencia de identificadores del evento"
          : "Evento rechazado por identificador ajeno al cliente receptor",
        JSON.stringify({
          action: canonicalInboundAction(params.action) || "CONTACT",
          signal: tenantGuard.signal,
          reason: tenantGuard.reason,
          promo_prefix: isFullPromoCode(derivePromoCodeFromPayload(params))
            ? promoCodePrefix(derivePromoCodeFromPayload(params))
            : "",
          agency_id: norm(params.agency_id),
          landing_id_supplied: Boolean(
            norm(params.landing_id ?? params.landingId),
          ),
          landing_name: landingName,
          bot_phone_supplied: Boolean(sanitizePhone(params.bot_phone)),
        }),
        undefined,
        undefined,
        undefined,
        undefined,
        unavailable
          ? "validacion de tenant no disponible; evento no procesado"
          : "rechazado permanentemente por conflicto de tenant",
      );
      return textResponse(
        unavailable
          ? "No se pudo validar el cliente receptor; reintente mas tarde"
          : "Evento rechazado: los identificadores no corresponden al cliente receptor",
        unavailable ? 503 : 422,
      );
    }

    if (internalConversation) {
      const gerencia = await resolveEventGerenciaSnapshot(db,userId,norm(params.agency_id),sanitizePhone(params.bot_phone));
      return await recordInternalConversation(db,userId,params,gerencia.gerencia_id);
    }
    const rawAction = canonicalInboundAction(params.action);
    const rawEventName = norm(params.event_name);
    const eventNameAction = canonicalInboundAction(rawEventName);
    const inferredAction = rawAction ||
      (eventNameAction === "CONTACT" ||
          eventNameAction === "COMPLETEREGISTRATION"
        ? eventNameAction
        : "");
    const actionEventId = inferredAction === "CONTACT"
      ? norm(
        params.action_event_id || params.contact_event_id || params.event_id,
      )
      : norm(params.action_event_id);
    const inboxAction = inferredAction || "CONTACT";
    const isPurchase = inferredAction === "PURCHASE" ||
      (!rawAction && Boolean(params.phone && params.amount));
    // Deferred PURCHASE replays are made only by our existing cron. Public
    // payload flags never bypass durable acceptance or choose an inbox row.
    const trustedDeferredPurchase = !purchaseIngest && isPurchase &&
      toBool(params.__deferred_retry) &&
      req.headers.get("authorization") === `Bearer ${serviceRoleKey}`;
    const isDeferredRetry = trustedDeferredPurchase ||
      (!isPurchase && toBool(params.__deferred_retry));
    if (isDeferredRetry && !purchaseIngest && req.headers.get(pbadminReplayTenantHeader) === userId &&
        req.headers.get("authorization") === `Bearer ${serviceRoleKey}`) {
      bindVerifiedPbadminContext(params);
    }

    if (purchaseIngest && !isPurchase) {
      return textResponse("El recibo no corresponde a un Purchase", 422);
    }

    if (trustedDeferredPurchase) {
      const { data: deferred, error: deferredError } = await db
        .from("conversion_inbox")
        .select("id")
        .eq("id", norm(params.__inbox_id))
        .eq("user_id", userId)
        .eq("action", "PURCHASE")
        .maybeSingle();
      if (deferredError) return textResponse("Error al leer Purchase diferido", 503);
      if (!deferred) return textResponse("Purchase diferido no encontrado", 422);
    }

    if (isPurchase && !purchaseIngest && !trustedDeferredPurchase) {
      const amount = normalizePurchaseAmount(params.amount);
      const allowNoPhonePromoMatch = inferredAction === "PURCHASE" &&
        normalizedSourcePlatform(params.source_platform) === "atrio" &&
        isFullPromoCode(derivePromoCodeFromPayload(params));
      if (!amount.ok || (!sanitizePhone(params.phone) && !allowNoPhonePromoMatch)) {
        return textResponse("Faltan parametros validos: phone y amount monetario > 0", 400);
      }

      const idempotencyKeys = purchaseIdempotencyKeysFromPayload(params)
        .map((key) => key.trim().slice(0, 300));
      const idempotencyKey = idempotencyKeys.find((key) => key.startsWith("action:")) ||
        idempotencyKeys[0] || `unprotected:${crypto.randomUUID()}`;
      let receipt;
      try {
        receipt = await enqueuePurchaseIngestJob(db, {
          userId,
          idempotencyKey,
          payload: params,
          requestContext: {
            clientName: profile.nombre,
            requestId: diagnostics.requestId,
            receivedAt: new Date().toISOString(),
            idempotencyKeys,
            ...(verifiedPbadminContext(params) ? { pbadminTrackingVerified: true as const } : {}),
          },
        });
      } catch (error) {
        if (error instanceof PurchaseIngestPayloadTooLargeError) {
          return textResponse("Payload Purchase demasiado grande", 413);
        }
        diagnostics.failure = {
          error_code: "purchase_acceptance_unavailable",
          message: "No se pudo guardar el Purchase; reintente mas tarde",
          retryable: true,
        };
        console.error("[conversions] purchase acceptance failed", {
          ...diagnostics.reference(),
          ...describeTrackingException(error),
        });
        return textResponse("No se pudo guardar el Purchase; reintente mas tarde", 503);
      }

      // The queue is already committed. This only reduces latency; cron will
      // recover the same receipt if this instance stops after returning 202.
      const runtime = (globalThis as typeof globalThis & {
        EdgeRuntime?: { waitUntil(task: Promise<unknown>): void };
      }).EdgeRuntime;
      if (runtime && (receipt.status === "queued" || receipt.status === "processing")) {
        const workerDb = createClient(supabaseUrl, serviceRoleKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        runtime.waitUntil(processPurchaseIngestJobs(workerDb, processAcceptedPurchase, {
          jobId: receipt.id,
          limit: 1,
        }).catch((error) => {
          console.error("[conversions] purchase background worker interrupted", {
            ...diagnostics.reference(),
            receipt_id: receipt.id,
            ...describeTrackingException(error),
          });
        }));
      }
      return new Response(JSON.stringify({
        accepted: true,
        receipt_id: receipt.id,
        status: receipt.status,
      }), {
        status: 202,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Config, attribution resolution, geolocation and Meta work are deliberately
    // outside the public PURCHASE acknowledgment path.
    const { data: configData, error: configError } = await db
      .from("conversions_config")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (purchaseIngest && configError) {
      return textResponse("Configuracion temporalmente no disponible", 503);
    }
    const cfg: ConversionsConfig = (configData as ConversionsConfig) ?? {
      user_id: userId,
      pixel_id: "",
      meta_access_token: "",
      meta_currency: "ARS",
      meta_api_version: "v26.0",
      send_contact_capi: false,
      send_lead_capi: true,
      send_complete_registration_capi: false,
      meta_ads_only_capi: true,
      include_purchase_type_capi: true,
      send_first_purchase_capi: true,
      send_repeat_purchase_capi: true,
      send_purchase_capi: true,
      purchase_capi_min_amount_enabled: false,
      purchase_capi_min_amounts: {},
      send_geo_capi: true,
      geo_use_ipapi: false,
      geo_fill_only_when_missing: false,
    };
    const { data: pixelConfigsData, error: pixelConfigsError } = await db
      .from("conversions_pixel_configs")
      .select(
        "user_id, pixel_id, meta_access_token, meta_currency, meta_api_version, send_contact_capi, send_lead_capi, send_complete_registration_capi, meta_ads_only_capi, send_purchase_capi, include_purchase_type_capi, send_first_purchase_capi, send_repeat_purchase_capi, repeat_purchase_capi_window_days, repeat_purchase_capi_calendar_timezone, purchase_capi_min_amount_enabled, purchase_capi_min_amount, send_geo_capi, geo_use_ipapi, geo_fill_only_when_missing, is_default, whatsapp_milestone_meta_events",
      )
      .eq("user_id", userId);
    if (purchaseIngest && pixelConfigsError) {
      return textResponse("Configuracion de pixeles temporalmente no disponible", 503);
    }
    const pixelConfigs = (pixelConfigsData ?? []) as PixelConfigRow[];
    const landing = await resolveLandingForInbound(db, userId, params, landingName);
    const deferredInboxId = norm(params.__inbox_id);
    const incomingPromoCodeForDedupe = derivePromoCodeFromPayload(params);
    const purchaseDedupeIdsForRequest = inferredAction === "PURCHASE"
      ? purchaseDedupeIdsFromPayload(params)
      : [];

    if (
      !purchaseIngest && !isDeferredRetry &&
      actionEventId &&
      (inferredAction === "LEAD" || inferredAction === "COMPLETEREGISTRATION" ||
        inferredAction === "PURCHASE")
    ) {
      const shouldDeduplicateActionByPromo =
        isFullPromoCode(incomingPromoCodeForDedupe) &&
        (inferredAction === "LEAD" ||
          inferredAction === "COMPLETEREGISTRATION");
      const existing = shouldDeduplicateActionByPromo
        ? await findInboundByActionEventIdAndPromo(
          db,
          userId,
          inferredAction,
          actionEventId,
          incomingPromoCodeForDedupe,
        )
        : await findInboundByActionEventId(
          db,
          userId,
          inferredAction,
          actionEventId,
        );
      if (existing) {
        if (inferredAction === "LEAD") {
          const repaired = await recoverCommercialLeadInbox(db,params,userId,existing,landing);
          if (repaired) return repaired;
        }
        await writeLog(
          db,
          userId,
          "main",
          "INFO",
          shouldDeduplicateActionByPromo
            ? `Duplicado ${inferredAction} ignorado por action_event_id + promo_code`
            : "Duplicado ignorado por action_event_id",
          JSON.stringify({
            action: inferredAction,
            action_event_id: actionEventId,
            promo_code: incomingPromoCodeForDedupe,
            landing_name: landingName,
            existing_inbox_id: existing.id,
            existing_promo_code: existing.promo_code,
          }),
          undefined,
          undefined,
          undefined,
          safePayloadRaw(params),
          shouldDeduplicateActionByPromo
            ? "duplicado ignorado por action_event_id + promo_code"
            : "duplicado ignorado por action_event_id",
        );
        return textResponse(
          shouldDeduplicateActionByPromo
            ? "Duplicado ignorado (action_event_id + promo_code ya procesado)"
            : "Duplicado ignorado (action_event_id ya procesado)",
          200,
        );
      }

      if (shouldDeduplicateActionByPromo) {
        const reused = await findInboundByActionEventId(
          db,
          userId,
          inferredAction,
          actionEventId,
        );
        const reusedPromoCode = normalizePromoCode(reused?.promo_code ?? "");
        if (
          reused && reusedPromoCode &&
          reusedPromoCode !== incomingPromoCodeForDedupe
        ) {
          await writeLog(
            db,
            userId,
            "main",
            "WARN",
            "action_event_id reutilizado con promo_code distinto",
            JSON.stringify({
              action: inferredAction,
              action_event_id: actionEventId,
              promo_code: incomingPromoCodeForDedupe,
              existing_inbox_id: reused.id,
              existing_promo_code: reusedPromoCode,
            }),
            undefined,
            undefined,
            undefined,
            safePayloadRaw(params),
            "se procesa porque el promo_code es distinto",
          );
        }
      }
    }

    let inboxId: string | null = null;
    if (isDeferredRetry && deferredInboxId) {
      inboxId = deferredInboxId;
    } else {
      inboxId = await insertInboundEvent(
        db,
        userId,
        landing,
        inboxAction,
        params,
      );
    }

    const markDeduplicated = async (
      response: Response,
      conversionId?: string,
    ): Promise<Response> => {
      const bodyText = await response.clone().text().catch(() => "");
      await finalizeInboundEvent(
        db,
        inboxId,
        "deduplicated",
        response.status,
        bodyText,
        conversionId,
        undefined,
        Boolean(purchaseIngest),
      );
      return response;
    };

    const runAndFinalize = async (
      runner: (ctx: ProcessingContext) => Promise<Response>,
    ) => {
      const ctx: ProcessingContext = {};
      let response: Response;
      try {
        response = await runner(ctx);
      } catch (error) {
        await completePurchaseEventClaim(db, ctx, "error");
        throw error;
      }
      const bodyText = await response.clone().text().catch(() => "");
      const finalStatus: InboundStatus = ctx.inboxStatus ??
        (response.status >= 200 && response.status < 400
          ? "processed"
          : "error");
      await completePurchaseEventClaim(db, ctx, finalStatus);
      await finalizeInboundEvent(
        db,
        inboxId,
        finalStatus,
        response.status,
        bodyText,
        ctx.conversionId,
        ctx.inboxPromoCode,
        Boolean(purchaseIngest),
      );
      return response;
    };

    // Route to the correct handler
    if (!rawAction && params.phone && params.amount) {
      return await runAndFinalize((ctx) =>
        handleSimplePurchase(db, params, landing, cfg, pixelConfigs, ctx)
      );
    }
    if (inferredAction === "LEAD") {
      const incomingPromoCode = derivePromoCodeFromPayload(params);
      // Deferred queue mode: LEAD without promo_code waits and is retried by cron after 1h.
      if (!isFullPromoCode(incomingPromoCode) && !isDeferredRetry) {
        await writeLog(
          db,
          landing.user_id,
          "main",
          "INFO",
          "LEAD en espera por falta promo_code (deferred 1h)",
          JSON.stringify({
            action: "LEAD",
            action_event_id: actionEventId,
            bot_phone: sanitizePhone(params.bot_phone),
            timestamp: norm(params.timestamp),
            inbox_id: inboxId,
          }),
          undefined,
          undefined,
          undefined,
          safePayloadRaw(params),
          "lead en espera: faltante promo_code, reintento diferido",
        );
        const response = textResponse(
          "LEAD recibido y en espera para reintento diferido (1h)",
          202,
        );
        const bodyText = await response.clone().text().catch(() => "");
        await finalizeInboundEvent(
          db,
          inboxId,
          "deferred",
          response.status,
          bodyText,
        );
        return response;
      }
      return runAndFinalize((ctx) =>
        handleLead(db, params, landing, cfg, pixelConfigs, ctx)
      );
    }
    if (inferredAction === "COMPLETEREGISTRATION") {
      return runAndFinalize((ctx) =>
        handleCompleteRegistration(db, params, landing, cfg, pixelConfigs, ctx)
      );
    }
    if (inferredAction === "PURCHASE") {
      const purchaseDedupeIds = purchaseDedupeIdsForRequest;
      if (purchaseDedupeIds.length > 0) {
        const existingPurchase = await findPurchaseByDedupeIds(
          db,
          userId,
          purchaseDedupeIds,
        );
        if (existingPurchase) {
          await writeLog(
            db,
            userId,
            "main",
            "INFO",
            "Duplicado ignorado por coelsa_id/transaction_id",
            JSON.stringify({
              action: "PURCHASE",
              coelsa_id: normalizeCoelsaId(params.coelsa_id),
              transaction_id: normalizeTransactionId(params.transaction_id),
              dedupe_ids: purchaseDedupeIds,
              landing_name: landingName,
              existing_conversion_id: existingPurchase.id,
            }),
            existingPurchase.id,
            undefined,
            undefined,
            safePayloadRaw(params),
            "duplicado ignorado por coelsa_id/transaction_id",
          );
          return await markDeduplicated(
            textResponse(
              "Duplicado ignorado (coelsa_id/transaction_id ya procesado)",
              200,
            ),
            existingPurchase.id,
          );
        }
      }

      const receiptValue = Object.prototype.hasOwnProperty.call(params, "is_valid_receipt")
        ? params.is_valid_receipt
        : params.isValidReceipt;
      // A confirmed manual load may have no receipt. Unknown is not invalid;
      // retain the existing rejection for explicit false values from every channel.
      const hasIsValidReceipt = receiptValue !== undefined && receiptValue !== null && receiptValue !== "";
      const isValidReceipt = toBool(receiptValue);
      if (hasIsValidReceipt && !isValidReceipt) {
        return await runAndFinalize(async (_ctx) => {
          await writeLog(
            db,
            landing.user_id,
            "handlePurchase",
            "INFO",
            "PURCHASE recibido pero no procesado (is_valid_receipt=false)",
            JSON.stringify({
              action: "PURCHASE",
              is_valid_receipt:
                Object.prototype.hasOwnProperty.call(params, "is_valid_receipt")
                  ? params.is_valid_receipt
                  : params.isValidReceipt,
              action_event_id: norm(params.action_event_id),
              phone: norm(params.phone),
              promo_code: derivePromoCodeFromPayload(params),
            }),
            undefined,
            undefined,
            undefined,
            safePayloadRaw(params),
            "evento recibido pero no procesado por is_valid_receipt=false",
          );
          return textResponse(
            "Evento PURCHASE recibido pero no procesado: is_valid_receipt=false",
            200,
          );
        });
      }
      return await runAndFinalize((ctx) =>
        handlePurchase(db, params, landing, cfg, pixelConfigs, ctx)
      );
    }

    if (inferredAction === "CONTACT") {
      return runAndFinalize((ctx) =>
        handleContact(db, params, landing, cfg, pixelConfigs, ctx)
      );
    }

    if (rawAction) {
      await writeLog(
        db,
        landing.user_id,
        "main",
        "ERROR",
        "Action desconocida recibida",
        JSON.stringify({ action: rawAction, payload: safePayloadRaw(params) }),
        undefined,
        undefined,
        undefined,
        safePayloadRaw(params),
        "action desconocida",
      );
      const response = textResponse(`Action desconocida: ${rawAction}`, 400);
      const bodyText = await response.clone().text().catch(() => "");
      await finalizeInboundEvent(
        db,
        inboxId,
        "error",
        response.status,
        bodyText,
      );
      return response;
    }

    if (rawEventName && eventNameAction !== "CONTACT") {
      await writeLog(
        db,
        landing.user_id,
        "main",
        "ERROR",
        "event_name invalido para flujo Contact",
        JSON.stringify({
          event_name: rawEventName,
          payload: safePayloadRaw(params),
        }),
        undefined,
        undefined,
        undefined,
        safePayloadRaw(params),
        "event_name invalido",
      );
      const response = textResponse(
        `event_name invalido para Contact: ${rawEventName}`,
        400,
      );
      const bodyText = await response.clone().text().catch(() => "");
      await finalizeInboundEvent(
        db,
        inboxId,
        "error",
        response.status,
        bodyText,
      );
      return response;
    }

    // Default: contact from landing
    return runAndFinalize((ctx) =>
      handleContact(db, params, landing, cfg, pixelConfigs, ctx)
    );
  } catch (err) {
    const exception = describeTrackingException(err);
    console.error("[conversions] unexpected handler error", {
      ...diagnostics.reference(),
      ...exception,
    });
    if (publicPurchase || purchaseIngest) {
      // Do not spend another unbounded database round trip logging an admission
      // failure after the caller's budget. API2 may safely retry the same ID.
      diagnostics.failure = {
        error_code: purchaseIngest ? "purchase_processing_unavailable" : "purchase_acceptance_unavailable",
        message: "Purchase temporalmente no disponible; reintente mas tarde",
        retryable: true,
      };
      return textResponse("Purchase temporalmente no disponible; reintente mas tarde", 503);
    }
    try {
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY");
      if (supabaseUrl && serviceRoleKey) {
        const errDb = createClient(supabaseUrl, serviceRoleKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        requestDiagnostics.set(errDb, diagnostics);
        await writeLog(
          errDb,
          "00000000-0000-0000-0000-000000000000",
          "main",
          "ERROR",
          "Error inesperado en handler",
          JSON.stringify({
            error_code: "internal_error",
            ...exception,
          }),
        );
      }
    } catch { /* ignore */ }
    return textResponse("Error inesperado", 500);
  }
}

const processAcceptedPurchase: PurchaseIngestProcessor = (req, context) =>
  observeTrackingRequest(req, (diagnostics) => handleConversions(req, diagnostics, context));

Deno.serve((req) => {
  if (new URL(req.url).searchParams.get("process_purchase_receipts") === "1") {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return textResponse("Configuracion del servidor incompleta", 500);
    }
    const db = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    return handlePurchaseIngestWorker(req, {
      db,
      processor: processAcceptedPurchase,
      cronSecret: Deno.env.get("CRON_SECRET"),
    });
  }
  return observeTrackingRequest(req, (diagnostics) => handleConversions(req, diagnostics));
});
