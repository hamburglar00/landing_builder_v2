import { projectInternalConversion } from "./internalConversionEvents";
import type { ConversionJourneyStartRow, ConversionRow, FunnelContact, HomeOverviewStats } from "@/lib/conversionsDb";
import { buildFunnelContactsFromConversions, classifyContact } from "@/lib/conversionsDb";

export interface CoreStats {
  uniqueContacts: number;
  uniqueLeads: number;
  uniqueLeadsLinkedToContact: number;
  inferredLeadsFromContactPurchase: number;
  uniqueLeadsLinkedToContactWithInferred: number;
  firstLoadPurchasers: number;
  firstLoadPurchasersLinkedToLead: number;
  firstLoadPurchasersAttributed: number;
  totalPurchases: number;
  purchaseRepeat: number;
  repeatFromFirstInRange: number;
  repeatFromAttributedFirstInRange: number;
  repeatEventsFromAttributedFirstInRange: number;
  adContactJourneys: number;
  adLeadJourneysLinkedToContact: number;
  adInferredLeadJourneys: number;
  adLeadJourneysLinkedToContactWithInferred: number;
  adFirstPurchaseJourneysAttributed: number;
  adFirstPurchaseEvents: number;
  adFirstPurchaseEventsAttributed: number;
  adRepeatJourneys: number;
  adRepeatEvents: number;
  adRepeatJourneysFromAttributedFirstInRange: number;
  adRepeatEventsFromAttributedFirstInRange: number;
  firstLoadPlayers: number;
  repeatPlayers: number;
  premiumPlayers: number;
  totalRevenue: number;
  totalPurchaseCount: number;
  firstPurchaseRevenue: number;
  firstPurchaseEventRevenue: number;
  activeRetention30d: number;
  purchaseValues: number[];
  leadPurchaseHours: number[];
}

export interface JourneyStartStats {
  starts: number;
  contacts: number;
}

export interface StatsTruthMetrics {
  core: CoreStats;
  uniqueContacts: number;
  uniqueLeads: number;
  realLeadsLinkedToContact: number;
  inferredLeadsFromContactPurchase: number;
  uniqueLeadsLinkedToContact: number;
  firstLoadPurchasers: number;
  firstLoadPurchasersLinkedToLead: number;
  firstLoadPlayersAttributed: number;
  totalPurchases: number;
  primera: number;
  recurrente: number;
  premium: number;
  purchasers: number;
  reachedRepeat: number;
  repeatPlayersReached: number;
  purchaseFirstCount: number;
  purchaseRepeatCount: number;
  repeatFromFirstInRange: number;
  repeatEventsFromFirstInRange: number;
  repeatPlayersFromFirstInRange: number;
  totalRevenue: number;
  firstPurchaseRevenue: number;
  totalPurchaseCount: number;
  avgTicket: number;
  avgLoadsPerPlayer: number;
}

type JourneyStage = "contact" | "lead" | "purchase";

function cleanText(value: unknown): string {
  return String(value ?? "").trim();
}

function cleanDigits(value: unknown): string {
  return cleanText(value).replace(/\D/g, "");
}

function keyPart(kind: string, value: unknown): string {
  const raw = cleanText(value);
  return raw ? `${kind}:${raw.toLowerCase()}` : "";
}

function phoneKeyPart(kind: string, value: unknown): string {
  const digits = cleanDigits(value);
  return digits ? `${kind}:${digits}` : "";
}

function firstNonEmpty(...values: string[]): string {
  return values.find((value) => value !== "") ?? "";
}

function stageAgencyKey(row: ConversionRow, stage: JourneyStage): string {
  const assigned = firstNonEmpty(
    keyPart("agency", row.assigned_gerencia_external_id),
    keyPart("agency", row.assigned_gerencia_id),
    keyPart("glabel", row.assigned_gerencia_label),
    phoneKeyPart("assigned_phone", row.telefono_asignado),
  );
  const lead = firstNonEmpty(
    keyPart("agency", row.lead_agency_id),
    keyPart("agency", row.lead_gerencia_external_id),
    keyPart("agency", row.lead_gerencia_id),
    keyPart("glabel", row.lead_gerencia_label),
    phoneKeyPart("bot_phone", row.lead_bot_phone),
    assigned,
  );
  const purchase = firstNonEmpty(
    keyPart("agency", row.purchase_agency_id),
    keyPart("agency", row.purchase_gerencia_external_id),
    keyPart("agency", row.purchase_gerencia_id),
    keyPart("glabel", row.purchase_gerencia_label),
    phoneKeyPart("bot_phone", row.purchase_bot_phone),
    lead,
  );

  if (stage === "purchase") return purchase;
  if (stage === "lead") return lead;
  return assigned;
}

function stagePlayerUsername(row: ConversionRow, stage: JourneyStage): string {
  if (stage === "purchase") {
    return firstNonEmpty(
      keyPart("player", row.purchase_player_username),
      keyPart("player", row.registration_player_username),
      keyPart("player", row.lead_player_username),
    );
  }
  if (stage === "lead") {
    return firstNonEmpty(
      keyPart("player", row.registration_player_username),
      keyPart("player", row.lead_player_username),
    );
  }
  return "";
}

function phoneScopedIdentityKey(row: ConversionRow, stage: JourneyStage): string {
  const phone = phoneKeyPart("phone", row.phone);
  const agency = stageAgencyKey(row, stage);
  const player = stagePlayerUsername(row, stage);

  if (phone && agency) return `${phone}::${agency}`;
  if (phone && player) return `${phone}::${player}`;
  if (phone) return phone;

  // A landing CTA can precede the casino username. Use the captured Atrio
  // identity across stages when a later message or purchase has that name.
  if (row.source_platform === "landing" && row.atrio_id && row.atrio_players_id && row.promo_code) {
    try {
      if (JSON.parse(row.contact_payload_raw || "{}")?.cta_destination === "atrio") {
        const advisor = stage === "contact" ? row.atrio_id : row[`${stage}_atrio_id`] || row.atrio_id;
        const profile = stage === "contact" ? row.atrio_players_id : row[`${stage}_atrio_players_id`] || row.atrio_players_id;
        return [keyPart("landing", row.landing_id), keyPart("advisor", advisor), keyPart("profile", profile), agency].join("::");
      }
    } catch { /* Legacy payload without a verified channel. */ }
  }

  return firstNonEmpty(
    player,
    keyPart("external", row.external_id),
    keyPart("email", row.email),
    keyPart("row", row.id),
    keyPart("created", row.created_at),
  );
}

export function adJourneyKey(row: ConversionRow, stage: JourneyStage): string {
  const identifiedJourney = Boolean(row.pbadmin_administration_id && row.pbadmin_user_id &&
    /^[a-z0-9]+-[a-z0-9]+$/i.test(row.promo_code ?? ""));
  // A Lead can verify the Contact after its first payment was already recorded.
  const paymentOnTheSameJourney = identifiedJourney && row.purchase_journey_start_id === row.id &&
    row.purchase_pbadmin_administration_id === row.pbadmin_administration_id &&
    row.purchase_pbadmin_user_id === row.pbadmin_user_id;
  const root = stage === "purchase"
    ? row.purchase_pbadmin_journey_id ?? (paymentOnTheSameJourney ? row.id : null)
    : identifiedJourney ? row.id : null;
  if (root) return `${row.user_id}::pbadmin-journey:${root}`;
  const promo = keyPart("promo", row.promo_code) || keyPart("promo", `${stage}:${row.id || row.created_at}`);
  const scopedIdentity = phoneScopedIdentityKey(row, stage);
  return `${cleanText(row.user_id)}::${scopedIdentity}::${promo}`;
}

function normalizeSourcePlatform(value: unknown): string {
  return cleanText(value).toLowerCase();
}

function normalizeUuidish(value: unknown): string {
  return cleanText(value).toLowerCase();
}

function journeyStartPersonKeyFromParts({
  userId,
  sourcePlatform,
  landingId,
  externalId,
  phone,
  waId,
  fallback,
}: {
  userId: unknown;
  sourcePlatform: unknown;
  landingId?: unknown;
  externalId?: unknown;
  phone?: unknown;
  waId?: unknown;
  fallback?: unknown;
}): string {
  const user = normalizeUuidish(userId);
  const source = normalizeSourcePlatform(sourcePlatform);
  if (!user || !source) return "";

  const external = keyPart("external", externalId);
  const landing = normalizeUuidish(landingId);
  const normalizedPhone = phoneKeyPart("phone", phone);
  const normalizedWaId = phoneKeyPart("wa", waId);

  if (source === "landing") {
    if (landing && external) return `${user}::landing::landing:${landing}::${external}`;
    if (external) return `${user}::landing::${external}`;
  }

  if (source === "whatsapp_cloud_api") {
    if (external) return `${user}::whatsapp_cloud_api::${external}`;
    if (normalizedWaId) return `${user}::whatsapp_cloud_api::${normalizedWaId}`;
    if (normalizedPhone) return `${user}::whatsapp_cloud_api::${normalizedPhone}`;
  }

  const rawFallback = keyPart("start", fallback);
  return rawFallback ? `${user}::${source}::${rawFallback}` : "";
}

function journeyStartPersonKey(row: ConversionJourneyStartRow): string {
  return journeyStartPersonKeyFromParts({
    userId: row.user_id,
    sourcePlatform: row.source_platform,
    landingId: row.landing_id,
    externalId: row.external_id,
    phone: row.phone,
    waId: row.wa_id,
    fallback: row.start_identity_key || row.id || row.created_at,
  });
}

function conversionContactJourneyStartKey(row: ConversionRow): string {
  return journeyStartPersonKeyFromParts({
    userId: row.user_id,
    sourcePlatform: row.source_platform,
    landingId: row.landing_id,
    externalId: row.external_id,
    phone: row.phone,
    waId: row.phone,
    fallback: row.id || row.created_at,
  });
}

export function computeJourneyStartStats(
  journeyStarts: ConversionJourneyStartRow[],
  conversions: ConversionRow[],
): JourneyStartStats {
  conversions = conversions.map(projectInternalConversion);
  const startKeys = new Set(
    journeyStarts
      .map((row) => firstNonEmpty(
        keyPart("start", row.start_identity_key),
        keyPart("row", row.id),
      ))
      .filter(Boolean),
  );
  const startPersonKeys = new Set(
    journeyStarts
      .map(journeyStartPersonKey)
      .filter(Boolean),
  );
  const contactKeys = new Set<string>();
  for (const row of conversions) {
    if (!String(row.contact_event_id ?? "").trim()) continue;
    const key = conversionContactJourneyStartKey(row);
    if (key && startPersonKeys.has(key)) contactKeys.add(key);
  }
  return {
    starts: startKeys.size,
    contacts: contactKeys.size,
  };
}

export function dedupeByUserPhone(rows: ConversionRow[]): Map<string, ConversionRow> {
  const map = new Map<string, ConversionRow>();
  for (const r of rows) {
    const phoneKey = (r.phone ?? "").trim();
    const fallback =
      r.contact_event_id ||
      r.lead_event_id ||
      r.purchase_event_id ||
      r.id ||
      r.created_at;
    const key = phoneKey ? `${r.user_id}::${phoneKey}` : `${r.user_id}::__fallback__${fallback}`;
    const existing = map.get(key);
    if (!existing || new Date(r.created_at) < new Date(existing.created_at)) {
      map.set(key, r);
    }
  }
  return map;
}

export function computeCoreStats(
  conversions: ConversionRow[],
  funnelContacts: FunnelContact[],
  allConversions: ConversionRow[],
  premiumThreshold: number,
): CoreStats {
  conversions = conversions.map(projectInternalConversion);
  allConversions = allConversions.map(projectInternalConversion);
  const isRepeatPurchase = (c: ConversionRow): boolean => {
    if ((c.purchase_event_id ?? "") === "") return false;
    if (c.purchase_type === "repeat") return true;
    if (c.purchase_type === "first") return false;
    return (c.observaciones ?? "").includes("REPEAT");
  };
  const isFirstPurchase = (c: ConversionRow): boolean => {
    if ((c.purchase_event_id ?? "") === "") return false;
    if (c.purchase_type === "first") return true;
    if (c.purchase_type === "repeat") return false;
    return !(c.observaciones ?? "").includes("REPEAT");
  };

  const contactRows = conversions.filter(
    (c) => (c.contact_event_id ?? "") !== "",
  );
  const uniqueContacts = dedupeByUserPhone(contactRows).size;

  const leadRows = conversions.filter(
    (c) => (c.lead_event_id ?? "") !== "",
  );
  const uniqueLeads = dedupeByUserPhone(leadRows).size;
  const contactExternalKeys = new Set(
    contactRows
      .map((c) => ({ userId: c.user_id, ext: String(c.external_id ?? "").trim() }))
      .filter((x) => x.ext !== "")
      .map((x) => `${x.userId}::${x.ext}`),
  );
  const leadExternalKeys = new Set(
    leadRows
      .map((c) => ({ userId: c.user_id, ext: String(c.external_id ?? "").trim() }))
      .filter((x) => x.ext !== "")
      .map((x) => `${x.userId}::${x.ext}`),
  );
  const leadExternalKeysLinkedToContact = new Set(
    [...leadExternalKeys].filter((k) => contactExternalKeys.has(k)),
  );
  const uniqueLeadsLinkedToContact = leadExternalKeysLinkedToContact.size;

  const purchaseRows = conversions.filter(
    (c) => (c.purchase_event_id ?? "") !== "",
  );
  const firstPurchaseRows = purchaseRows.filter(isFirstPurchase);
  const repeatPurchaseRows = purchaseRows.filter(isRepeatPurchase);
  const phoneToFirstPurchase = dedupeByUserPhone(firstPurchaseRows);
  const firstLoadPurchasers = phoneToFirstPurchase.size;
  let firstLoadPurchasersLinkedToLead = 0;
  const firstExternalKeysLinkedToLead = new Set<string>();
  const firstExternalKeysAttributed = new Set<string>();
  let inferredLeadsFromContactPurchase = 0;
  for (const c of phoneToFirstPurchase.values()) {
    const ext = String(c.external_id ?? "").trim();
    if (!ext) continue;
    const key = `${c.user_id}::${ext}`;
    if (leadExternalKeysLinkedToContact.has(key)) {
      firstLoadPurchasersLinkedToLead++;
      firstExternalKeysLinkedToLead.add(key);
      firstExternalKeysAttributed.add(key);
    }
  }
  const uniqueLeadsLinkedToContactWithInferred = uniqueLeadsLinkedToContact + inferredLeadsFromContactPurchase;
  const firstLoadPurchasersAttributed = firstLoadPurchasersLinkedToLead + inferredLeadsFromContactPurchase;

  const totalPurchases = purchaseRows.length;
  const purchaseRepeat = dedupeByUserPhone(repeatPurchaseRows).size;
  const repeatExternalKeys = new Set(
    repeatPurchaseRows
      .map((c) => ({ userId: c.user_id, ext: String(c.external_id ?? "").trim() }))
      .filter((x) => x.ext !== "")
      .map((x) => `${x.userId}::${x.ext}`),
  );
  const repeatFromFirstInRange = [...repeatExternalKeys].filter((k) => firstExternalKeysLinkedToLead.has(k)).length;
  const repeatFromAttributedFirstInRange = [...repeatExternalKeys].filter((k) => firstExternalKeysAttributed.has(k)).length;
  const repeatEventsFromAttributedFirstInRange = repeatPurchaseRows.filter((c) => {
    const ext = String(c.external_id ?? "").trim();
    return ext !== "" && firstExternalKeysAttributed.has(`${c.user_id}::${ext}`);
  }).length;
  const firstPurchaseEventRevenue = firstPurchaseRows.reduce((sum, c) => sum + (Number(c.valor) || 0), 0);

  type AdJourney = {
    hasContact: boolean;
    hasLead: boolean;
    firstEvents: number;
    repeatEvents: number;
  };
  const adJourneys = new Map<string, AdJourney>();
  const getAdJourney = (key: string): AdJourney => {
    const current = adJourneys.get(key);
    if (current) return current;
    const created: AdJourney = { hasContact: false, hasLead: false, firstEvents: 0, repeatEvents: 0 };
    adJourneys.set(key, created);
    return created;
  };

  for (const row of contactRows) {
    getAdJourney(adJourneyKey(row, "contact")).hasContact = true;
  }
  for (const row of leadRows) {
    getAdJourney(adJourneyKey(row, "lead")).hasLead = true;
  }
  for (const row of firstPurchaseRows) {
    getAdJourney(adJourneyKey(row, "purchase")).firstEvents += 1;
  }
  for (const row of repeatPurchaseRows) {
    getAdJourney(adJourneyKey(row, "purchase")).repeatEvents += 1;
  }

  let adContactJourneys = 0;
  let adLeadJourneysLinkedToContact = 0;
  let adInferredLeadJourneys = 0;
  let adFirstPurchaseJourneysAttributed = 0;
  let adFirstPurchaseEventsAttributed = 0;
  let adRepeatJourneys = 0;
  let adRepeatEvents = 0;
  let adRepeatJourneysFromAttributedFirstInRange = 0;
  let adRepeatEventsFromAttributedFirstInRange = 0;

  for (const journey of adJourneys.values()) {
    if (journey.hasContact) adContactJourneys++;
    if (journey.hasContact && journey.hasLead) adLeadJourneysLinkedToContact++;
    // Keep compatibility counters at zero: a purchase never proves a message.
    const hasAttributedFirst = journey.hasContact && journey.hasLead && journey.firstEvents > 0;
    if (hasAttributedFirst) {
      adFirstPurchaseJourneysAttributed++;
      adFirstPurchaseEventsAttributed += journey.firstEvents;
      if (journey.repeatEvents > 0) {
        adRepeatJourneysFromAttributedFirstInRange++;
        adRepeatEventsFromAttributedFirstInRange += journey.repeatEvents;
      }
    }
    if (journey.repeatEvents > 0) adRepeatJourneys++;
    adRepeatEvents += journey.repeatEvents;
  }
  const adLeadJourneysLinkedToContactWithInferred = adLeadJourneysLinkedToContact + adInferredLeadJourneys;

  let firstLoadPlayers = 0;
  let repeatPlayers = 0;
  let premiumPlayers = 0;
  let totalRevenue = 0;
  let totalPurchaseCount = 0;

  for (const c of funnelContacts) {
    const stage = classifyContact(c, premiumThreshold);
    if (stage === "primera_carga") firstLoadPlayers++;
    else if (stage === "recurrente") repeatPlayers++;
    else if (stage === "premium") premiumPlayers++;
  }
  totalRevenue = purchaseRows.reduce((sum, c) => sum + (Number(c.valor) || 0), 0);
  totalPurchaseCount = purchaseRows.length;

  let firstPurchaseRevenue = 0;
  for (const c of phoneToFirstPurchase.values()) {
    firstPurchaseRevenue += c.valor;
  }

  const purchaseValues = conversions
    .filter((c) => (c.purchase_event_id ?? "") !== "")
    .map((c) => Number(c.valor))
    .filter((n) => Number.isFinite(n) && n > 0);

  const leadPurchaseHours = conversions
    .map((c) => {
      const leadT = Number(c.lead_event_time ?? 0);
      const purchaseT = Number(c.purchase_event_time ?? 0);
      if (leadT > 0 && purchaseT > 0 && purchaseT >= leadT) return (purchaseT - leadT) / 3600;
      return null;
    })
    .filter((v): v is number => v !== null);

  const now = new Date();
  const cutoff30 = new Date(now.getTime() - 30 * 86400000);
  const cutoff7 = new Date(now.getTime() - 7 * 86400000);
  const phoneMap = new Map<string, { firstPurchase: Date | null; recentCount: number }>();

  for (const c of allConversions) {
    if ((c.purchase_event_id ?? "") === "" || !c.created_at || !c.phone) continue;
    const d = new Date(c.created_at);
    const rec = phoneMap.get(c.phone) ?? { firstPurchase: null, recentCount: 0 };
    if (!rec.firstPurchase || d < rec.firstPurchase) rec.firstPurchase = d;
    if (d >= cutoff30) rec.recentCount++;
    phoneMap.set(c.phone, rec);
  }

  let activeRetention30d = 0;
  for (const rec of phoneMap.values()) {
    if (!rec.firstPurchase) continue;
    if (rec.recentCount >= 4 && rec.firstPurchase <= cutoff7) {
      activeRetention30d++;
    }
  }

  return {
    uniqueContacts,
    uniqueLeads,
    uniqueLeadsLinkedToContact,
    inferredLeadsFromContactPurchase,
    uniqueLeadsLinkedToContactWithInferred,
    firstLoadPurchasers,
    firstLoadPurchasersLinkedToLead,
    firstLoadPurchasersAttributed,
    totalPurchases,
    purchaseRepeat,
    repeatFromFirstInRange,
    repeatFromAttributedFirstInRange,
    repeatEventsFromAttributedFirstInRange,
    adContactJourneys,
    adLeadJourneysLinkedToContact,
    adInferredLeadJourneys,
    adLeadJourneysLinkedToContactWithInferred,
    adFirstPurchaseJourneysAttributed,
    adFirstPurchaseEvents: firstPurchaseRows.length,
    adFirstPurchaseEventsAttributed,
    adRepeatJourneys,
    adRepeatEvents,
    adRepeatJourneysFromAttributedFirstInRange,
    adRepeatEventsFromAttributedFirstInRange,
    firstLoadPlayers,
    repeatPlayers,
    premiumPlayers,
    totalRevenue,
    totalPurchaseCount,
    firstPurchaseRevenue,
    firstPurchaseEventRevenue,
    activeRetention30d,
    purchaseValues,
    leadPurchaseHours,
  };
}

export function computeStatsTruthMetrics({
  conversions,
  funnelContacts,
  allConversions,
  premiumThreshold,
}: {
  conversions: ConversionRow[];
  funnelContacts: FunnelContact[];
  allConversions: ConversionRow[];
  premiumThreshold: number;
}): StatsTruthMetrics {
  conversions = conversions.map(projectInternalConversion);
  allConversions = allConversions.map(projectInternalConversion);
  const core = computeCoreStats(conversions, funnelContacts, allConversions, premiumThreshold);
  const isRepeatPurchase = (c: ConversionRow): boolean => {
    if ((c.purchase_event_id ?? "") === "") return false;
    if (c.purchase_type === "repeat") return true;
    if (c.purchase_type === "first") return false;
    return (c.observaciones ?? "").includes("REPEAT");
  };
  const isFirstPurchase = (c: ConversionRow): boolean => {
    if ((c.purchase_event_id ?? "") === "") return false;
    if (c.purchase_type === "first") return true;
    if (c.purchase_type === "repeat") return false;
    return !(c.observaciones ?? "").includes("REPEAT");
  };
  const firstLoadPurchasers = core.firstLoadPurchasers;
  const totalPurchaseCount = core.totalPurchaseCount;
  const totalRevenue = core.totalRevenue;

  return {
    core,
    uniqueContacts: core.adContactJourneys,
    uniqueLeads: core.uniqueLeads,
    realLeadsLinkedToContact: core.adLeadJourneysLinkedToContact,
    inferredLeadsFromContactPurchase: core.adInferredLeadJourneys,
    uniqueLeadsLinkedToContact: core.adLeadJourneysLinkedToContact,
    firstLoadPurchasers,
    firstLoadPurchasersLinkedToLead: core.adFirstPurchaseJourneysAttributed,
    firstLoadPlayersAttributed: core.firstLoadPurchasersAttributed,
    totalPurchases: core.totalPurchases,
    primera: core.firstLoadPlayers,
    recurrente: core.repeatPlayers,
    premium: core.premiumPlayers,
    purchasers: firstLoadPurchasers,
    reachedRepeat: core.adRepeatJourneys,
    repeatPlayersReached: core.purchaseRepeat,
    purchaseFirstCount: conversions.filter(isFirstPurchase).length,
    purchaseRepeatCount: conversions.filter(isRepeatPurchase).length,
    repeatFromFirstInRange: core.adRepeatJourneysFromAttributedFirstInRange,
    repeatEventsFromFirstInRange: core.adRepeatEventsFromAttributedFirstInRange,
    repeatPlayersFromFirstInRange: core.repeatFromAttributedFirstInRange,
    totalRevenue,
    firstPurchaseRevenue: core.firstPurchaseEventRevenue,
    totalPurchaseCount,
    avgTicket: totalPurchaseCount > 0 ? totalRevenue / totalPurchaseCount : 0,
    avgLoadsPerPlayer: firstLoadPurchasers > 0 ? totalPurchaseCount / firstLoadPurchasers : 0,
  };
}

export function computeHomeOverviewStatsFromConversions({
  conversions,
  landingsCount,
  premiumThreshold,
  allConversions,
}: {
  conversions: ConversionRow[];
  landingsCount: number;
  premiumThreshold: number;
  allConversions?: ConversionRow[];
}): HomeOverviewStats {
  const cleanConversions = conversions.filter((row) => !String(row.test_event_code ?? "").trim());
  const cleanAllConversions = (allConversions ?? cleanConversions).filter((row) => !String(row.test_event_code ?? "").trim());
  const metaAdsConversions = cleanConversions.filter((row) => row.from_meta_ads === true);
  const metaAdsAllConversions = cleanAllConversions.filter((row) => row.from_meta_ads === true);
  const metaAdsFunnelContacts = buildFunnelContactsFromConversions(metaAdsConversions);
  const metaAdsCore = computeCoreStats(
    metaAdsConversions,
    metaAdsFunnelContacts,
    metaAdsAllConversions,
    premiumThreshold,
  );

  return {
    landingsCount,
    porcentajeCarga: metaAdsCore.adLeadJourneysLinkedToContact > 0
      ? (metaAdsCore.adFirstPurchaseJourneysAttributed / metaAdsCore.adLeadJourneysLinkedToContact) * 100
      : 0,
    cargaPromedio: metaAdsCore.totalPurchaseCount > 0 ? metaAdsCore.totalRevenue / metaAdsCore.totalPurchaseCount : 0,
    totalCargado: metaAdsCore.totalRevenue,
    premium: metaAdsCore.premiumPlayers,
    retencionActiva30d: metaAdsCore.activeRetention30d,
  };
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
