"use client";

import { EntryExperimentCard } from "@/components/landing/EntryExperimentCard";
import { ENTRY_EXPERIMENT_OWNER } from "@/lib/landing/entryExperiments";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import type { Landing, LandingThemeConfig } from "@/lib/landing/types";
import { DEFAULT_CONFIG } from "@/lib/landing/mocks";
import {
  fetchLandingById,
  fetchTemplate10Permission,
  updateLanding,
  deleteLanding,
  UNIQUE_VIOLATION_CODE,
} from "@/lib/landing/landingsDb";
import { uploadLandingImage } from "@/lib/landing/upload";
import { TEMPLATE10_PERMISSION_MESSAGE, TEMPLATE10_PERMISSION_RETRY_MESSAGE, templateChannel } from "@/lib/landing/channels";
import { LandingEditorPreview } from "@/components/landing/LandingEditorPreview";
import { LandingEditorPane } from "@/components/landing/LandingEditorPane";
import { Template6AnalyticsSection } from "@/components/landing/Template6AnalyticsSection";
import {
  CollapsibleSection,
  LandingEditorForm,
  LandingTemplateSection,
} from "@/components/landing/LandingEditorForm";
import { PublishTargetSection } from "@/components/landing/PublishTargetSection";
import { LandingBuilderLoading } from "@/components/brand/LandingBuilderLoading";
import { ActionNotice, useActionMessage, useActionFeedback } from "@/components/ui/ActionNotice";
import { LandingEditorActions } from "@/components/landing/LandingEditorActions";
import { LandingUrlParametersCard } from "@/components/landing/LandingUrlParametersCard";
import { LandingMarketCountryField } from "@/components/landing/LandingMarketCountryField";
import {
  CtaDestinationSection,
  isAtrioUrlValidForSave,
} from "@/components/landing/CtaDestinationSection";
import { LandingPixelSwitches } from "@/components/landing/LandingPixelSwitches";
import { loadLandingPixelOptions, type LandingPixelOption } from "@/lib/landing/landingPixelOptions";
import { WHATSAPP_LANDING_PILOT_OWNER } from "../../../../../../../supabase/functions/_shared/whatsapp-landing-pilot";
import { buildLandingConfig, template9PasswordEditorEnabled } from "@/lib/landing/buildLandingConfig";
import { withCurrentTemplateSnapshot } from "@/lib/landing/templateVariants";
import { publishLandingChanges } from "@/lib/landing/publishLanding";
import { landingNameTakenInNexobet } from "@/lib/landing/landingNameAvailability";
import type { Gerencia } from "@/lib/gerencias/types";
import type { GerenciaWorkGroup } from "@/lib/gerencias/types";
import type { LandingGerenciaAssignment } from "@/lib/gerencias/gerenciasDb";
import {
  assertLandingGerenciasWorkspaceCompatible,
  fetchGerenciasForAdmin,
  fetchGerenciaWorkGroups,
  fetchLandingGerencias,
  setLandingGerencias,
} from "@/lib/gerencias/gerenciasDb";
import { GerenciaRedirectSection } from "@/components/landing/GerenciaRedirectSection";
import { GerenciasAssignmentSummary } from "@/components/landing/GerenciasAssignmentSummary";
import { getSettings } from "@/lib/settingsDb";
import {
  fetchAtrioClients,
  fetchLandingAtrioAssignments,
  setLandingAtrioAssignments,
  type AtrioClient,
  type LandingAtrioAssignment,
} from "@/lib/atrio/atrioDb";
import { requestManagerDestinations } from "@/lib/atrio/managerDestinations";
import type { ManagerDestinationDraft } from "@/components/landing/AtrioManagerDistribution";
import { normalizeTemplate8Cover } from "@/lib/landing/template8";
import { AtrioRedirectSection } from "@/components/landing/AtrioRedirectSection";
import { useAppConfirm, useAppPrompt } from "@/components/ui/AppConfirmDialog";
import { PageHeader } from "@/components/ui/PanelPrimitives";
import CustomSelect from "@/components/ui/CustomSelect";

const BASE = "/admin/landings";
const EXTERNAL_INTEGRATION_STEPS: Array<{ title: string; desc: string }> = [
  { title: "1. Endpoint de conversiones", desc: "Enviar Contact al endpoint /functions/v1/conversions?name=CLIENTE." },
  { title: "2. Obtener telefono", desc: "Pedir telefono a landing-phone y guardarlo como telefono_asignado para el CTA." },
  { title: "3. Identificadores", desc: "Generar event_id por click, promo_code unico y external_id persistente." },
  { title: "4. Payload completo", desc: "Enviar Contact con fbp/fbc, utm, external_id, promo_code y event_source_url." },
  { title: "5. Redirect WhatsApp", desc: "Redirigir a wa.me usando telefono_asignado sin bloquear la UX." },
  { title: "6. Deduplicacion", desc: "Aplicar lock anti-rafaga en CTA para evitar eventos duplicados." },
  { title: "7. Pixel + CAPI", desc: "Si usan Pixel Contact, enviar el mismo event_id para deduplicar en Meta." },
];

function buildExternalIntegrationGuide(): string {
  return [
    "INSTRUCCIONES PARA INTEGRAR UNA LANDING EXTERNA CON EL CONSTRUCTOR",
    "",
    "Esta guia explica como integrar una landing externa (frontend propio) con las utilidades del Constructor.",
    "",
    "1) ENDPOINT DE CONVERSIONES",
    "- Toda landing externa debe enviar Contact a:",
    "  https://<tu-proyecto>.supabase.co/functions/v1/conversions?name=<nombre_cliente>",
    "- <nombre_cliente> debe ser exactamente el nombre del cliente en el Constructor.",
    "",
    "2) OBTENER TELEFONO PARA WHATSAPP",
    "- Antes del click en CTA, consultar la funcion landing-phone del cliente para obtener el telefono dinamico.",
    "- Guardar ese valor como telefono_asignado.",
    "- Ese telefono se usa para:",
    "  a) construir el link final de WhatsApp (wa.me/telefono_asignado)",
    "  b) enviarlo dentro del payload Contact.",
    "",
    "3) IDENTIFICADORES QUE DEBE GENERAR LA LANDING",
    "- event_id: UUID unico por click de CTA (un evento Contact = un event_id).",
    "- promo_code: identificador unico por click/contacto (obligatorio).",
    "- external_id: identificador persistente por navegador/usuario (guardar en localStorage).",
    "- event_time: epoch en segundos.",
    "",
    "4) PIXEL + CAPI (DEDUPLICACION)",
    "- Si la landing envia Contact por Pixel (browser), debe usar el MISMO event_id en el payload al Constructor.",
    "- Esto permite que Meta deduplique Pixel + CAPI correctamente.",
    "",
    "5) PAYLOAD RECOMENDADO (COMPLETO)",
    "- Enviar el payload mas completo posible para mejorar matching y trazabilidad.",
    "",
    "{",
    "  \"event_name\": \"Contact\",",
    "  \"event_id\": \"<uuid>\",",
    "  \"event_time\": 1774750000,",
    "  \"external_id\": \"<external_id_persistente>\",",
    "  \"event_source_url\": \"https://tu-dominio.com/ruta\",",
    "  \"email\": \"<email_si_existe>\",",
    "  \"phone\": \"<telefono_si_existe>\",",
    "  \"fn\": \"<nombre_si_existe>\",",
    "  \"ln\": \"<apellido_si_existe>\",",
    "  \"ct\": \"<ciudad_si_existe>\",",
    "  \"st\": \"<provincia_si_existe>\",",
    "  \"zip\": \"<zip_si_existe>\",",
    "  \"country\": \"<pais_si_existe>\",",
    "  \"utm_campaign\": \"<utm_campaign>\",",
    "  \"fbp\": \"<_fbp_cookie>\",",
    "  \"fbc\": \"<_fbc_cookie_o_desde_fbclid>\",",
    "  \"promo_code\": \"<landingTag-random>\",",
    "  \"telefono_asignado\": \"<phone_obtenido_de_landing-phone>\",",
    "  \"landing_name\": \"<nombre_landing>\",",
    "  \"device_type\": \"mobile|tablet|desktop\",",
    "  \"client_ip_address\": \"<ip_real_si_disponible>\",",
    "  \"client_user_agent\": \"<user_agent>\",",
    "  \"test_event_code\": \"<opcional>\"",
    "}",
    "",
    "6) REDIRECCION AL CHAT",
    "- Una vez disparado el envio, redirigir al chat de WhatsApp usando telefono_asignado.",
    "- Recomendado: no bloquear UX por respuestas de red lentas.",
    "",
    "7) ANTI-RAFAGA (NO INFLAR METRICAS)",
    "- Implementar lock en CTA al primer click para evitar multiples envios.",
    "- Mostrar feedback visual: 'Abriendo...' y boton deshabilitado.",
    "- Opcional: dedupe temporal local (ej. 5 minutos por external_id + slug).",
    "",
    "CHECKLIST FINAL",
    "- [ ] El endpoint usa /conversions?name=<cliente> correcto.",
    "- [ ] Se obtiene y usa telefono_asignado.",
    "- [ ] promo_code se genera por click y viaja en payload.",
    "- [ ] event_id de Pixel y CAPI coincide (si usan Pixel).",
    "- [ ] fbp/fbc se envian cuando existen.",
    "- [ ] El CTA no permite rafagas de clicks.",
    "",
    "Si estos puntos se cumplen, la landing externa queda integrada con la misma logica del Constructor.",
  ].join("\n");
}

function seedAtrioAssignments(
  landing: Landing,
  clients: AtrioClient[],
  stored: LandingAtrioAssignment[],
): LandingAtrioAssignment[] {
  if (stored.length > 0 || (landing.config.ctaDestination !== "atrio" && !["template7", "template9"].includes(landing.config.template))) return stored;
  const match = clients.find((client) =>
    client.id === landing.config.atrioClientId ||
    client.atrio_id === landing.config.atrioId ||
    client.slug === landing.config.atrioSlug
  );
  return match ? [{ atrioClientId: match.id, weight: 1 }] : stored;
}

export default function AdminLandingEditarPage() {
  const confirmAction = useAppConfirm();
  const promptAction = useAppPrompt();
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string | undefined;
  const [landing, setLanding] = useState<Landing | null>(null);
  const [savedTemplate6, setSavedTemplate6] = useState(false);
  const [experimentOwner, setExperimentOwner] = useState(false);
  const [template10Enabled, setTemplate10Enabled] = useState<boolean | null>(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [saveError, setSaveError, saveErrorNoticeKey] = useActionMessage<string | null>(null);
  const notify = useActionFeedback();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [gerencias, setGerencias] = useState<Gerencia[]>([]);
  const [workGroups, setWorkGroups] = useState<GerenciaWorkGroup[]>([]);
  const [assignments, setAssignments] = useState<LandingGerenciaAssignment[]>([]);
  const [initialName, setInitialName] = useState<string | null>(null);
  const [urlBase, setUrlBase] = useState<string | null>(null);
  const [clientName, setClientName] = useState<string | null>(null);
  const [ownerUserId, setOwnerUserId] = useState<string | null>(null);
  const [pixelOptions, setPixelOptions] = useState<LandingPixelOption[]>([]);
  const [atrioClients, setAtrioClients] = useState<AtrioClient[]>([]);
  const [pageDrafts, setPageDrafts] = useState<Record<string, ManagerDestinationDraft>>({});
  const savePageDraft = useCallback((draft: ManagerDestinationDraft) => setPageDrafts(current => ({ ...current, [draft.provider]: draft })), []);
  const [managerDraft, setManagerDraft] = useState<ManagerDestinationDraft | null>(null);
  const [atrioAssignments, setAtrioAssignments] = useState<LandingAtrioAssignment[]>([]);
  const [postUrlCopied, setPostUrlCopied] = useState(false);

  useEffect(() => {
    const init = async () => {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();

      if (error || !user || !id) {
        router.replace(BASE);
        return;
      }

      setUserId(user.id);
      try {
        const [found, assigned, assignedAtrio, settings, owner] = await Promise.all([
          fetchLandingById(id),
          fetchLandingGerencias(id),
          fetchLandingAtrioAssignments(id),
          getSettings(),
          supabase.from("landings").select("user_id").eq("id", id).maybeSingle(),
        ]);
        if (!found) {
          router.replace(BASE);
          return;
        }
        setExperimentOwner(user.email?.toLowerCase() === ENTRY_EXPERIMENT_OWNER && owner.data?.user_id === user.id);
        setLanding(found);
        setSavedTemplate6(["template6", "template8"].includes(found.config.template));
        if (!initialName) {
          setInitialName(found.name);
        }
        setAssignments(assigned);
        setUrlBase(settings.url_base ?? null);
        const ownerId = owner.data?.user_id ?? "";
        setTemplate10Enabled(await fetchTemplate10Permission(found.userId).catch(() => null));
        const allGerencias = await fetchGerenciasForAdmin(user.id, found.workspaceCurrency);
        if (ownerId) {
          setOwnerUserId(ownerId);
          setGerencias(allGerencias.filter((g) => g.user_id === ownerId));
          const [groups, clients] = await Promise.all([
            fetchGerenciaWorkGroups(ownerId, found.workspaceCurrency),
            fetchAtrioClients(ownerId, found.workspaceCurrency),
          ]);
          setWorkGroups(groups);
          setAtrioClients(clients);
          setAtrioAssignments(seedAtrioAssignments(found, clients, assignedAtrio));
        } else {
          setGerencias(allGerencias);
          setWorkGroups([]);
          setAtrioClients([]);
          setAtrioAssignments(assignedAtrio);
        }
        if (ownerId) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("nombre")
            .eq("id", ownerId)
            .maybeSingle();
          setClientName(profile?.nombre ?? null);
          setPixelOptions(await loadLandingPixelOptions(supabase, ownerId));
        }
      } catch {
        router.replace(BASE);
        return;
      } finally {
        setReady(true);
      }
    };

    void init();
  }, [router, id, initialName]);

  const setConfig = (updater: React.SetStateAction<LandingThemeConfig>) => {
    setLanding((prev) => {
      if (!prev) return prev;
      const nextConfig =
        typeof updater === "function" ? updater(prev.config) : updater;
      return { ...prev, config: nextConfig };
    });
  };

  const handleSave = async () => {
    if (!landing) return;
    if (saving) return;
    setSaveError(null);
    if (landing.config.template === "template10") {
      setSaving(true);
      try {
        const enabled = await fetchTemplate10Permission(landing.userId);
        setTemplate10Enabled(enabled);
        if (!enabled) {
          setSaveError(TEMPLATE10_PERMISSION_MESSAGE);
          return;
        }
      } catch {
        setTemplate10Enabled(null);
        setSaveError(`${TEMPLATE10_PERMISSION_RETRY_MESSAGE} Intentá de nuevo.`);
        return;
      } finally {
        setSaving(false);
      }
    }
    if (/\s/.test(landing.name)) {
      setSaveError("El nombre no debe contener espacios.");
      return;
    }
    if (!landing.landingTag.trim()) {
      setSaveError("Landing Tag es obligatorio.");
      return;
    }
    if (!/^[a-zA-Z0-9]+$/.test(landing.landingTag)) {
      setSaveError("Landing Tag solo puede contener letras y números, sin espacios.");
      return;
    }
    if (landing.landingType === "external") {
      const domain = landing.externalDomain.trim().toLowerCase();
      if (!domain) {
        setSaveError("El dominio de la landing externa es obligatorio.");
        return;
      }
      const cleaned = domain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
      if (!/^[a-z0-9.-]+$/.test(cleaned)) {
        setSaveError("Dominio externo inválido. Usá solo dominio (ej: mi-landing.com).");
        return;
      }
    }
    let pixelIdToSave = landing.pixelId.trim();
    if (!pixelIdToSave) {
      if (ownerUserId) {
        const { data: cfg } = await supabase
          .from("conversions_config")
          .select("pixel_id")
          .eq("user_id", ownerUserId)
          .maybeSingle();
        pixelIdToSave = String(cfg?.pixel_id ?? "").trim();
      }
    }
    if (!pixelIdToSave) {
      const entered = await promptAction({
        title: "Pixel ID requerido",
        description: "La landing necesita un Pixel ID válido antes de poder guardarse.",
        label: "Pixel ID",
        placeholder: "Ej. 880464554785896",
        confirmLabel: "Usar Pixel ID",
      });
      pixelIdToSave = (entered ?? "").replace(/\D/g, "");
      if (!pixelIdToSave) {
        setSaveError("No se puede guardar sin Pixel ID.");
        return;
      }
      setLanding((prev) => (prev ? { ...prev, pixelId: pixelIdToSave } : prev));
    }
    if (!/^\d+$/.test(pixelIdToSave)) {
      setSaveError("Pixel ID inválido. Debe contener solo números.");
      return;
    }
    if (!isAtrioUrlValidForSave(landing.config)) {
      setSaveError("Seleccioná un cliente Atrio válido para este workspace.");
      return;
    }
    if (landing.config.template === "template8") {
      const cover = normalizeTemplate8Cover(landing.config.template8Cover);
      const providers = [...new Set(cover.cards.slice(0, cover.cardCount).map(card => card.targetProvider))].filter(provider => provider !== "multi_skin");
      if (providers.some(provider => !pageDrafts[provider]?.loaded || !pageDrafts[provider]?.destinations.length)) {
        setSaveError("Elegí al menos un bot de cada plataforma integrada que usen las tarjetas y esperá a que termine de cargar."); return;
      }
    }
    if (["template7", "template9"].includes(landing.config.template) && (!managerDraft?.loaded || managerDraft.provider !== landing.config.targetProvider || !managerDraft.destinations.length)) {
      setSaveError("Elegí al menos un bot para la redirección y esperá a que termine de cargar.");
      return;
    }
    if (
      initialName &&
      initialName.startsWith("Nueva-landing-") &&
      landing.name.trim()
    ) {
      // The same address serves NexoBet landings on the gateways: the name must be free there too.
      try {
        if (await landingNameTakenInNexobet(landing.name.trim())) { setSaveError("Ese nombre ya existe. Elegí otro."); return; }
      } catch (e) { setSaveError(e instanceof Error ? e.message : "No pudimos comprobar el nombre."); return; }
      const ok = await confirmAction({
        title: "Confirmar nombre público",
        description: `La landing se llamará “${landing.name}”. Este nombre se usará en la URL pública y no podrá cambiarse luego.`,
        confirmLabel: "Confirmar nombre",
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const effectivePhoneMode = assignments.some((a) => a.phoneMode === "fair")
        ? "fair"
        : "random";

      const supabaseBase = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? "";
      const conversionsUrl =
        clientName && supabaseBase
          ? `${supabaseBase}/functions/v1/conversions?name=${encodeURIComponent(clientName)}`
          : landing.postUrl;
      const configToSave = withCurrentTemplateSnapshot(landing.config);
      const savesWhatsappAssignments = templateChannel(configToSave.template) === "whatsapp";

      const landingConfig = buildLandingConfig({
        id: landing.id,
        name: landing.name,
        comment: landing.comment,
        workspaceCurrency: landing.workspaceCurrency,
        pixelId: pixelIdToSave,
        postUrl: conversionsUrl,
        landingTag: landing.landingTag,
        config: configToSave,
        phoneMode: effectivePhoneMode,
        updatedAt: undefined,
      });

      if (savesWhatsappAssignments) {
        await assertLandingGerenciasWorkspaceCompatible(
          landing.id,
          assignments,
          landing.workspaceCurrency,
        );
      }

      await updateLanding(landing.id, {
        landingType: landing.landingType,
        workspaceCurrency: landing.workspaceCurrency,
        publishTarget: landing.publishTarget,
        externalDomain: landing.externalDomain
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, "")
          .replace(/\/+$/, ""),
        name: landing.name,
        pixelId: pixelIdToSave,
        gerenciaSelectionMode: landing.gerenciaSelectionMode,
        gerenciaFairCriterion: landing.gerenciaFairCriterion,
        atrioSelectionMode: landing.atrioSelectionMode,
        atrioFairCriterion: landing.atrioFairCriterion,
        phoneMode: effectivePhoneMode,
        phoneKind: landing.phoneKind,
        phoneIntervalStartHour: landing.phoneIntervalStartHour,
        phoneIntervalEndHour: landing.phoneIntervalEndHour,
        postUrl: conversionsUrl,
        landingTag: landing.landingTag,
        comment: landing.comment,
        config: configToSave,
        landingConfig,
      });
      if (savesWhatsappAssignments) await setLandingGerencias(landing.id, assignments);
      if (configToSave.template === "template8") {
        const cover = normalizeTemplate8Cover(configToSave.template8Cover);
        for (const provider of new Set(cover.cards.slice(0, cover.cardCount).map(card => card.targetProvider))) {
          if (provider === "multi_skin") continue;
          const draft = pageDrafts[provider];
          await requestManagerDestinations({ action: "configure", landingId: landing.id, targetProvider: provider, mode: draft.mode, criterion: draft.criterion, destinations: draft.destinations });
        }
      } else if (["template7", "template9"].includes(configToSave.template) && managerDraft) {
        await requestManagerDestinations({ action: "configure", landingId: landing.id, targetProvider: managerDraft.provider,
          mode: managerDraft.mode, criterion: managerDraft.criterion, destinations: managerDraft.destinations });
      } else {
        await setLandingAtrioAssignments(landing.id, atrioAssignments, false);
      }
      await publishLandingChanges({
        landingId: landing.id,
        name: landing.name,
        publishTarget: landing.publishTarget,
        classicBaseUrl: urlBase,
        config: configToSave,
      });
      notify("Landing guardada y publicada.");
      router.push(BASE);
    } catch (e: unknown) {
      const err = e as { code?: string; message?: string };
      if (err?.code === UNIQUE_VIOLATION_CODE) {
        const msg = err.message ?? "";
        if (msg.includes("landing_tag")) {
          setSaveError("Ese Landing Tag ya está en uso. Elegí otro.");
        } else {
          setSaveError("Ese nombre ya existe. Elegí otro.");
        }
      } else {
        setSaveError(e instanceof Error ? e.message : "Error al guardar");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!landing) return;
    const confirmed = await confirmAction({
      title: "Eliminar landing",
      description: `Se eliminará “${landing.name}”. Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar landing",
      danger: true,
    });
    if (!confirmed) return;
    setDeleting(true);
    setSaveError(null);
    try {
      await deleteLanding(landing.id);
      notify("Landing eliminada.");
      router.push(BASE);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Error al eliminar");
    } finally {
      setDeleting(false);
    }
  };

  const handleReset = () => {
    if (!landing) return;
    setLanding((prev) =>
      prev ? { ...prev, config: { ...DEFAULT_CONFIG } } : prev,
    );
  };

  const handleDownloadExternalGuide = () => {
    const content = buildExternalIntegrationGuide();
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "instrucciones-landing-externa.txt";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!ready || !landing) {
    return <LandingBuilderLoading />;
  }
  const usesAtrio = templateChannel(landing.config.template) === "atrio";
  const isDraftLanding = Boolean(
    (initialName && initialName.startsWith("Nueva-landing-")) ||
    !landing.landingTag.trim(),
  );
  const isLandingTagLocked = Boolean(!isDraftLanding);
  const postUrlValue = clientName
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? ""}/functions/v1/conversions?name=${encodeURIComponent(
        clientName,
      )}`
    : landing.postUrl;

  const previewVisible = landing.landingType !== "external";
  return (
    <div className={previewVisible ? "xl:grid xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_360px] xl:grid-rows-[minmax(0,1fr)] xl:gap-6" : ""}>
      <LandingEditorPane label="Edición de la landing" independent={previewVisible} className="min-w-0 flex-1 space-y-8 pb-8 xl:pr-4">
        <ActionNotice noticeKey={saveErrorNoticeKey} message={saveError} tone="error" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href={BASE}
            className="ui-button ui-button-secondary"
          >
            <span className="text-sm" aria-hidden>
              ←
            </span>
            <span>Volver al listado</span>
          </Link>

        </div>
        <PageHeader
          title="Editar landing"
          description="Configurá identidad, publicación, tracking y contenido visual."
        />

        {landing.landingType === "external" && (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h3 className="text-sm font-semibold text-zinc-100">
              Instrucciones para integrar una landing externa
            </h3>
            <div className="mt-3 space-y-2">
              {EXTERNAL_INTEGRATION_STEPS.map((step) => (
                <div key={step.title} className="rounded-lg border border-zinc-800 bg-zinc-950/40 px-3 py-2">
                  <p className="text-xs font-medium text-zinc-200">{step.title}</p>
                  <p className="mt-1 text-[11px] text-zinc-400">{step.desc}</p>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={handleDownloadExternalGuide}
              className="ui-button ui-button-secondary mt-4"
            >
              Descargar indicaciones
            </button>
          </section>
        )}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <h3 className="mb-4 text-sm font-semibold text-zinc-200">Identificación</h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">
                Nombre (solo minúsculas y números)
              </label>
              <input
                type="text"
                value={landing.name}
                onChange={(e) =>
                  setLanding((prev) => {
                    if (!prev) return prev;
                    const raw = e.target.value.toLowerCase();
                    const cleaned = raw.replace(/[^a-z0-9]/g, "");
                    return { ...prev, name: cleaned };
                  })
                }
                disabled={
                  !isDraftLanding
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                placeholder="ej: milanding123"
              />
              <p className="mt-1 text-[11px] text-zinc-500">
                Este nombre se usará como /name en la URL pública. Una vez que
                guardes por primera vez, no se podrá cambiar.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Comentario</label>
              <input
                type="text"
                value={landing.comment}
                onChange={(e) =>
                  setLanding((prev) => (prev ? { ...prev, comment: e.target.value } : prev))
                }
                placeholder="Opcional"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
          </div>
        </section>

        {landing.landingType !== "external" && (
          <PublishTargetSection
            config={landing.config}
            landingName={landing.name}
            publishTarget={landing.publishTarget}
            classicBaseUrl={urlBase}
            onChange={(publishTarget) =>
              setLanding((prev) => (prev ? { ...prev, publishTarget } : prev))
            }
          />
        )}

        {landing.landingType !== "external" && (
          <>
            <LandingUrlParametersCard landingName={landing.name} />
            <CtaDestinationSection config={landing.config} setConfig={setConfig} />
            <LandingTemplateSection config={landing.config} setConfig={setConfig} allowTemplate10={template10Enabled} />
            {experimentOwner && landing.config.template === "template9" && landing.config.ctaDestination === "atrio" &&
              <EntryExperimentCard mask={landing.config.entryExperimentMask} onChange={entryExperimentMask => setConfig(c => ({ ...c, entryExperimentMask }))} />}
          </>
        )}

        {landing.landingType !== "external" && ["template6", "template8"].includes(landing.config.template) && (
          <Template6AnalyticsSection landingId={landing.id} config={landing.config} savedTemplate6={savedTemplate6} />
        )}

        {landing.landingType === "external" && (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <h3 className="mb-4 text-sm font-semibold text-zinc-200">
              Dominio externo
            </h3>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">
                Dominio permitido <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={landing.externalDomain}
                onChange={(e) =>
                  setLanding((prev) =>
                    prev ? { ...prev, externalDomain: e.target.value } : prev,
                  )
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                placeholder="ej: landing.tercero.com"
              />
              <p className="mt-1 text-[11px] text-zinc-500">
                Ingresá solo el dominio (sin https:// ni rutas). Se usa para validar el origen de la landing externa.
              </p>
            </div>
          </section>
        )}

        <CollapsibleSection title="Tracking">
          <div className="space-y-3">
            <LandingMarketCountryField
              config={landing.config}
              setConfig={setConfig}
              workspaceCurrency={landing.workspaceCurrency}
            />
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Pixel ID <span className="text-red-400">*</span></label>
              <CustomSelect
                portal
                value={landing.pixelId}
                onChange={(value) =>
                  setLanding((prev) =>
                    prev ? { ...prev, pixelId: value } : prev,
                  )
                }
                options={[
                  { value: "", label: "Seleccionar pixel" },
                  ...(pixelOptions.some((p) => p.pixel_id === landing.pixelId) || !landing.pixelId ? pixelOptions : [{ pixel_id: landing.pixelId, comment: "" }, ...pixelOptions])
                    .map((pixel) => ({ value: pixel.pixel_id, label: pixel.comment ? `${pixel.pixel_id} (${pixel.comment})` : pixel.pixel_id })),
                ]}
                buttonClassName="h-10 px-3 text-sm"
              />
            </div>
            <LandingPixelSwitches
              config={landing.config}
              selectedPixel={pixelOptions.find(pixel => pixel.pixel_id === landing.pixelId)}
              onMatrixChange={landing.userId === WHATSAPP_LANDING_PILOT_OWNER
                ? metaMatrix => setConfig(previous => ({ ...previous, metaMatrix })) : undefined}
              onChange={(flag, checked) => setLanding((prev) =>
                prev ? { ...prev, config: { ...prev.config, [flag]: checked } } : prev
              )}
            />
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">URL Post <span className="text-red-400">*</span></label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={postUrlValue}
                  disabled
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 disabled:opacity-60 disabled:cursor-not-allowed"
                  placeholder="Se completa automáticamente desde Integraciones"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!postUrlValue) return;
                    await navigator.clipboard.writeText(postUrlValue);
                    setPostUrlCopied(true);
                    window.setTimeout(() => setPostUrlCopied(false), 1200);
                  }}
                  className="ui-control-action inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition"
                  title="Copiar URL Post"
                  aria-label="Copiar URL Post"
                >
                  {postUrlCopied ? (
                    <span className="text-[10px] text-emerald-400">OK</span>
                  ) : (
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Landing Tag <span className="text-red-400">*</span></label>
              <input
                type="text"
                value={landing.landingTag}
                disabled={isLandingTagLocked}
                title={
                  isLandingTagLocked
                    ? "Landing Tag inmutable luego del primer guardado."
                    : undefined
                }
                onChange={(e) =>
                  setLanding((prev) => {
                    if (!prev) return prev;
                    const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "");
                    return { ...prev, landingTag: cleaned };
                  })
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 disabled:cursor-not-allowed disabled:opacity-70"
                placeholder="ej: miLanding123"
                required
              />
            </div>
            <div className="pt-2 border-t border-zinc-800 mt-3">
              <p className="mb-1 text-[11px] font-semibold text-zinc-400">
                Endpoints de esta landing
              </p>
              <p className="text-[11px] text-zinc-500">
                <span className="font-mono text-[11px]">builder-config</span>:{" "}
                <span className="font-mono break-all text-[11px]">
                  /functions/v1/builder-config?name={landing.name}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                <span className="font-mono text-[11px]">landing-phone</span>:{" "}
                <span className="font-mono break-all text-[11px]">
                  /functions/v1/landing-phone?name={landing.name}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                <span className="font-mono text-[11px]">landing-atrio</span>:{" "}
                <span className="font-mono break-all text-[11px]">
                  /functions/v1/landing-atrio?name={landing.name}
                </span>
              </p>
            </div>
          </div>
        </CollapsibleSection>

        {usesAtrio ? (
          <AtrioRedirectSection
            landing={landing}
            setLanding={setLanding}
            atrioClients={atrioClients}
            assignments={atrioAssignments}
            setAssignments={setAtrioAssignments}
            onDraftChange={setManagerDraft}
            onPageDraftChange={savePageDraft}
            createAtrioHref="/admin/atrio"
          />
        ) : (
          <GerenciaRedirectSection
            landing={landing}
            setLanding={setLanding}
            gerencias={gerencias}
            workGroups={workGroups}
            assignments={assignments}
            setAssignments={setAssignments}
            createGerenciasHref="/admin/gerencias"
          />
        )}

        {landing.landingType !== "external" && (
          <LandingEditorForm
            allowTemplate9PlayerPassword={template9PasswordEditorEnabled()}
            showTemplateSection={false}
            config={landing.config}
            setConfig={setConfig}
            onSave={handleSave}
            onReset={handleReset}
            uploadImage={
              userId ? (file) => uploadLandingImage(supabase, userId, file) : undefined
            }
            landingId={landing.id}
            landingName={landing.name}
            comment={landing.comment}
            pixelId={landing.pixelId}
            postUrl={landing.postUrl}
            landingTag={landing.landingTag}
            getPhoneForPreview={usesAtrio ? undefined : async () => {
              try {
                const base =
                  process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? "";
                const apiKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
                if (!base) return null;
                const url = `${base}/functions/v1/landing-phone?name=${encodeURIComponent(
                  landing.name,
                )}`;
                const res = await fetch(url, {
                  headers: apiKey
                    ? {
                        apikey: apiKey,
                        Authorization: `Bearer ${apiKey}`,
                      }
                    : undefined,
                });
                if (!res.ok) return null;
                const j = await res.json();
                const phone = j?.phone;
                return typeof phone === "string" ? phone : null;
              } catch {
                return null;
              }
            }}
          />
        )}
        <LandingEditorActions onDelete={() => void handleDelete()} onSave={() => void handleSave()} deleting={deleting} saving={saving} />
      </LandingEditorPane>
      {previewVisible && (
        <LandingEditorPreview config={landing.config}>
          <GerenciasAssignmentSummary
            assignments={usesAtrio ? [] : assignments}
            gerencias={gerencias}
            selectionMode={landing.gerenciaSelectionMode}
            atrio={usesAtrio ? { config: landing.config, managerDraft, pageDrafts } : undefined}
          />
        </LandingEditorPreview>
      )}
    </div>
  );
}
