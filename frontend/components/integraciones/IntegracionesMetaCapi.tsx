"use client";

import { MetaPurchaseDeliveryHistory } from "./MetaPurchaseDeliveryHistory";
import { PixelConnectionActions } from "./PixelConnectionActions";
import { TrashIcon } from "@/components/ui/TrashIcon";
import { useActionMessage, ActionNotice, useActionResult } from "@/components/ui/ActionNotice";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabaseClient";
import {
  deletePixelConfig,
  fetchConversionsConfig,
  fetchPixelConfigs,
  fetchPixelLandingUsage,
  type ConversionsConfig,
  type PixelConfig,
  type PixelLandingUsage,
  upsertConversionsConfig,
  upsertPixelConfig,
} from "@/lib/conversionsDb";
import {
  fetchKommoClientConfig,
  type KommoClientConfig,
  upsertKommoClientConfig,
} from "@/lib/kommoDb";
import {
  fetchChatraceClientConfig,
  type ChatraceClientConfig,
  upsertChatraceClientConfig,
} from "@/lib/chatraceDb";
import {
  fetchGerencias,
  fetchGerenciasForAdmin,
  type LandingGerenciaAssignment,
} from "@/lib/gerencias/gerenciasDb";
import type { PhoneKind } from "@/lib/landing/types";
import type { Gerencia } from "@/lib/gerencias/types";
import { META_CURRENCY_OPTIONS } from "@/lib/currency";
import { DashboardSkeleton } from "@/components/ui/DashboardSkeleton";
import { ModalShell, PageHeader } from "@/components/ui/PanelPrimitives";
import { useAppConfirm } from "@/components/ui/AppConfirmDialog";
import CustomSelect from "@/components/ui/CustomSelect";
import ModalPortal from "@/components/ui/ModalPortal";
import { useClientModulePermissions } from "@/components/clients/ClientModulePermissions";
import { canViewClientIntegration } from "@/lib/clientModules";
import { IntegrationMenu } from "./IntegrationMenu";
import { useCurrencyScope } from "@/components/currency/CurrencyScope";
import { WorkspaceCapiControl } from "./WorkspaceCapiControl";
import {
  assignableWhatsappMetaEvents,
  toWhatsappMetaAssignments,
  toWhatsappMetaMapping,
  whatsappMilestones,
  type WhatsappMetaAssignments,
  type WhatsappMetaMapping,
} from "@/lib/whatsappMetaMilestones";

const PHONE_KIND_OPTIONS: Array<{ value: PhoneKind; label: string }> = [
  { value: "carga", label: "Carga" },
  { value: "assistant", label: "Asistente" },
  { value: "ads", label: "Ads" },
  { value: "mkt", label: "Mkt" },
];

const DEFAULT_PURCHASE_TIME_ZONE = "America/Argentina/Buenos_Aires";
const PURCHASE_TIME_ZONES = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [
  "America/Asuncion", "America/Bogota", "America/La_Paz", "America/Lima",
  "America/Mexico_City", "America/Montevideo", "America/Santiago", "America/Sao_Paulo",
])];

const CHATRACE_TEMPLATE_URL = "https://chatrace.com/store/template?id=154796&key=elKSlGmNFCeIZbYwvr7z7z";
const CHATRACE_INTERMEDIARY_URL = "https://chatraceinbox.mkt.panelbotadmin.com/api/intermediario-chatrace";
const KOMMO_INTERMEDIARY_BASE_URL = "https://kommoinbox.mkt.panelbotadmin.com";
const CHATRACE_CUSTOM_FIELDS = [
  "email_detected",
  "ctwa_clid",
  "event_id",
  "event_time",
  "external_id",
  "phone_detected",
  "promo_code",
  "telefono_asignado",
  "timestamp",
  "whatsapp_link",
];
const CHATRACE_CONSTRUCTOR_BODY = `{
  "event_name": "Contact",
  "meta_pixel_id": "",
  "event_id": "{{event_id}}",
  "external_id": "{{external_id}}",
  "email": "{{email_detected}}",
  "phone": "{{phone_detected}}",
  "test_event_code": "",
  "telefono_asignado": "{{telefono_asignado}}",
  "promo_code": "{{promo_code}}",
  "ctwa_clid": "{{ctwa_clid}}",
  "source_platform": "chatrace",
  "device_type": "mobile",
  "timestamp": "{{timestamp}}",
  "event_time": "{{event_time}}"
}`;

type PixelEditDraft = {
  id: string;
  pixel_id: string;
  meta_access_token: string;
  comment: string;
  meta_currency: string;
  meta_api_version: string;
  send_contact_capi: boolean;
  send_lead_capi: boolean;
  send_complete_registration_capi: boolean;
  meta_ads_only_capi: boolean;
  send_atrio_view_content?: boolean;
  send_atrio_initiate_checkout?: boolean;
  send_whatsapp_view_content?: boolean;
  whatsapp_username_meta_event?: "off" | "CompleteRegistration" | "InitiateCheckout";
  whatsapp_milestone_meta_events?: WhatsappMetaMapping | null;
  whatsapp_event_assignments?: WhatsappMetaAssignments;
  send_purchase_capi: boolean;
  include_purchase_type_capi: boolean;
  send_first_purchase_capi: boolean;
  send_repeat_purchase_capi: boolean;
  repeat_purchase_capi_window_days: number | null;
  repeat_purchase_capi_calendar_timezone: string | null;
  purchase_capi_min_amount_enabled: boolean;
  purchase_capi_min_amount: string;
  send_geo_capi: boolean;
  geo_use_ipapi: boolean;
  geo_fill_only_when_missing: boolean;
  is_default: boolean;
};

function getWhatsappEventAssignments(draft: PixelEditDraft): WhatsappMetaAssignments {
  return draft.whatsapp_event_assignments ?? toWhatsappMetaAssignments(draft.whatsapp_milestone_meta_events ?? {
    first_message: draft.send_lead_capi ? "Lead" : "off",
    username_requested: "off",
    username_sent: draft.whatsapp_username_meta_event ?? "off",
  });
}

type ActiveIntegration = "menu" | "meta" | "constructor" | "kommo" | "chatrace";

const PIXEL_SETTINGS_TABS = [
  { key: "general", label: "General" },
  { key: "events", label: "Eventos" },
  { key: "purchase", label: "Purchase" },
  { key: "location", label: "Ubicación" },
] as const;
type PixelSettingsTab = (typeof PIXEL_SETTINGS_TABS)[number]["key"];

function resolveIntegrationSection(section: string | null): ActiveIntegration | null {
  switch ((section ?? "").toLowerCase()) {
    case "meta":
      return "meta";
    case "endpoint":
    case "constructor":
      return "constructor";
    case "kommo":
      return "kommo";
    case "chatrace":
      return "chatrace";
    default:
      return null;
  }
}

function ConstructorEndpointLogo() {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sky-50 text-sky-600">
      <svg viewBox="0 0 32 32" aria-hidden="true" className="h-6 w-6">
        <path
          d="M7 10.5C7 8.6 8.6 7 10.5 7h11C23.4 7 25 8.6 25 10.5v11c0 1.9-1.6 3.5-3.5 3.5h-11C8.6 25 7 23.4 7 21.5v-11Z"
          fill="currentColor"
          opacity="0.14"
        />
        <path
          d="M10.5 12.25h11M10.5 16h11M10.5 19.75h6.5"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="2.2"
        />
        <path
          d="M21.25 18.25 24 21l-2.75 2.75M18.75 18.25 16 21l2.75 2.75"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
      </svg>
    </span>
  );
}

function HelpTooltip({ label, text }: { label: string; text: string }) {
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0, above: false });

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!buttonRef.current?.contains(event.target as Node) && !tipRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", closeOnScroll, true);
    window.addEventListener("resize", closeOnScroll);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", closeOnScroll, true);
      window.removeEventListener("resize", closeOnScroll);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Ayuda: ${label}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => {
          if (!open && buttonRef.current) {
            const rect = buttonRef.current.getBoundingClientRect();
            setPosition({
              top: rect.top > 180 ? rect.top - 8 : rect.bottom + 8,
              left: Math.max(12, Math.min(rect.left, window.innerWidth - 308)),
              above: rect.top > 180,
            });
          }
          setOpen((value) => !value);
        }}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-[11px] font-semibold text-zinc-400 transition hover:border-cyan-500 hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400"
      >
        ?
      </button>
      {open && createPortal(
        <div
          id={tooltipId}
          ref={tipRef}
          role="tooltip"
          style={{ top: position.top, left: position.left, transform: position.above ? "translateY(-100%)" : undefined }}
          className="fixed z-[100] w-[min(296px,calc(100vw-24px))] rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-xs leading-relaxed text-zinc-100 shadow-2xl"
        >
          {text}
        </div>,
        document.body,
      )}
    </>
  );
}

function SettingsSwitch({
  checked,
  label,
  help,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  help?: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-b border-zinc-800/60 py-2 last:border-b-0">
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
          <span>{label}</span>
          {help ? <HelpTooltip label={label} text={help} /> : null}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        onClick={onChange}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition disabled:opacity-60 ${
          checked
            ? "border-emerald-500/60 bg-emerald-500/30"
            : "border-zinc-700 bg-zinc-800"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
            checked ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

function parsePurchaseMinimumAmount(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d{1,18}(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export default function IntegracionesMetaCapi() {
  const { currencyScope } = useCurrencyScope();
  const modulePermissions = useClientModulePermissions();
  const confirmAction = useAppConfirm();
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [clientName, setClientName] = useState("");
  const [config, setConfig] = useState<ConversionsConfig | null>(null);
  const [pixelConfigs, setPixelConfigs] = useState<PixelConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [blockedPixel, setBlockedPixel] = useState<{ id: string; landings: PixelLandingUsage[] } | null>(null);
  const closeBlockedPixel = useCallback(() => setBlockedPixel(null), []);
  const [saveMsg, setSaveMsg, saveMsgNoticeKey, saveMsgTone] = useActionResult();

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickPixelId, setQuickPixelId] = useState("");
  const [quickToken, setQuickToken] = useState("");
  const [quickComment, setQuickComment] = useState("");
  const [quickCurrency, setQuickCurrency] = useState("ARS");
  const [quickErr, setQuickErr, quickErrNoticeKey] = useActionMessage<string | null>(null);
  const [credentialRevision, setCredentialRevision] = useState(0);
  const resetConnectionTest = () => setCredentialRevision(revision => revision + 1);

  const [editOpen, setEditOpen] = useState(false);
  const [draft, setDraft] = useState<PixelEditDraft | null>(null);
  const originalPixel = draft && pixelConfigs.find(pixel => pixel.id === draft.id);
  const [editSensitiveFields, setEditSensitiveFields] = useState(false);
  const [editTab, setEditTab] = useState<PixelSettingsTab>("general");
  const pixelSettingsId = useId();
  const editBodyRef = useRef<HTMLDivElement>(null);
  const purchaseSelectionInvalid = Boolean(draft?.send_purchase_capi && draft.include_purchase_type_capi && !draft.send_first_purchase_capi && !draft.send_repeat_purchase_capi);
  const whatsappEventAssignments = draft ? getWhatsappEventAssignments(draft) : {};
  const whatsappMappingInvalid = draft?.whatsapp_event_assignments !== undefined && toWhatsappMetaMapping(whatsappEventAssignments) === null;

  function selectEditTab(tab: PixelSettingsTab) {
    setEditTab(tab);
    editBodyRef.current?.scrollTo({ top: 0 });
  }
  const [selectedIntegration, setActiveIntegration] = useState<ActiveIntegration>("menu");
  const activeIntegration = canViewClientIntegration(selectedIntegration, modulePermissions) ? selectedIntegration : "menu";
  const [constructorCopyMsg, setConstructorCopyMsg, constructorCopyMsgNoticeKey] = useActionMessage<string | null>(null);
  const [kommoConfig, setKommoConfig] = useState<KommoClientConfig | null>(null);
  const [kommoBaseUrl, setKommoBaseUrl] = useState("");
  const [kommoToken, setKommoToken] = useState("");
  const [kommoActive, setKommoActive] = useState(true);
  const [kommoSaving, setKommoSaving] = useState(false);
  const [kommoMsg, setKommoMsg, kommoMsgNoticeKey, kommoMsgTone] = useActionResult();
  const [editKommoUrl, setEditKommoUrl] = useState(false);
  const [editKommoToken, setEditKommoToken] = useState(false);
  const [chatraceConfig, setChatraceConfig] = useState<ChatraceClientConfig | null>(null);
  const [chatracePixelId, setChatracePixelId] = useState("");
  const [chatraceActive, setChatraceActive] = useState(true);
  const [chatraceSendMetaCapiEvents, setChatraceSendMetaCapiEvents] = useState(true);
  const [chatraceSendBusinessMessagingPurchase, setChatraceSendBusinessMessagingPurchase] = useState(false);
  const [chatraceWabaId, setChatraceWabaId] = useState("");
  const [chatraceMessagingDatasetId, setChatraceMessagingDatasetId] = useState("");
  const [chatraceMessagingAccessToken, setChatraceMessagingAccessToken] = useState("");
  const [chatraceSaving, setChatraceSaving] = useState(false);
  const [chatraceMsg, setChatraceMsg, chatraceMsgNoticeKey, chatraceMsgTone] = useActionResult();
  const [chatraceGerencias, setChatraceGerencias] = useState<Gerencia[]>([]);
  const [chatraceAssignments, setChatraceAssignments] = useState<LandingGerenciaAssignment[]>([]);
  const [chatraceGerenciaSelectionMode, setChatraceGerenciaSelectionMode] = useState<"weighted_random" | "fair">("weighted_random");
  const [chatraceGerenciaFairCriterion, setChatraceGerenciaFairCriterion] = useState<"usage_count" | "messages_received">("usage_count");
  const [chatraceIdOpen, setChatraceIdOpen] = useState(true);
  const [chatraceTrackingOpen, setChatraceTrackingOpen] = useState(true);
  const [chatraceRedirectOpen, setChatraceRedirectOpen] = useState(true);
  const [chatraceDetailsOpen, setChatraceDetailsOpen] = useState(false);
  const [chatraceCopyMsg, setChatraceCopyMsg, chatraceCopyMsgNoticeKey] = useActionMessage<string | null>(null);

  const endpointBase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const endpointUrl = useMemo(
    () =>
      clientName
        ? `${endpointBase}/functions/v1/conversions?name=${encodeURIComponent(clientName)}`
        : "",
    [clientName, endpointBase],
  );
  const kommoWebhookUrl = useMemo(
    () =>
      clientName
        ? `${KOMMO_INTERMEDIARY_BASE_URL}/api/kommo/webhook?name=${encodeURIComponent(clientName)}`
        : "",
    [clientName],
  );
  const landingPhoneUrl = useMemo(
    () =>
      clientName
        ? `${endpointBase}/functions/v1/landing-phone?name=${encodeURIComponent(clientName)}`
        : "",
    [clientName, endpointBase],
  );
  const chatraceLandingPhoneUrl = useMemo(
    () =>
      clientName
        ? `${endpointBase}/functions/v1/landing-phone?name=${encodeURIComponent(clientName)}&source=chatrace`
        : "",
    [clientName, endpointBase],
  );
  const chatraceIntermediaryBody = useMemo(
    () => `{
  "name": "${clientName || "<cliente>"}",
  "prefix": "${clientName || "<prefijo>"}",
  "email": "{{email}}",
  "phone": "{{phone}}"
}`,
    [clientName],
  );

  const loadAll = useCallback(async (uid: string) => {
    const { data: p } = await supabase
      .from("profiles")
      .select("nombre, role")
      .eq("id", uid)
      .maybeSingle();
    const adminView = String(p?.role ?? "") === "admin";
    const [cfg, pixels, kommo, gers] = await Promise.all([
      fetchConversionsConfig(uid),
      fetchPixelConfigs(uid),
      modulePermissions.show_kommo ? fetchKommoClientConfig(uid) : null,
      modulePermissions.show_chatrace ? (adminView ? fetchGerenciasForAdmin(uid) : fetchGerencias(uid)) : [],
    ]);
    setConfig(cfg);
    setPixelConfigs(pixels);
    setKommoConfig(kommo);
    setKommoBaseUrl(kommo?.kommo_api_base_url ?? "");
    setKommoToken(kommo?.kommo_access_token ?? "");
    setKommoActive(kommo?.active ?? true);
    setEditKommoUrl(!kommo);
    setEditKommoToken(!kommo);
    const chatrace = modulePermissions.show_chatrace ? await fetchChatraceClientConfig(uid) : null;
    setChatraceConfig(chatrace);
    setChatracePixelId(chatrace?.meta_pixel_id ?? "");
    setChatraceActive(chatrace?.active ?? true);
    setChatraceSendMetaCapiEvents(chatrace?.send_meta_capi_events ?? true);
    setChatraceSendBusinessMessagingPurchase(chatrace?.send_business_messaging_purchase_capi ?? false);
    setChatraceWabaId(chatrace?.whatsapp_business_account_id ?? "");
    setChatraceMessagingDatasetId(chatrace?.meta_messaging_dataset_id ?? "");
    setChatraceMessagingAccessToken(chatrace?.meta_messaging_access_token ?? "");
    setChatraceGerenciaSelectionMode(chatrace?.gerencia_selection_mode ?? "weighted_random");
    setChatraceGerenciaFairCriterion(chatrace?.gerencia_fair_criterion ?? "usage_count");
    setChatraceGerencias(gers);
    const { data: chatraceAsg } = modulePermissions.show_chatrace ? await supabase
      .from("chatrace_gerencias")
      .select("gerencia_id, weight, phone_mode, phone_kind, interval_start_hour, interval_end_hour")
      .eq("user_id", uid) : { data: [] };
    setChatraceAssignments(
      (chatraceAsg ?? []).map((r) => ({
        gerencia_id: r.gerencia_id,
        weight: Number(r.weight) || 0,
        phoneMode: (r.phone_mode as "random" | "fair") ?? "random",
        phoneKind: (r.phone_kind as PhoneKind) ?? "carga",
        intervalStartHour: r.interval_start_hour ?? null,
        intervalEndHour: r.interval_end_hour ?? null,
      })),
    );
    setClientName(String(p?.nombre ?? ""));
    setIsAdmin(adminView);
  }, [modulePermissions.show_kommo, modulePermissions.show_chatrace]);

  const maskToken = useCallback((value: string) => {
    const v = String(value ?? "");
    if (!v) return "-";
    if (v.length <= 12) return `${v.slice(0, 4)}...`;
    return `${v.slice(0, 6)}...${v.slice(-6)}`;
  }, []);

  const validateKommoInput = useCallback((): string | null => {
    const name = clientName.trim();
    if (!name || !/^[a-z0-9-]+$/.test(name)) {
      return "Name de cliente inválido.";
    }
    if (!/^https:\/\/[a-zA-Z0-9.-]+(?:\/.*)?$/.test(kommoBaseUrl.trim())) {
      return "URL base de Kommo inválida (debe iniciar con https://).";
    }
    if (!kommoToken.trim()) {
      return "Token de Kommo requerido.";
    }
    return null;
  }, [clientName, kommoBaseUrl, kommoToken]);

  const syncKommoRemote = useCallback(async (payload: {
    name: string;
    kommo_api_base_url: string;
    kommo_access_token: string;
    active: boolean;
  }): Promise<{ ok: boolean; detail?: string }> => {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token ?? "";
    if (!accessToken) return { ok: false, detail: "Sesión inválida para sincronizar." };

    const res = await fetch("/api/integrations/kommo/sync", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, detail: text || `HTTP ${res.status}` };
    return { ok: true };
  }, []);

  const handleKommoSave = useCallback(async () => {
    if (!userId) return;
    setKommoMsg(null);
    const validationErr = validateKommoInput();
    if (validationErr) {
      setKommoMsg(validationErr);
      return;
    }
    const payload = {
      name: clientName.trim(),
      kommo_api_base_url: kommoBaseUrl.trim(),
      kommo_access_token: kommoToken.trim(),
      active: kommoActive,
    };

    setKommoSaving(true);
    try {
      await upsertKommoClientConfig({
        user_id: userId,
        ...payload,
        sync_status: "pending",
        sync_error: null,
      });

      const sync = await syncKommoRemote(payload);
      if (sync.ok) {
        await upsertKommoClientConfig({
          user_id: userId,
          ...payload,
          sync_status: "synced",
          sync_error: null,
          last_synced_at: new Date().toISOString(),
        });
        setKommoMsg("Configuración de Kommo guardada y sincronizada.", "success");
        setEditKommoUrl(false);
        setEditKommoToken(false);
      } else {
        await upsertKommoClientConfig({
          user_id: userId,
          ...payload,
          sync_status: "error",
          sync_error: (sync.detail ?? "").slice(0, 500),
        });
        setKommoMsg("Guardado local OK. Falló sincronización con Intermediario. Reintenta manualmente.");
        setEditKommoUrl(false);
        setEditKommoToken(false);
      }

      await loadAll(userId);
    } catch (e) {
      setKommoMsg(e instanceof Error ? e.message : "Error al guardar Kommo.");
    } finally {
      setKommoSaving(false);
    }
  }, [userId, clientName, kommoBaseUrl, kommoToken, kommoActive, validateKommoInput, syncKommoRemote, loadAll, setKommoMsg]);

  const handleChatraceSave = useCallback(async () => {
    if (!userId) return;
    setChatraceMsg(null);
    if (!clientName.trim() || !/^[a-z0-9-]+$/.test(clientName.trim())) {
      setChatraceMsg("Name de cliente inválido.");
      return;
    }
    if (!chatracePixelId.trim()) {
      setChatraceMsg("Pixel ID requerido.");
      return;
    }
    if (!endpointUrl) {
      setChatraceMsg("No se pudo resolver URL Post.");
      return;
    }
    if (chatraceSendBusinessMessagingPurchase) {
      if (!/^\d+$/.test(chatraceWabaId.trim())) {
        setChatraceMsg("WhatsApp Business Account ID inválido.");
        return;
      }
      if (!/^\d+$/.test(chatraceMessagingDatasetId.trim())) {
        setChatraceMsg("Dataset ID de mensajería inválido.");
        return;
      }
      if (!chatraceMessagingAccessToken.trim()) {
        setChatraceMsg("Token de Meta para Business Messaging requerido.");
        return;
      }
    }

    setChatraceSaving(true);
    try {
      await upsertChatraceClientConfig({
        user_id: userId,
        name: clientName.trim(),
        meta_pixel_id: chatracePixelId.trim(),
        post_url: endpointUrl,
        landing_tag: "",
        send_contact_pixel: false,
        send_meta_capi_events: chatraceSendMetaCapiEvents,
        send_business_messaging_purchase_capi: chatraceSendBusinessMessagingPurchase,
        whatsapp_business_account_id: chatraceWabaId.trim(),
        meta_messaging_dataset_id: chatraceMessagingDatasetId.trim(),
        meta_messaging_access_token: chatraceMessagingAccessToken.trim(),
        gerencia_selection_mode: chatraceGerenciaSelectionMode,
        gerencia_fair_criterion: chatraceGerenciaFairCriterion,
        active: chatraceActive,
      });
      await supabase.from("chatrace_gerencias").delete().eq("user_id", userId);
      if (chatraceAssignments.length > 0) {
        const rows = chatraceAssignments.map((a) => ({
          user_id: userId,
          gerencia_id: a.gerencia_id,
          weight: a.weight,
          phone_mode: a.phoneMode,
          phone_kind: a.phoneKind,
          interval_start_hour: a.intervalStartHour,
          interval_end_hour: a.intervalEndHour,
        }));
        const { error: asgErr } = await supabase.from("chatrace_gerencias").insert(rows);
        if (asgErr) throw asgErr;
      }
      setChatraceMsg("Configuración de Chatrace guardada.", "success");
      await loadAll(userId);
    } catch (e) {
      setChatraceMsg(e instanceof Error ? e.message : "Error al guardar Chatrace.");
    } finally {
      setChatraceSaving(false);
    }
  }, [
    userId,
    clientName,
    chatracePixelId,
    endpointUrl,
    chatraceConfig,
    chatraceActive,
    chatraceSendMetaCapiEvents,
    chatraceSendBusinessMessagingPurchase,
    chatraceWabaId,
    chatraceMessagingDatasetId,
    chatraceMessagingAccessToken,
    chatraceGerenciaSelectionMode,
    chatraceGerenciaFairCriterion,
    chatraceAssignments,
    loadAll,
    setChatraceMsg,
  ]);

  const handleKommoRetrySync = useCallback(async () => {
    if (!userId) return;
    const validationErr = validateKommoInput();
    if (validationErr) {
      setKommoMsg(validationErr);
      return;
    }
    setKommoSaving(true);
    setKommoMsg(null);
    try {
      const payload = {
        name: clientName.trim(),
        kommo_api_base_url: kommoBaseUrl.trim(),
        kommo_access_token: kommoToken.trim(),
        active: kommoActive,
      };
      const sync = await syncKommoRemote(payload);
      if (sync.ok) {
        await upsertKommoClientConfig({
          user_id: userId,
          ...payload,
          sync_status: "synced",
          sync_error: null,
          last_synced_at: new Date().toISOString(),
        });
        setKommoMsg("Sincronización Kommo OK.", "success");
      } else {
        await upsertKommoClientConfig({
          user_id: userId,
          ...payload,
          sync_status: "error",
          sync_error: (sync.detail ?? "").slice(0, 500),
        });
        setKommoMsg("Sigue fallando la sincronización con Intermediario.");
      }
      await loadAll(userId);
    } catch (e) {
      setKommoMsg(e instanceof Error ? e.message : "Error al reintentar.");
    } finally {
      setKommoSaving(false);
    }
  }, [userId, clientName, kommoBaseUrl, kommoToken, kommoActive, validateKommoInput, syncKommoRemote, loadAll, setKommoMsg]);

  const handleCopyConstructorEndpoint = useCallback(async () => {
    if (!endpointUrl) return;
    try {
      await navigator.clipboard.writeText(endpointUrl);
      setConstructorCopyMsg("Endpoint copiado.");
    } catch {
      setConstructorCopyMsg("No se pudo copiar. Selecciona y copia el endpoint manualmente.");
    }
  }, [endpointUrl, setConstructorCopyMsg]);

  const handleCopyChatraceText = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setChatraceCopyMsg(`${label} copiado.`);

    } catch {
      setChatraceCopyMsg("No se pudo copiar. Selecciona y copia manualmente.");
    }
  }, [setChatraceCopyMsg]);

  useEffect(() => {
    const section = resolveIntegrationSection(new URLSearchParams(window.location.search).get("section"));
    if (section) setActiveIntegration(section);
  }, []);

  useEffect(() => {
    if (!canViewClientIntegration(selectedIntegration, modulePermissions)) setActiveIntegration("menu");
  }, [selectedIntegration, modulePermissions]);

  useEffect(() => {
    const run = async () => {
      try {
        const { data } = await supabase.auth.getUser();
        const uid = data.user?.id ?? null;
        setUserId(uid);
        if (!uid) return;
        await loadAll(uid);
      } catch (e) {
        setSaveMsg(e instanceof Error ? e.message : "Error al cargar");
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, [loadAll, setSaveMsg]);

  const openQuickModal = useCallback(() => {
    setQuickPixelId("");
    setQuickToken("");
    setQuickComment("");
    setQuickCurrency(config?.meta_currency ?? "ARS");
    setQuickErr(null);
    setQuickOpen(true);
  }, [config, setQuickErr]);

  const handleQuickSave = useCallback(async () => {
    if (!userId || !config) return;
    const pixel = quickPixelId.replace(/\D/g, "").trim();
    const token = quickToken.trim();
    if (!pixel) return setQuickErr("Pixel ID es obligatorio.");
    if (!token) return setQuickErr("Token es obligatorio.");
    setSaving(true);
    setSaveMsg(null);
    setQuickErr(null);
    try {
      const hasAny = pixelConfigs.length > 0;
      const apiVersionToSave = (config.meta_api_version || "v26.0").trim() || "v26.0";
      await upsertPixelConfig({
        user_id: userId,
        pixel_id: pixel,
        meta_access_token: token,
        comment: quickComment,
        meta_currency: quickCurrency || "ARS",
        meta_api_version: apiVersionToSave,
        send_contact_capi: false,
        send_lead_capi: true,
        send_complete_registration_capi: false,
        meta_ads_only_capi: true,
        send_purchase_capi: true,
        include_purchase_type_capi: true,
        send_first_purchase_capi: true,
        send_repeat_purchase_capi: true,
        send_geo_capi: true,
        geo_use_ipapi: true,
        geo_fill_only_when_missing: false,
        is_default: !hasAny,
      });

      if (!hasAny) {
        const next = {
          ...config,
          user_id: userId,
          pixel_id: pixel,
          meta_access_token: token,
          meta_currency: quickCurrency || "ARS",
        };
        await upsertConversionsConfig(next);
        setConfig(next);
      }

      await loadAll(userId);
      setQuickOpen(false);
      setSaveMsg("Pixel guardado.", "success");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Error al guardar";
      setQuickErr(msg);
      setSaveMsg(msg);
    } finally {
      setSaving(false);
    }
  }, [userId, config, quickPixelId, quickToken, quickComment, quickCurrency, pixelConfigs.length, loadAll, setQuickErr, setSaveMsg]);

  const handleEdit = useCallback((px: PixelConfig) => {
    setDraft({
      id: px.id,
      pixel_id: px.pixel_id,
      meta_access_token: px.meta_access_token,
      comment: px.comment ?? "",
      meta_currency: px.meta_currency || "ARS",
      meta_api_version: px.meta_api_version || "v26.0",
      send_contact_capi: !!px.send_contact_capi,
      send_lead_capi: px.send_lead_capi !== false,
      send_complete_registration_capi: px.send_complete_registration_capi === true,
      meta_ads_only_capi: px.meta_ads_only_capi === true,
      send_atrio_view_content: px.send_atrio_view_content === true,
      send_atrio_initiate_checkout: px.send_atrio_initiate_checkout === true,
      send_whatsapp_view_content: px.send_whatsapp_view_content === true,
      whatsapp_username_meta_event: px.whatsapp_username_meta_event ?? "off",
      whatsapp_milestone_meta_events: px.whatsapp_milestone_meta_events ?? null,
      send_purchase_capi: px.send_purchase_capi !== false,
      include_purchase_type_capi: px.include_purchase_type_capi !== false,
      send_first_purchase_capi: px.send_first_purchase_capi !== false,
      send_repeat_purchase_capi: px.send_repeat_purchase_capi !== false,
      repeat_purchase_capi_window_days: px.repeat_purchase_capi_window_days,
      repeat_purchase_capi_calendar_timezone: px.repeat_purchase_capi_calendar_timezone,
      purchase_capi_min_amount_enabled: px.purchase_capi_min_amount_enabled,
      purchase_capi_min_amount: String(px.purchase_capi_min_amount),
      send_geo_capi: px.send_geo_capi !== false,
      geo_use_ipapi: !!px.geo_use_ipapi,
      geo_fill_only_when_missing: !!px.geo_fill_only_when_missing,
      is_default: !!px.is_default,
    });
    setEditSensitiveFields(false);
    setEditTab("general");
    setEditOpen(true);
  }, []);

  const handleEditSave = useCallback(async () => {
    if (!userId || !draft || !config) return;
    const pixel = draft.pixel_id.replace(/\D/g, "").trim();
    const token = draft.meta_access_token.trim();
    if (!pixel || !token) return setSaveMsg("Pixel y token son obligatorios.");
    const assignments = draft.whatsapp_event_assignments;
    const whatsappMapping = assignments ? toWhatsappMetaMapping(assignments) : draft.whatsapp_milestone_meta_events;
    if (assignments && whatsappMapping === null) {
      return setSaveMsg("Elegí un hito distinto para cada evento de WhatsApp activo.");
    }
    if (
      draft.send_purchase_capi &&
      draft.include_purchase_type_capi &&
      !draft.send_first_purchase_capi &&
      !draft.send_repeat_purchase_capi
    ) {
      return setSaveMsg("Elegí First Purchase, Repeat Purchase o ambas. Para no enviar compras, apagá Purchase.");
    }
    const minimumAmount = parsePurchaseMinimumAmount(draft.purchase_capi_min_amount);
    if (minimumAmount === null) {
      return setSaveMsg(`Ingresá un monto mínimo válido para ${draft.meta_currency}, positivo o cero, con hasta 2 decimales.`);
    }
    setSaving(true);
    setSaveMsg(null);
    try {
      const persistedCurrent = pixelConfigs.find((px) => px.id === draft.id);
      const apiVersionToSave = isAdmin
        ? ((draft.meta_api_version || "v26.0").trim() || "v26.0")
        : (persistedCurrent?.meta_api_version || "v26.0");

      await upsertPixelConfig({
        user_id: userId,
        pixel_id: pixel,
        meta_access_token: token,
        comment: draft.comment,
        meta_currency: draft.meta_currency || "ARS",
        meta_api_version: apiVersionToSave,
        send_contact_capi: !!draft.send_contact_capi,
        send_lead_capi: !!draft.send_lead_capi,
        send_complete_registration_capi: !!draft.send_complete_registration_capi,
        meta_ads_only_capi: !!draft.meta_ads_only_capi,
        send_atrio_view_content: draft.send_atrio_view_content === true,
        send_atrio_initiate_checkout: draft.send_atrio_initiate_checkout === true,
        send_whatsapp_view_content: draft.send_whatsapp_view_content === true,
        whatsapp_username_meta_event: draft.whatsapp_username_meta_event ?? "off",
        whatsapp_milestone_meta_events: whatsappMapping,
        send_purchase_capi: !!draft.send_purchase_capi,
        include_purchase_type_capi: !!draft.include_purchase_type_capi,
        send_first_purchase_capi: !!draft.send_first_purchase_capi,
        send_repeat_purchase_capi: !!draft.send_repeat_purchase_capi,
        repeat_purchase_capi_window_days: draft.repeat_purchase_capi_window_days,
        repeat_purchase_capi_calendar_timezone: draft.repeat_purchase_capi_calendar_timezone,
        purchase_capi_min_amount_enabled: draft.purchase_capi_min_amount_enabled,
        purchase_capi_min_amount: minimumAmount,
        send_geo_capi: !!draft.send_geo_capi,
        geo_use_ipapi: !!draft.geo_use_ipapi,
        geo_fill_only_when_missing: !!draft.geo_fill_only_when_missing,
        is_default: !!draft.is_default,
      });

      if (draft.is_default) {
        const next = {
          ...config,
          user_id: userId,
          pixel_id: pixel,
          meta_access_token: token,
          meta_currency: draft.meta_currency || "ARS",
          meta_api_version: apiVersionToSave,
          send_contact_capi: !!draft.send_contact_capi,
          send_lead_capi: !!draft.send_lead_capi,
          send_complete_registration_capi: !!draft.send_complete_registration_capi,
          meta_ads_only_capi: !!draft.meta_ads_only_capi,
          send_purchase_capi: !!draft.send_purchase_capi,
          include_purchase_type_capi: !!draft.include_purchase_type_capi,
          send_first_purchase_capi: !!draft.send_first_purchase_capi,
          send_repeat_purchase_capi: !!draft.send_repeat_purchase_capi,
          send_geo_capi: !!draft.send_geo_capi,
          geo_use_ipapi: !!draft.geo_use_ipapi,
          geo_fill_only_when_missing: !!draft.geo_fill_only_when_missing,
        };
        await upsertConversionsConfig(next);
        setConfig(next);
      }

      await loadAll(userId);
      setEditOpen(false);
      setDraft(null);
      setEditSensitiveFields(false);
      setSaveMsg("Pixel actualizado.", "success");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Error al actualizar");
    } finally {
      setSaving(false);
    }
  }, [userId, draft, config, loadAll, isAdmin, pixelConfigs, setSaveMsg]);

  const handleSetDefault = useCallback(async (px: PixelConfig) => {
    if (!userId || !config) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      await upsertPixelConfig({
        user_id: userId,
        pixel_id: px.pixel_id,
        meta_access_token: px.meta_access_token,
        comment: px.comment ?? "",
        meta_currency: px.meta_currency || "ARS",
        meta_api_version: px.meta_api_version || "v26.0",
        send_contact_capi: !!px.send_contact_capi,
        send_lead_capi: px.send_lead_capi !== false,
        send_complete_registration_capi: px.send_complete_registration_capi === true,
        meta_ads_only_capi: px.meta_ads_only_capi === true,
        send_atrio_view_content: px.send_atrio_view_content === true,
        send_atrio_initiate_checkout: px.send_atrio_initiate_checkout === true,
        send_whatsapp_view_content: px.send_whatsapp_view_content === true,
        whatsapp_username_meta_event: px.whatsapp_username_meta_event ?? "off",
        send_purchase_capi: px.send_purchase_capi !== false,
        include_purchase_type_capi: px.include_purchase_type_capi !== false,
        send_first_purchase_capi: px.send_first_purchase_capi !== false,
        send_repeat_purchase_capi: px.send_repeat_purchase_capi !== false,
        send_geo_capi: px.send_geo_capi !== false,
        geo_use_ipapi: !!px.geo_use_ipapi,
        geo_fill_only_when_missing: !!px.geo_fill_only_when_missing,
        is_default: true,
      });
      const next = {
        ...config,
        user_id: userId,
        pixel_id: px.pixel_id,
        meta_access_token: px.meta_access_token,
        meta_currency: px.meta_currency || "ARS",
        meta_api_version: px.meta_api_version || "v26.0",
        send_contact_capi: !!px.send_contact_capi,
        send_lead_capi: px.send_lead_capi !== false,
        send_complete_registration_capi: px.send_complete_registration_capi === true,
        meta_ads_only_capi: px.meta_ads_only_capi === true,
        send_atrio_view_content: px.send_atrio_view_content === true,
        send_atrio_initiate_checkout: px.send_atrio_initiate_checkout === true,
        send_whatsapp_view_content: px.send_whatsapp_view_content === true,
        whatsapp_username_meta_event: px.whatsapp_username_meta_event ?? "off",
        send_purchase_capi: px.send_purchase_capi !== false,
        include_purchase_type_capi: px.include_purchase_type_capi !== false,
        send_first_purchase_capi: px.send_first_purchase_capi !== false,
        send_repeat_purchase_capi: px.send_repeat_purchase_capi !== false,
        send_geo_capi: px.send_geo_capi !== false,
        geo_use_ipapi: !!px.geo_use_ipapi,
        geo_fill_only_when_missing: !!px.geo_fill_only_when_missing,
      };
      await upsertConversionsConfig(next);
      setConfig(next);
      await loadAll(userId);
      setSaveMsg("Pixel por defecto actualizado.", "success");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Error al actualizar default");
    } finally {
      setSaving(false);
    }
  }, [userId, config, loadAll, setSaveMsg]);

  const handleDelete = useCallback(async (px: PixelConfig) => {
    if (!userId || saving) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const landings = await fetchPixelLandingUsage(userId, px.pixel_id);
      if (landings.length) {
        setBlockedPixel({ id: px.pixel_id, landings });
        return;
      }
      const ok = await confirmAction({
        title: "Eliminar píxel",
        description: `Se eliminará el píxel ${px.pixel_id} de esta configuración.`,
        confirmLabel: "Eliminar píxel",
        danger: true,
      });
      if (!ok) return;
      const conflict = await deletePixelConfig(userId, px.pixel_id);
      if (conflict) {
        setBlockedPixel({ id: px.pixel_id, landings: conflict.blockedBy });
        return;
      }
      await loadAll(userId);
      setSaveMsg("Píxel eliminado.", "success");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "Error al eliminar");
    } finally {
      setSaving(false);
    }
  }, [userId, saving, loadAll, confirmAction, setSaveMsg]);

  if (loading) {
    return <DashboardSkeleton title="Cargando integraciones..." />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          activeIntegration === "meta"
            ? "Meta Conversions API"
            : activeIntegration === "constructor"
              ? "Endpoint del constructor"
              : activeIntegration === "kommo"
                ? "CRM Kommo"
                : activeIntegration === "chatrace"
                  ? "Chatrace"
                  : "Integraciones"
        }
        description={
          activeIntegration === "meta"
            ? "Administrá la configuración y el envío de eventos por Meta CAPI."
            : activeIntegration === "constructor"
              ? "Consultá y copiá el endpoint de conversiones del cliente."
              : activeIntegration === "kommo"
                ? "Conectá Kommo con tu endpoint de conversiones."
                : activeIntegration === "chatrace"
                  ? "Configurá identificación, tracking y redirección para Chatrace."
                  : "Conectá y administrá los servicios que forman parte de tu operación."
        }
      />

      {saveMsg && (
        <ActionNotice message={saveMsg} tone={saveMsgTone} noticeKey={saveMsgNoticeKey} />
      )}

      {activeIntegration === "menu" ? (
        <IntegrationMenu
          permissions={modulePermissions}
          constructorLogo={<ConstructorEndpointLogo />}
          onSelect={(section) => {
            setConstructorCopyMsg(null);
            setActiveIntegration(section);
          }}
        />
      ) : (
      activeIntegration === "constructor" ? (
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <ConstructorEndpointLogo />
            <h3 className="text-sm font-semibold text-zinc-200">Endpoint de Conversiones del constructor</h3>
          </div>
          <button
            type="button"
            onClick={() => setActiveIntegration("menu")}
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Volver
          </button>
        </div>

        <div className="space-y-4 text-sm text-zinc-300">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
            <p className="font-semibold text-zinc-100">Endpoint del cliente</p>
            <p className="mt-1 text-xs text-zinc-500">
              Usa esta URL para recibir eventos de conversiones en el constructor.
            </p>

            <div className="mt-3 flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2 sm:flex-row sm:items-center">
              {endpointUrl ? (
                <code className="min-w-0 flex-1 break-all px-1 py-1 text-xs text-emerald-300">
                  {endpointUrl}
                </code>
              ) : (
                <span className="min-w-0 flex-1 px-1 py-1 text-xs text-amber-300">
                  No se pudo resolver el endpoint porque el cliente no tiene name configurado.
                </span>
              )}
              <button
                type="button"
                disabled={!endpointUrl}
                onClick={() => void handleCopyConstructorEndpoint()}
                className="shrink-0 rounded-lg border border-emerald-700/70 bg-emerald-950/30 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-300 transition hover:bg-emerald-950/50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Copiar
              </button>
            </div>

            {constructorCopyMsg && (
              <ActionNotice message={constructorCopyMsg} tone={constructorCopyMsg.includes("copiado") ? "success" : "error"} noticeKey={constructorCopyMsgNoticeKey} />
            )}
          </div>
        </div>
      </section>
      ) : (
      activeIntegration === "kommo" ? (
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-200">Instructivo de integración con Kommo</h3>
          <button
            type="button"
            onClick={() => setActiveIntegration("menu")}
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Volver
          </button>
        </div>

        <div className="space-y-4 text-sm text-zinc-300">
          {kommoMsg && (
            <ActionNotice message={kommoMsg} tone={kommoMsgTone} noticeKey={kommoMsgNoticeKey} />
          )}

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
            <p className="font-semibold text-zinc-100">Configuración guardada en Constructor</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-zinc-400">Name del cliente</label>
                <input
                  value={clientName}
                  disabled
                  className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-300"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-[11px] text-zinc-400">Kommo API Base URL</label>
                  <button
                    type="button"
                    onClick={() => setEditKommoUrl(true)}
                    className="rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                  >
                    Editar
                  </button>
                </div>
                <input
                  value={kommoBaseUrl}
                  onChange={(e) => setKommoBaseUrl(e.target.value)}
                  placeholder="https://TU_USUARIO.kommo.com"
                  disabled={!editKommoUrl}
                  className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 disabled:cursor-not-allowed disabled:opacity-70"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-[11px] text-zinc-400">Token de larga duración</label>
                  <button
                    type="button"
                    onClick={() => setEditKommoToken(true)}
                    className="rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                  >
                    Editar
                  </button>
                </div>
                <input
                  value={kommoToken}
                  onChange={(e) => setKommoToken(e.target.value)}
                  placeholder="Pegar token de Kommo"
                  disabled={!editKommoToken}
                  className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 disabled:cursor-not-allowed disabled:opacity-70"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={kommoActive}
                  onChange={(e) => setKommoActive(e.target.checked)}
                />
                Activa
              </label>
              <div className="text-xs text-zinc-400">
                Estado sync:{" "}
                <span
                  className={`font-semibold ${
                    kommoConfig?.sync_status === "synced"
                      ? "text-emerald-400"
                      : kommoConfig?.sync_status === "error"
                      ? "text-red-400"
                      : "text-amber-300"
                  }`}
                >
                  {kommoConfig?.sync_status ?? "pending"}
                </span>
                {kommoConfig?.last_synced_at ? (
                  <span className="ml-2 text-zinc-500">
                    ({new Date(kommoConfig.last_synced_at).toLocaleString("es-AR")})
                  </span>
                ) : null}
              </div>
            </div>
            {kommoConfig?.sync_error ? (
              <p className="mt-2 break-all text-[11px] text-red-400">{kommoConfig.sync_error}</p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={kommoSaving}
                onClick={() => void handleKommoRetrySync()}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 disabled:opacity-60"
              >
                Reintentar sincronización
              </button>
              <button
                type="button"
                disabled={kommoSaving}
                onClick={() => void handleKommoSave()}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-900 disabled:opacity-60"
              >
                {kommoSaving ? "Guardando..." : "Guardar configuración"}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
            <p className="font-semibold text-zinc-100">A) Alta de webhook (envío de eventos)</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-zinc-300">
              <li>Ingresar a Kommo.</li>
              <li>Ir a <span className="font-medium">Ajustes → Centro de integraciones</span>.</li>
              <li>Abrir <span className="font-medium">Webhooks</span>.</li>
              <li>En URL, ingresar:</li>
            </ol>
            <code className="mt-2 block break-all rounded bg-zinc-900 px-2 py-1 text-xs text-emerald-300">
              {kommoWebhookUrl || `${KOMMO_INTERMEDIARY_BASE_URL}/api/kommo/webhook?name=<nombre_cliente>`}
            </code>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-zinc-300" start={5}>
              <li>En tipo de evento, dejar solo: <span className="font-medium">Mensaje entrante recibido</span>.</li>
              <li>Guardar.</li>
            </ol>
            <p className="mt-2 text-xs text-zinc-400">
              Con esto, Kommo empieza a enviar eventos de mensajes entrantes al constructor.
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
            <p className="font-semibold text-zinc-100">B) Crear integración para obtener token Kommo</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-zinc-300">
              <li>En Kommo ir a <span className="font-medium">Ajustes → Centro de integraciones</span>.</li>
              <li>Crear una nueva integración (custom/private).</li>
              <li>Completar datos básicos (nombre/descripcion) y guardar.</li>
              <li>Abrir la integración creada e ir a <span className="font-medium">Llaves y alcances</span>.</li>
              <li>Generar <span className="font-medium">Token de larga duración (seleccionar fecha máxima)</span>.</li>
              <li>Copiar el token de larga duración.</li>
            </ol>
          </div>
        </div>
      </section>
      ) : (
      activeIntegration === "chatrace" ? (
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-200">Integración con Chatrace</h3>
          <button
            type="button"
            onClick={() => setActiveIntegration("menu")}
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Volver
          </button>
        </div>

        <div className="space-y-4 text-sm text-zinc-300">
          {chatraceMsg && (
            <ActionNotice message={chatraceMsg} tone={chatraceMsgTone} noticeKey={chatraceMsgNoticeKey} />
          )}

          <section className="rounded-xl border border-sky-900/70 bg-sky-950/20 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-sky-100">Plantilla de flujo para Chatrace</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Podés descargar la plantilla recomendada para usar en tu cuenta de Chatrace. Antes de activarla,
                  verificá que estén creados todos los campos personalizados y las etiquetas necesarias para que el
                  flujo pueda guardar datos y disparar las conversiones correctamente.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setChatraceDetailsOpen((v) => !v)}
                  className="rounded-lg border border-sky-800 px-3 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-900/50"
                >
                  {chatraceDetailsOpen ? "Ocultar detalles de integración" : "Ver detalles de integración"}
                </button>
                <a
                  href={CHATRACE_TEMPLATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center rounded-lg border border-sky-700 bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  Descargar plantilla
                </a>
                {chatraceCopyMsg && <ActionNotice message={chatraceCopyMsg} tone={chatraceCopyMsg.includes("copiado") ? "success" : "error"} noticeKey={chatraceCopyMsgNoticeKey} />}
              </div>
            </div>
            {chatraceDetailsOpen && (
              <div className="mt-4 space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 text-xs text-zinc-300">
                <div>
                  <p className="font-semibold text-zinc-100">1. Crear campos personalizados</p>
                  <p className="mt-1 leading-relaxed text-zinc-400">
                    Creá estos campos en Chatrace como tipo <span className="font-medium text-zinc-200">Texto</span> y dejalos disponibles en Bandeja de Entrada.
                  </p>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {CHATRACE_CUSTOM_FIELDS.map((field) => (
                      <div key={field} className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-2 py-1.5 font-mono text-[11px] text-zinc-200">
                        {field}
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="font-semibold text-zinc-100">2. Etiqueta necesaria</p>
                  <p className="mt-1 leading-relaxed text-zinc-400">
                    La única etiqueta que usamos en este flujo es <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-zinc-100">Contact</span>.
                    Debe agregarse en el botón <span className="font-medium text-zinc-200">Ir al Whatsapp</span> de la tarjeta <span className="font-medium text-zinc-200">No es contacto</span>.
                  </p>
                </div>

                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-zinc-100">3. External Request inicial</p>
                      <button
                        type="button"
                        onClick={() => void handleCopyChatraceText(CHATRACE_INTERMEDIARY_URL, "URL del intermediario")}
                        className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        Copiar URL
                      </button>
                    </div>
                    <p className="mt-1 text-zinc-400">Usala en la acción “Solicitud de API Externa”.</p>
                    <div className="mt-2 rounded bg-zinc-950 p-2 font-mono text-[11px] text-sky-200 break-all">
                      POST {CHATRACE_INTERMEDIARY_URL}
                    </div>
                    <p className="mt-2 text-zinc-400">Header:</p>
                    <div className="mt-1 rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200">Content-Type: application/json</div>
                    <p className="mt-2 text-zinc-400">Body:</p>
                    <pre className="mt-1 overflow-x-auto rounded bg-zinc-950 p-2 text-[11px] text-zinc-200">{chatraceIntermediaryBody}</pre>
                    <p className="mt-2 text-zinc-400">Mapeo de respuesta esperado:</p>
                    <div className="mt-1 space-y-1 font-mono text-[11px] text-zinc-300">
                      <p>promo_code -&gt; promo_code</p>
                      <p>whatsapp_link -&gt; whatsapp_link</p>
                      <p>external_id -&gt; external_id</p>
                      <p>event_id -&gt; event_id</p>
                      <p>timestamp -&gt; timestamp</p>
                      <p>telefono_asignado -&gt; telefono_asignado</p>
                      <p>phone -&gt; phone_detected</p>
                      <p>email -&gt; email_detected</p>
                      <p>event_time -&gt; event_time</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-zinc-100">4. Botón “Ir al Whatsapp”</p>
                      <button
                        type="button"
                        onClick={() => void handleCopyChatraceText(CHATRACE_CONSTRUCTOR_BODY, "JSON del constructor")}
                        className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        Copiar JSON
                      </button>
                    </div>
                    <p className="mt-1 text-zinc-400">Configuración del botón:</p>
                    <div className="mt-2 space-y-1 rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200">
                      <p>Enlace: {"{{whatsapp_link}}"}</p>
                      <p>Etiqueta: Contact</p>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="font-semibold text-zinc-100">External Request al constructor</p>
                      <button
                        type="button"
                        disabled={!endpointUrl}
                        onClick={() => void handleCopyChatraceText(endpointUrl, "URL POST del constructor")}
                        className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                      >
                        Copiar URL
                      </button>
                    </div>
                    <p className="mt-1 text-zinc-400">URL POST para “Solicitud de API Externa”.</p>
                    <div className="mt-2 rounded bg-zinc-950 p-2 font-mono text-[11px] text-sky-200 break-all">
                      POST {endpointUrl || "https://<tu-supabase>/functions/v1/conversions?name=<cliente>"}
                    </div>
                    <p className="mt-2 text-zinc-400">Header:</p>
                    <div className="mt-1 rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200">Content-Type: application/json</div>
                    <p className="mt-2 text-zinc-400">Body:</p>
                    <pre className="mt-1 max-h-72 overflow-auto rounded bg-zinc-950 p-2 text-[11px] text-zinc-200">{CHATRACE_CONSTRUCTOR_BODY}</pre>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <button
              type="button"
              onClick={() => setChatraceIdOpen((v) => !v)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <h3 className="text-sm font-semibold text-zinc-200">Identificación</h3>
              <span className="text-sm text-zinc-400">{chatraceIdOpen ? "▾" : "▸"}</span>
            </button>
            {chatraceIdOpen ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-zinc-400">Name del cliente</label>
                <input
                  value={clientName}
                  disabled
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-300"
                />
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/30 px-3 py-2 sm:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-zinc-300">Integración activa</p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      Habilita o deshabilita temporalmente la integración de Chatrace.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={chatraceActive}
                    onClick={() => setChatraceActive((v) => !v)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full border transition ${
                      chatraceActive
                        ? "border-emerald-500/60 bg-emerald-500/30"
                        : "border-zinc-700 bg-zinc-800"
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                        chatraceActive ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>
              </div>
              <div className="rounded-lg border border-sky-900/70 bg-sky-950/20 p-3 sm:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-sky-100">Purchase como compra en WhatsApp (CTWA)</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
                      Solo aplica a compras cuyo origen conservado sea Chatrace y tengan un ctwa_clid válido.
                      Envía action_source=business_messaging; la landing continúa usando la ruta website actual.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={chatraceSendBusinessMessagingPurchase}
                    onClick={() => setChatraceSendBusinessMessagingPurchase((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                      chatraceSendBusinessMessagingPurchase
                        ? "border-emerald-500/60 bg-emerald-500/30"
                        : "border-zinc-700 bg-zinc-800"
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                        chatraceSendBusinessMessagingPurchase ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-400">
                      WhatsApp Business Account ID
                    </label>
                    <input
                      inputMode="numeric"
                      value={chatraceWabaId}
                      onChange={(e) => setChatraceWabaId(e.target.value.replace(/\D/g, ""))}
                      placeholder="WABA ID"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-400">
                      Dataset ID asociado al WABA
                    </label>
                    <input
                      inputMode="numeric"
                      value={chatraceMessagingDatasetId}
                      onChange={(e) => setChatraceMessagingDatasetId(e.target.value.replace(/\D/g, ""))}
                      placeholder="Dataset ID"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-zinc-400">
                      Token de Meta para Business Messaging
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={chatraceMessagingAccessToken}
                      onChange={(e) => setChatraceMessagingAccessToken(e.target.value)}
                      placeholder="Requiere whatsapp_business_management y whatsapp_business_manage_events"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                    />
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                      Meta exige ambos permisos. Si el modo está apagado o falta ctwa_clid, se conserva el envío
                      website existente y queda registrada la razón.
                    </p>
                  </div>
                </div>
              </div>
            </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <button
              type="button"
              onClick={() => setChatraceTrackingOpen((v) => !v)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <h3 className="text-sm font-semibold text-zinc-200">Tracking</h3>
              <span className="text-sm text-zinc-400">{chatraceTrackingOpen ? "▾" : "▸"}</span>
            </button>
            {chatraceTrackingOpen ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Meta Pixel ID</label>
                <select
                  value={chatracePixelId}
                  onChange={(e) => setChatracePixelId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                >
                  <option value="">Seleccionar pixel</option>
                  {pixelConfigs.map((px) => (
                    <option key={px.id} value={px.pixel_id}>
                      {px.comment ? `${px.pixel_id} (${px.comment})` : px.pixel_id}
                      {px.is_default ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-zinc-400">URL Post (constructor)</label>
                <input
                  value={endpointUrl}
                  disabled
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-300"
                />
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/30 px-3 py-2 sm:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-zinc-300">Enviar eventos a Meta CAPI</p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      Controla si Chatrace envia Contact, Lead y Purchase por Conversions API.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={chatraceSendMetaCapiEvents}
                    onClick={() => setChatraceSendMetaCapiEvents((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                      chatraceSendMetaCapiEvents
                        ? "border-emerald-500/60 bg-emerald-500/30"
                        : "border-zinc-700 bg-zinc-800"
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                        chatraceSendMetaCapiEvents ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <button
              type="button"
              onClick={() => setChatraceRedirectOpen((v) => !v)}
              className="mb-2 flex w-full items-center justify-between text-left"
            >
              <h3 className="text-sm font-semibold text-zinc-200">Redirección</h3>
              <span className="text-sm text-zinc-400">{chatraceRedirectOpen ? "▾" : "▸"}</span>
            </button>
            {chatraceRedirectOpen ? (
            <div className="space-y-3">
              {isAdmin ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Endpoint para obtener teléfono</label>
                <input
                  value={chatraceLandingPhoneUrl}
                  disabled
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-300"
                />
              </div>
              ) : null}
              <div className="rounded-lg border border-zinc-700 bg-zinc-900/70 p-3">
                <p className="mb-2 text-xs font-medium text-zinc-300">Selección de gerencias</p>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setChatraceGerenciaSelectionMode("weighted_random")}
                      className={`cursor-pointer px-2 py-1 rounded-l-lg border-r border-zinc-700 ${
                        chatraceGerenciaSelectionMode === "weighted_random"
                          ? "bg-zinc-100 text-zinc-900"
                          : "text-zinc-300 hover:bg-zinc-800"
                      }`}
                    >
                      Aleatoria (peso)
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatraceGerenciaSelectionMode("fair")}
                      className={`cursor-pointer px-2 py-1 rounded-r-lg ${
                        chatraceGerenciaSelectionMode === "fair"
                          ? "bg-zinc-100 text-zinc-900"
                          : "text-zinc-300 hover:bg-zinc-800"
                      }`}
                    >
                      Equitativa
                    </button>
                  </div>
                  {chatraceGerenciaSelectionMode === "fair" ? (
                    <div className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setChatraceGerenciaFairCriterion("usage_count")}
                        className={`cursor-pointer px-2 py-1 rounded-l-lg border-r border-zinc-700 ${
                          chatraceGerenciaFairCriterion === "usage_count"
                            ? "bg-zinc-100 text-zinc-900"
                            : "text-zinc-300 hover:bg-zinc-800"
                        }`}
                      >
                        Por contador
                      </button>
                      <button
                        type="button"
                        onClick={() => setChatraceGerenciaFairCriterion("messages_received")}
                        className={`cursor-pointer px-2 py-1 rounded-r-lg ${
                          chatraceGerenciaFairCriterion === "messages_received"
                            ? "bg-zinc-100 text-zinc-900"
                            : "text-zinc-300 hover:bg-zinc-800"
                        }`}
                      >
                        Mensajes recibidos
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
              {chatraceGerencias.length === 0 ? (
                <p className="text-xs text-zinc-500">No hay gerencias disponibles para asignar.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-zinc-700">
                  <table className="min-w-[900px] text-left text-xs md:min-w-full">
                    <thead className="bg-zinc-800/80">
                      <tr>
                        <th className="px-3 py-2 font-medium text-zinc-300">Gerencia</th>
                        <th className="px-3 py-2 font-medium text-zinc-300">Nombre</th>
                        <th className="px-3 py-2 font-medium text-zinc-300 text-center">Asignar</th>
                        {chatraceGerenciaSelectionMode === "weighted_random" ? (
                          <th className="px-3 py-2 font-medium text-zinc-300">Peso</th>
                        ) : null}
                        <th className="px-3 py-2 font-medium text-zinc-300">Modo</th>
                        <th className="px-3 py-2 font-medium text-zinc-300">Tipo</th>
                        <th className="px-3 py-2 font-medium text-zinc-300">Intervalo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800">
                      {chatraceGerencias.map((g) => {
                        const assignment = chatraceAssignments.find((a) => a.gerencia_id === g.id);
                        const isAssigned = !!assignment;
                        const weight = assignment?.weight ?? 0;
                        const phoneMode = assignment?.phoneMode ?? "random";
                        const phoneKind = assignment?.phoneKind ?? "carga";
                        const intervalStartHour = assignment?.intervalStartHour ?? null;
                        const intervalEndHour = assignment?.intervalEndHour ?? null;
                        return (
                          <tr key={g.id} className="bg-zinc-950/40">
                            <td className="px-3 py-2 text-zinc-300">{g.gerencia_id ?? "MANUAL"}</td>
                            <td className="px-3 py-2 text-zinc-200">{g.nombre}</td>
                            <td className="px-3 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={isAssigned}
                                onChange={() => {
                                  if (isAssigned) {
                                    setChatraceAssignments((prev) => prev.filter((a) => a.gerencia_id !== g.id));
                                  } else {
                                    setChatraceAssignments((prev) => [
                                      ...prev,
                                      {
                                        gerencia_id: g.id,
                                        weight: 1,
                                        phoneMode: "random",
                                        phoneKind: "carga",
                                        intervalStartHour: null,
                                        intervalEndHour: null,
                                      },
                                    ]);
                                  }
                                }}
                                className="rounded border-zinc-600"
                              />
                            </td>
                            {chatraceGerenciaSelectionMode === "weighted_random" ? (
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  min={0}
                                  value={weight}
                                  onChange={(e) => {
                                    if (!isAssigned) return;
                                    const v = parseInt(e.target.value, 10);
                                    const next = Number.isNaN(v) ? 0 : Math.max(0, v);
                                    setChatraceAssignments((prev) =>
                                      prev.map((a) => (a.gerencia_id === g.id ? { ...a, weight: next } : a)),
                                    );
                                  }}
                                  disabled={!isAssigned}
                                  className="w-14 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                                />
                              </td>
                            ) : null}
                            <td className="px-3 py-2">
                              <div className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isAssigned) return;
                                    setChatraceAssignments((prev) =>
                                      prev.map((a) => (a.gerencia_id === g.id ? { ...a, phoneMode: "random" } : a)),
                                    );
                                  }}
                                  className={`cursor-pointer px-2 py-1 rounded-l-lg border-r border-zinc-700 ${phoneMode === "random" ? "bg-zinc-100 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800"}`}
                                >
                                  Aleatorio
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isAssigned) return;
                                    setChatraceAssignments((prev) =>
                                      prev.map((a) => (a.gerencia_id === g.id ? { ...a, phoneMode: "fair" } : a)),
                                    );
                                  }}
                                  className={`cursor-pointer px-2 py-1 rounded-r-lg ${phoneMode === "fair" ? "bg-zinc-100 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800"}`}
                                >
                                  Equitativo
                                </button>
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="inline-flex rounded-lg border border-zinc-700 bg-zinc-900 text-[11px]">
                                {PHONE_KIND_OPTIONS.map(({ value: kind, label }, idx) => (
                                  <button
                                    key={kind}
                                    type="button"
                                    onClick={() => {
                                      if (!isAssigned) return;
                                      setChatraceAssignments((prev) =>
                                        prev.map((a) => (a.gerencia_id === g.id ? { ...a, phoneKind: kind } : a)),
                                      );
                                    }}
                                    className={`cursor-pointer px-2 py-1 ${idx < PHONE_KIND_OPTIONS.length - 1 ? "border-r border-zinc-700" : ""} ${phoneKind === kind ? "bg-zinc-100 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800"}`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-300">
                                <label className="flex items-center gap-1">
                                  <input
                                    type="checkbox"
                                    checked={intervalStartHour !== null && intervalEndHour !== null}
                                    onChange={(e) => {
                                      if (!isAssigned) return;
                                      setChatraceAssignments((prev) =>
                                        prev.map((a) => {
                                          if (a.gerencia_id !== g.id) return a;
                                          if (!e.target.checked) {
                                            return { ...a, intervalStartHour: null, intervalEndHour: null };
                                          }
                                          return {
                                            ...a,
                                            intervalStartHour: a.intervalStartHour ?? 9,
                                            intervalEndHour: a.intervalEndHour ?? 21,
                                          };
                                        }),
                                      );
                                    }}
                                    className="rounded border-zinc-600"
                                  />
                                  <span>Aplicar</span>
                                </label>
                                {intervalStartHour !== null && intervalEndHour !== null ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span>Dentro de</span>
                                    <select
                                      value={intervalStartHour}
                                      onChange={(e) => {
                                        const v = parseInt(e.target.value, 10);
                                        const n = Number.isNaN(v) ? 0 : Math.max(0, Math.min(23, v));
                                        setChatraceAssignments((prev) =>
                                          prev.map((a) =>
                                            a.gerencia_id === g.id ? { ...a, intervalStartHour: n } : a
                                          ),
                                        );
                                      }}
                                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                                    >
                                      {Array.from({ length: 24 }).map((_, h) => (
                                        <option key={`start-${g.id}-${h}`} value={h}>
                                          {h.toString().padStart(2, "0")}:00
                                        </option>
                                      ))}
                                    </select>
                                    <span>a</span>
                                    <select
                                      value={intervalEndHour}
                                      onChange={(e) => {
                                        const v = parseInt(e.target.value, 10);
                                        const n = Number.isNaN(v) ? 0 : Math.max(0, Math.min(23, v));
                                        setChatraceAssignments((prev) =>
                                          prev.map((a) =>
                                            a.gerencia_id === g.id ? { ...a, intervalEndHour: n } : a
                                          ),
                                        );
                                      }}
                                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                                    >
                                      {Array.from({ length: 24 }).map((_, h) => (
                                        <option key={`end-${g.id}-${h}`} value={h}>
                                          {h.toString().padStart(2, "0")}:00
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            ) : null}
          </section>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={chatraceSaving}
              onClick={() => void handleChatraceSave()}
              className="rounded-lg border border-emerald-700/70 bg-emerald-950/30 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-300 transition hover:bg-emerald-950/50 disabled:opacity-60"
            >
              {chatraceSaving ? "GUARDANDO..." : "GUARDAR"}
            </button>
          </div>
        </div>
      </section>
      ) : (
      <section className="space-y-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-200">Configuración Meta CAPI</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openQuickModal}
              className="rounded-xl bg-lime-400 px-4 py-2 text-xs font-bold uppercase tracking-wide text-zinc-900 transition hover:bg-lime-300"
            >
              AÑADIR PIXEL
            </button>
            <button
              type="button"
              onClick={() => setActiveIntegration("menu")}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Volver
            </button>
          </div>
        </div>
        {userId && config && currencyScope !== "__all__" ? <WorkspaceCapiControl
          key={`${userId}:${currencyScope}`}
          userId={userId} currency={currencyScope}
          enabled={config.capi_workspace_settings?.[currencyScope] !== false}
          onSaved={(currency, enabled) => setConfig(previous => previous ? {
            ...previous, capi_workspace_settings: { ...previous.capi_workspace_settings, [currency]: enabled },
          } : previous)}
        /> : null}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-zinc-300">Pixeles configurados</h4>
            <span className="text-[11px] text-zinc-500">{pixelConfigs.length}</span>
          </div>
          {pixelConfigs.length === 0 ? (
            <p className="text-[11px] text-zinc-500">No hay pixeles cargados.</p>
          ) : (
            <div className="space-y-1.5">
              {pixelConfigs.map((px) => {
                const comment = String(px.comment ?? "").trim();
                return (
                  <div key={px.id} className="flex w-full items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-2 sm:gap-3 sm:px-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-zinc-200 sm:text-xs">{px.pixel_id}</span>
                      <span className="min-w-0 truncate text-[11px] text-cyan-300/80 sm:text-xs" title={comment || "Sin identificación"}>
                        {comment || "Sin identificación"}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
                      {px.is_default ? (
                        <span aria-label="Píxel predeterminado" title="Píxel predeterminado" className="flex h-7 w-7 items-center justify-center rounded border border-emerald-700/70 bg-emerald-950/40 text-[11px] text-emerald-300 sm:h-auto sm:w-auto sm:px-1.5 sm:py-0.5 sm:text-[10px]"><span className="sm:hidden">★</span><span className="hidden sm:inline">Default</span></span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(px)}
                          aria-label={`Establecer ${px.pixel_id} como predeterminado`}
                          title="Establecer como predeterminado"
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-emerald-700/70 text-[11px] text-emerald-300 transition hover:bg-emerald-950/30 sm:h-auto sm:w-auto sm:px-2 sm:py-1 sm:text-[10px]"
                        >
                          <span className="sm:hidden">☆</span><span className="hidden sm:inline">Default</span>
                        </button>
                      )}
                      <button type="button" onClick={() => handleEdit(px)} aria-label={`Editar píxel ${px.pixel_id}`} title="Editar píxel" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-zinc-700 text-[11px] text-zinc-300 transition hover:bg-zinc-800 sm:h-auto sm:w-auto sm:px-2 sm:py-1 sm:text-[10px]">
                        <span className="sm:hidden">✎</span><span className="hidden sm:inline">Editar</span>
                      </button>
                      <button type="button" disabled={saving} onClick={() => void handleDelete(px)} aria-label={`Eliminar píxel ${px.pixel_id}`} title="Eliminar píxel" className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-red-700/80 text-[11px] text-red-300 transition hover:bg-red-950/30 sm:h-auto sm:w-auto sm:px-2 sm:py-1 sm:text-[10px] ui-button-danger inline-flex items-center gap-1.5">
                        <TrashIcon /><span className="hidden sm:inline">Eliminar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {userId ? <MetaPurchaseDeliveryHistory userId={userId} /> : null}
      </section>
      )
      )
      )
      )}

      {blockedPixel && (
        <ModalShell open width="sm" title="Este píxel está en uso"
          description={`Para eliminar el píxel ${blockedPixel.id}, primero tenés que reemplazarlo en las landings que lo usan.`}
          onClose={closeBlockedPixel}
          footer={<button type="button" className="ui-button ui-button-primary" onClick={closeBlockedPixel}>Entendido</button>}
        >
          {blockedPixel.landings.length ? <ul aria-label="Landings que usan el píxel" className="max-h-48 list-inside list-disc overflow-y-auto rounded-lg border border-[var(--color-border-subtle)] p-3 text-sm">
            {blockedPixel.landings.map((landing) => <li className="break-words" key={landing.id}>{landing.name}</li>)}
          </ul> : <p className="text-sm">Volvé a intentarlo para consultar la lista actual de landings.</p>}
          <p className="mt-3 text-sm">Si todavía no tenés otro píxel, agregalo en Integraciones. Después abrí el editor de cada landing, seleccioná el nuevo píxel en Tracking y guardá los cambios.</p>
        </ModalShell>
      )}
      {quickOpen && (
        <ModalPortal>
        <div className="ui-modal-backdrop z-50">
          <div role="dialog" aria-modal="true" aria-labelledby={`${pixelSettingsId}-create-title`} className="ui-modal w-full max-w-xl overflow-y-auto p-4">
            <h3 id={`${pixelSettingsId}-create-title`} className="text-sm font-semibold text-zinc-100">Añadir píxel</h3>
            <div className="mt-3 grid grid-cols-2 items-end gap-3">
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-zinc-500">ID del píxel</span>
                <input name="meta-capi-pixel-id" inputMode="numeric" autoComplete="off" value={quickPixelId} onChange={(e) => { setQuickPixelId(e.target.value.replace(/\D/g, "")); resetConnectionTest(); }} placeholder="Pixel ID" className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100" />
              </label>
              <CustomSelect
                label="Moneda CAPI"
                ariaLabel="Moneda CAPI"
                className="min-w-0"
                value={quickCurrency}
                options={META_CURRENCY_OPTIONS.map((currency) => ({
                  value: currency,
                  label: currency,
                }))}
                onChange={setQuickCurrency}
                labelClassName="text-[11px] font-semibold uppercase tracking-wide text-zinc-500"
                buttonClassName="h-9 px-3 text-sm"
              />
              <label className="col-span-2 block text-xs text-zinc-400">
                Identificación (opcional)
                <textarea rows={1} name="meta-capi-pixel-label" autoComplete="off" data-1p-ignore data-lpignore="true"
                  value={quickComment} onChange={e => setQuickComment(e.target.value.replace(/[\r\n]+/g, " "))}
                  placeholder="Ej.: campaña principal" className="mt-1 block h-9 w-full resize-none rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-100" />
              </label>
              <label className="col-span-2 block text-xs text-zinc-400">
                Access token
                <input name="meta-capi-access-key" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" spellCheck={false}
                  value={quickToken} onChange={e => { setQuickToken(e.target.value); resetConnectionTest(); }}
                  className="mt-1 block h-9 w-full rounded-lg border border-zinc-700 px-3 text-sm text-zinc-100" />
              </label>
            </div>
            <ActionNotice message={quickErr} tone="error" noticeKey={quickErrNoticeKey} />
            <div className="mt-4">
              <PixelConnectionActions key={credentialRevision} credentials={{ pixelId: quickPixelId, token: quickToken }}
                saving={saving} onCancel={() => setQuickOpen(false)} onSave={handleQuickSave} />
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {editOpen && draft && (
        <ModalPortal>
        <div className="ui-modal-backdrop z-50">
          <div role="dialog" aria-modal="true" aria-labelledby={`${pixelSettingsId}-title`} className="ui-modal integration-edit-modal flex max-w-xl flex-col overflow-hidden">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] px-3 py-3 sm:px-4">
              <div>
                <h3 id={`${pixelSettingsId}-title`} className="text-sm font-semibold text-zinc-100">Configurar píxel</h3>
                <p className="mt-0.5 font-mono text-xs text-zinc-500">ID {draft.pixel_id}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  aria-label="Cerrar configuración"
                  onClick={() => {
                    setEditOpen(false);
                    setDraft(null);
                    setEditSensitiveFields(false);
                  }}
                  className="ui-button ui-button-secondary h-8 min-h-8 w-8 p-0 text-base"
                >
                  ×
                </button>
              </div>
            </div>

            <div role="tablist" aria-label="Secciones de configuración del píxel" className="grid shrink-0 grid-cols-4 border-b border-[var(--color-border-subtle)] px-4 sm:px-5">
              {PIXEL_SETTINGS_TABS.map((tab, index) => (
                <button key={tab.key} type="button" role="tab" id={`${pixelSettingsId}-${tab.key}-tab`}
                  aria-selected={editTab === tab.key} aria-controls={`${pixelSettingsId}-panel`} tabIndex={editTab === tab.key ? 0 : -1}
                  onClick={() => selectEditTab(tab.key)}
                  onKeyDown={(event) => {
                    const nextIndex = event.key === "ArrowRight" ? (index + 1) % PIXEL_SETTINGS_TABS.length
                      : event.key === "ArrowLeft" ? (index + PIXEL_SETTINGS_TABS.length - 1) % PIXEL_SETTINGS_TABS.length
                      : event.key === "Home" ? 0 : event.key === "End" ? PIXEL_SETTINGS_TABS.length - 1 : -1;
                    if (nextIndex < 0) return;
                    event.preventDefault();
                    const next = PIXEL_SETTINGS_TABS[nextIndex].key;
                    selectEditTab(next);
                    document.getElementById(`${pixelSettingsId}-${next}-tab`)?.focus();
                  }}
                  className={`min-h-11 min-w-0 border-b-2 px-1 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-lime-400 sm:text-sm ${editTab === tab.key ? "border-lime-400 text-lime-300" : "border-transparent text-zinc-400 hover:text-zinc-100"}`}
                >{tab.label}</button>
              ))}
            </div>

            <div ref={editBodyRef} role="tabpanel" id={`${pixelSettingsId}-panel`} aria-labelledby={`${pixelSettingsId}-${editTab}-tab`} className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-5">
              {editTab === "general" ? <>
              <section className="pixel-settings-group my-4">
                <h4 className="text-sm font-semibold text-zinc-100">Identificación</h4>
                <div className="mt-3 space-y-3">
                  <label className="block text-xs text-zinc-400">
                    Nombre para reconocerlo
                    <input value={draft.comment} onChange={(e) => setDraft((p) => (p ? { ...p, comment: e.target.value } : p))} placeholder="Ej.: campaña principal" className="mt-1 h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100" />
                  </label>
                  <SettingsSwitch
                    checked={draft.is_default}
                    label="Píxel predeterminado"
                    help="Se usa cuando una landing no tiene un píxel asignado explícitamente."
                    onChange={() => setDraft((p) => (p ? { ...p, is_default: !p.is_default } : p))}
                  />
                </div>
              </section>

              <details className="pixel-settings-group mb-4">
                <summary className="cursor-pointer text-sm font-semibold text-zinc-100">Conexión y credenciales <span className="ml-1 text-[11px] font-normal text-zinc-500">· {draft.meta_currency} · datos protegidos</span></summary>
                <div className="mt-3 flex items-center justify-end gap-2">
                  <button type="button" onClick={() => setEditSensitiveFields((v) => !v)} className="ui-button ui-button-secondary h-8 min-h-8">
                    {editSensitiveFields ? "Bloquear datos" : "Editar datos"}
                  </button>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-zinc-400">
                    Pixel ID
                    <input name="meta-capi-pixel-id" inputMode="numeric" autoComplete="off" value={draft.pixel_id} disabled={!editSensitiveFields} onChange={(e) => { setDraft((p) => (p ? { ...p, pixel_id: e.target.value.replace(/\D/g, "") } : p)); resetConnectionTest(); }} className="mt-1 h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:bg-zinc-950 disabled:text-zinc-500" />
                  </label>
                  <div>
                    <div className="mb-1 flex items-center gap-1.5 text-xs text-zinc-400">Moneda de respaldo <HelpTooltip label="Moneda de respaldo" text="Se usa para Purchase CAPI cuando el evento y su workspace no tienen una moneda resuelta. No convierte el monto." /></div>
                    <CustomSelect
                      value={draft.meta_currency}
                      disabled={!editSensitiveFields}
                      options={META_CURRENCY_OPTIONS.map((currency) => ({ value: currency, label: currency }))}
                      onChange={(nextValue) => setDraft((p) => (p ? { ...p, meta_currency: nextValue, purchase_capi_min_amount_enabled: false, purchase_capi_min_amount: "0" } : p))}
                      buttonClassName="h-9 px-3 text-sm"
                    />
                  </div>
                  <label className="block text-xs text-zinc-400 sm:col-span-2">
                    Access token
                    <input name="meta-capi-access-key" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" spellCheck={false} value={draft.meta_access_token} disabled={!editSensitiveFields} onChange={(e) => { setDraft((p) => (p ? { ...p, meta_access_token: e.target.value } : p)); resetConnectionTest(); }} className="mt-1 h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:bg-zinc-950 disabled:text-zinc-500" />
                  </label>
                  {isAdmin ? (
                    <label className="block text-xs text-zinc-400">Versión de API
                      <input value={draft.meta_api_version} onChange={(e) => setDraft((p) => (p ? { ...p, meta_api_version: e.target.value } : p))} className="mt-1 h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100" />
                    </label>
                  ) : (
                    <div className="text-xs text-zinc-400">Versión de API <span className="ml-1 font-mono text-zinc-300">{draft.meta_api_version || "v26.0"}</span></div>
                  )}
                </div>
              </details>
              </> : null}

              {editTab === "events" ?
              <section className="py-4">
                <h4 className="text-sm font-semibold text-zinc-100">Eventos enviados a Meta</h4>
                <div className="mt-2 px-[calc(0.75rem+1px)]">
                  <SettingsSwitch
                    checked={draft.meta_ads_only_capi}
                    label="Solo eventos de Meta Ads"
                    help="Limita los envíos por CAPI a recorridos con origen publicitario identificado. Los tipos de evento habilitados se eligen por separado."
                    onChange={() => setDraft((p) => (p ? { ...p, meta_ads_only_capi: !p.meta_ads_only_capi } : p))}
                  />
                  <div role="status" className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100">
                    {draft.meta_ads_only_capi ? (
                      <><strong>Sólo se enviará actividad con origen de Meta Ads identificado.</strong> Las consultas y cargas de recomendaciones, enlaces directos o conversaciones sin ese origen seguirán en tus estadísticas internas, pero no se enviarán por CAPI.</>
                    ) : (
                      <><strong>También se enviará actividad sin origen publicitario identificado.</strong> Meta podrá recibir los eventos que tengas habilitados aunque el cliente haya llegado por una recomendación, un enlace directo o una conversación anterior. Por ejemplo: consultas por WhatsApp, solicitudes de acceso y cargas o recargas. Esta actividad seguirá apareciendo en tus estadísticas internas y puede no atribuirse a ninguna campaña.</>
                    )}
                  </div>
                </div>
                <section aria-label="WhatsApp" className="pixel-settings-group mt-3 !border-emerald-400/30 !bg-emerald-400/[0.05]">
                  <h5 className="mb-2 border-b border-emerald-400/20 pb-2 text-sm font-semibold text-emerald-300">WhatsApp</h5>
                  {!draft.whatsapp_milestone_meta_events && !draft.whatsapp_event_assignments && (
                    <p className="mb-2 text-xs leading-relaxed text-zinc-400">
                      Hasta que guardes una asignación de hitos para WhatsApp, los switches Lead y CompleteRegistration de Atrio también rigen esos envíos en WhatsApp.
                    </p>
                  )}
                  <SettingsSwitch
                    checked={draft.send_whatsapp_view_content === true}
                    label="ViewContent"
                    help="Envía por CAPI cuando la visita actual llega desde Meta Ads. El Pixel se configura en Tracking de la landing."
                    onChange={() => setDraft((p) => p && { ...p, send_whatsapp_view_content: !p.send_whatsapp_view_content })}
                  />
                  <SettingsSwitch
                    checked={draft.send_contact_capi}
                    label="Contact"
                    help="Envía el evento Contact mediante Meta CAPI."
                    onChange={() => setDraft((p) => (p ? { ...p, send_contact_capi: !p.send_contact_capi } : p))}
                  />
                  {assignableWhatsappMetaEvents.map((event) => {
                    const selected = whatsappEventAssignments[event];
                    const options = whatsappMilestones.map(({ key, label }) => ({
                      value: key,
                      label,
                      disabled: assignableWhatsappMetaEvents.some((other) => other !== event && whatsappEventAssignments[other] === key),
                    }));
                    return (
                      <div key={event} className="border-b border-zinc-800/60 [&>div:first-child]:border-b-0">
                        <SettingsSwitch
                          checked={selected !== undefined}
                          label={event}
                          help="Envía por CAPI en el hito elegido. Las estadísticas se calculan con los hitos internos."
                          onChange={() => setDraft((p) => {
                            if (!p) return p;
                            const assignments = { ...getWhatsappEventAssignments(p) };
                            if (assignments[event] === undefined) assignments[event] = null;
                            else delete assignments[event];
                            return { ...p, whatsapp_event_assignments: assignments };
                          })}
                        />
                        {selected !== undefined && (
                          <CustomSelect
                            ariaLabel={`Hito para ${event}`}
                            value={selected ?? ""}
                            options={options}
                            onChange={(value) => {
                              const milestone = whatsappMilestones.find(({ key }) => key === value);
                              if (milestone) {
                                setDraft((p) => p && {
                                  ...p,
                                  whatsapp_event_assignments: { ...getWhatsappEventAssignments(p), [event]: milestone.key },
                                });
                              }
                            }}
                            placeholder="Elegí un hito"
                            className="pb-2"
                            portal
                          />
                        )}
                      </div>
                    );
                  })}
                  <SettingsSwitch
                    checked={draft.send_purchase_capi}
                    label="Purchase"
                    help="Control de envíos por CAPI compartido por WhatsApp y Atrio. Las conversiones internas se siguen registrando."
                    onChange={() => setDraft((p) => (p ? { ...p, send_purchase_capi: !p.send_purchase_capi } : p))}
                  />
                </section>
                <section aria-label="Atrio" className="pixel-settings-group mt-3 !border-amber-400/30 !bg-amber-400/[0.05]">
                  <h5 className="mb-2 border-b border-amber-400/20 pb-2 text-sm font-semibold text-amber-300">Atrio</h5>
                  <SettingsSwitch
                    checked={draft.send_atrio_view_content === true}
                    label="ViewContent"
                    help="Envía por CAPI cuando la visita actual llega desde Meta Ads. El Pixel se configura en Tracking de la landing."
                    onChange={() => setDraft((p) => p && { ...p, send_atrio_view_content: !p.send_atrio_view_content })}
                  />
                  <SettingsSwitch
                    checked={draft.send_lead_capi}
                    label="Lead"
                    help="Envía por CAPI al completar el formulario si la landing tiene Lead como evento del botón."
                    onChange={() => setDraft((p) => (p ? { ...p, send_lead_capi: !p.send_lead_capi } : p))}
                  />
                  <SettingsSwitch
                    checked={draft.send_complete_registration_capi}
                    label="CompleteRegistration"
                    help="Envía por CAPI al completar el formulario si la landing tiene CompleteRegistration como evento del botón."
                    onChange={() => setDraft((p) => (p ? { ...p, send_complete_registration_capi: !p.send_complete_registration_capi } : p))}
                  />
                  <SettingsSwitch
                    checked={draft.send_atrio_initiate_checkout === true}
                    label="InitiateCheckout"
                    help="Envía por CAPI cuando el casino confirma la creación de la cuenta."
                    onChange={() => setDraft((p) => p && { ...p, send_atrio_initiate_checkout: !p.send_atrio_initiate_checkout })}
                  />
                  <SettingsSwitch
                    checked={draft.send_purchase_capi}
                    label="Purchase"
                    help="Control de envíos por CAPI compartido por WhatsApp y Atrio. Las conversiones internas se siguen registrando."
                    onChange={() => setDraft((p) => (p ? { ...p, send_purchase_capi: !p.send_purchase_capi } : p))}
                  />
                </section>
              </section> : null}

              {editTab === "purchase" ?
              <section className="py-4">
                <h4 className="text-sm font-semibold text-zinc-100">Opciones de Purchase</h4>
                {draft.send_purchase_capi ? (
                  <div className="mt-3 space-y-3">
                    <div className="pixel-settings-group">
                    <SettingsSwitch
                      checked={draft.include_purchase_type_capi}
                      label="Clasificar Purchase (first/repeat)"
                      help="Distingue primeras cargas de recargas y habilita el límite del mismo día. Apagado: envía todas las compras una sola vez, sin clasificación ni límite de recargas."
                      onChange={() => setDraft((p) => (p ? { ...p, include_purchase_type_capi: !p.include_purchase_type_capi } : p))}
                    />
                    {draft.include_purchase_type_capi ? (
                      <div>
                        <SettingsSwitch
                          checked={draft.send_first_purchase_capi}
                          disabled={draft.send_repeat_purchase_capi && draft.repeat_purchase_capi_calendar_timezone !== null}
                          label="First Purchase"
                          help="Envía a Meta las primeras cargas clasificadas como first."
                          onChange={() => setDraft((p) => (p ? { ...p, send_first_purchase_capi: !p.send_first_purchase_capi } : p))}
                        />
                        <SettingsSwitch
                          checked={draft.send_repeat_purchase_capi}
                          label="Repeat Purchase"
                          help="Envía a Meta las recargas clasificadas como repeat."
                          onChange={() => setDraft((p) => (p ? {
                            ...p,
                            send_repeat_purchase_capi: !p.send_repeat_purchase_capi,
                            send_first_purchase_capi: p.repeat_purchase_capi_calendar_timezone !== null || p.send_first_purchase_capi,
                          } : p))}
                        />
                      </div>
                    ) : null}
                    </div>
                    {draft.include_purchase_type_capi && draft.send_repeat_purchase_capi ? (
                      <div className="pixel-settings-group">
                        <SettingsSwitch
                          checked={draft.repeat_purchase_capi_window_days !== null || draft.repeat_purchase_capi_calendar_timezone !== null}
                          label="Limitar envío de Repeat Purchase"
                          help="Elegí una ventana de 24 horas por día o la fecha calendario de la primera carga. Apagado: las recargas se envían siempre. Las conversiones internas se siguen registrando."
                          onChange={() => setDraft((p) => (p ? {
                            ...p,
                            repeat_purchase_capi_window_days:
                              p.repeat_purchase_capi_window_days === null && p.repeat_purchase_capi_calendar_timezone === null ? 7 : null,
                            repeat_purchase_capi_calendar_timezone: null,
                          } : p))}
                        />
                        {draft.repeat_purchase_capi_window_days !== null || draft.repeat_purchase_capi_calendar_timezone !== null ? (
                          <div className="mt-2 max-w-sm space-y-3">
                            <CustomSelect
                              label="Plazo desde la primera carga"
                              id={`${pixelSettingsId}-purchase-window`}
                              value={draft.repeat_purchase_capi_calendar_timezone !== null ? "calendar" : String(draft.repeat_purchase_capi_window_days)}
                              options={[{ value: "calendar", label: "Primera carga y recargas del mismo día" }, ...Array.from({ length: 30 }, (_, index) => ({
                                value: String(index + 1),
                                label: `${index + 1} ${index === 0 ? "día" : "días"}`,
                              }))]}
                              onChange={(value) => setDraft((p) => (p ? {
                                ...p,
                                repeat_purchase_capi_window_days: value === "calendar" ? null : Number(value),
                                repeat_purchase_capi_calendar_timezone: value === "calendar"
                                  ? p.repeat_purchase_capi_calendar_timezone ?? DEFAULT_PURCHASE_TIME_ZONE
                                  : null,
                                send_first_purchase_capi: value === "calendar" || p.send_first_purchase_capi,
                              } : p))}
                              labelClassName="text-[11px] font-semibold text-zinc-400"
                              buttonClassName="h-9 px-3 text-sm"
                            />
                            {draft.repeat_purchase_capi_calendar_timezone !== null && <div>
                              <CustomSelect
                                id={`${pixelSettingsId}-purchase-time-zone`}
                                label="Zona horaria de la cuenta de anuncios"
                                labelClassName="text-[11px] font-semibold text-zinc-400"
                                buttonClassName="h-9 px-3 text-sm"
                                value={draft.repeat_purchase_capi_calendar_timezone}
                                options={Array.from(new Set([
                                  DEFAULT_PURCHASE_TIME_ZONE, draft.repeat_purchase_capi_calendar_timezone, ...PURCHASE_TIME_ZONES,
                                ])).map((zone) => ({
                                  value: zone,
                                  label: zone === DEFAULT_PURCHASE_TIME_ZONE ? "Buenos Aires (Argentina)" : zone.replaceAll("_", " "),
                                }))}
                                onChange={(zone) => setDraft((p) => p && { ...p, repeat_purchase_capi_calendar_timezone: zone })}
                                portal
                              />
                              <p className="mt-1 text-[11px] text-zinc-400">Las recargas se envían hasta la medianoche de esa zona horaria.</p>
                            </div>}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="pixel-settings-group">
                      <SettingsSwitch
                        checked={draft.purchase_capi_min_amount_enabled}
                        label="Filtrar Purchase por monto mínimo"
                        help={`Aplica sólo a este píxel y a compras en ${draft.meta_currency}. No convierte monedas; las compras en otra moneda no usan el umbral. No modifica Conversiones.`}
                        onChange={() => setDraft((p) => (p ? {
                          ...p,
                          purchase_capi_min_amount_enabled: !p.purchase_capi_min_amount_enabled,
                        } : p))}
                      />
                      {draft.purchase_capi_min_amount_enabled ? (
                        <label className="mt-2 block max-w-[220px] text-[11px] font-semibold text-zinc-400">
                          Monto mínimo {draft.meta_currency}
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draft.purchase_capi_min_amount}
                            onChange={(event) => setDraft((p) => (p ? {
                              ...p,
                              purchase_capi_min_amount: event.target.value,
                            } : p))}
                            className="mt-1 h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm font-normal text-zinc-100"
                          />
                        </label>
                      ) : null}
                    </div>
                  </div>
                ) : <div className="mt-3 space-y-3">
                  <p className="text-xs leading-5 text-zinc-400">Activá Purchase en Eventos para configurar el envío de compras.</p>
                  <button type="button" onClick={() => selectEditTab("events")} className="ui-button ui-button-secondary">Ir a Eventos</button>
                </div>}
              </section> : null}

              {editTab === "location" ?
              <section className="py-4">
                <h4 className="text-sm font-semibold text-zinc-100">Datos de ubicación</h4>
                <div className="pixel-settings-group mt-3">
                  <SettingsSwitch
                    checked={draft.send_geo_capi}
                    label="Enviar geo"
                    help="Incluye la ubicación disponible en el evento enviado a Meta CAPI."
                    onChange={() => setDraft((p) => (p ? { ...p, send_geo_capi: !p.send_geo_capi } : p))}
                  />
                  {draft.send_geo_capi ? (
                    <div>
                      <SettingsSwitch
                        checked={draft.geo_use_ipapi}
                        label="Geo por IP"
                        help="Completa ciudad, provincia y país a partir de la dirección IP."
                        onChange={() => setDraft((p) => (p ? { ...p, geo_use_ipapi: !p.geo_use_ipapi } : p))}
                      />
                      <SettingsSwitch
                        checked={draft.geo_fill_only_when_missing}
                        label="Solo geo faltante"
                        help="Sólo completa la ubicación faltante; conserva los datos que ya vienen en el evento."
                        onChange={() => setDraft((p) => (p ? { ...p, geo_fill_only_when_missing: !p.geo_fill_only_when_missing } : p))}
                      />
                    </div>
                  ) : null}
                </div>
              </section> : null}
            </div>
            <div className="shrink-0 border-t border-[var(--color-border-subtle)] bg-[rgba(11,15,21,0.96)] px-3 py-3 sm:px-4">
              {purchaseSelectionInvalid ? <p role="status" className="mb-2 text-xs leading-5 text-amber-300">Elegí First Purchase, Repeat Purchase o ambas en la pestaña Purchase para poder guardar.</p> : null}
              {whatsappMappingInvalid ? <p role="status" className="mb-2 text-xs leading-5 text-amber-300">Elegí un hito distinto para cada evento de WhatsApp activo.</p> : null}
              <PixelConnectionActions key={credentialRevision}
                credentials={originalPixel && originalPixel.meta_access_token === draft.meta_access_token
                  ? { pixelConfigId: draft.id, ...(originalPixel.pixel_id !== draft.pixel_id ? { pixelId: draft.pixel_id } : {}) }
                  : { pixelId: draft.pixel_id, token: draft.meta_access_token }}
                saving={saving} saveDisabled={purchaseSelectionInvalid || whatsappMappingInvalid}
                onCancel={() => { setEditOpen(false); setDraft(null); setEditSensitiveFields(false); }}
                onSave={handleEditSave} />
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
