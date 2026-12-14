"use client";

import { useActionMessage, ActionNotice } from "@/components/ui/ActionNotice";
import { useId, useState } from "react";
import { template11CredentialsFields } from "../../../supabase/functions/_shared/whatsapp-landing-pilot";
import type {
  LandingTemplate4ChatConfig,
  LandingTemplate5LiveConfig,
  LandingThemeConfig,
  CtaPositionOption,
  TemplateOption,
} from "@/lib/landing/types";
import { ColorSelect } from "./ColorSelect";
import { ImageUploader } from "./ImageUploader";
import { buildLandingConfig } from "@/lib/landing/buildLandingConfig";
import { normalizeTemplate8Cover, TEMPLATE8_PROVIDER_NAMES } from "@/lib/landing/template8";
import { MULTI_SKIN_CODES, MULTI_SKIN_CATALOG, type MultiSkinCode } from "@/lib/multi-skin-catalog";
import { normalizeTemplate6Cover, TEMPLATE6_CARD_COUNT, template6Lines } from "@/lib/landing/template6";
import {
  switchLandingTemplate,
  withCurrentTemplateSnapshot,
} from "@/lib/landing/templateVariants";
import ModalPortal from "@/components/ui/ModalPortal";
import CustomSelect from "@/components/ui/CustomSelect";
import { templateChannel, templatesForChannel, TEMPLATE10_PERMISSION_MESSAGE, TEMPLATE10_PERMISSION_RETRY_MESSAGE } from "@/lib/landing/channels";
import { CtaDestinationSection } from "./CtaDestinationSection";

interface LandingEditorFormProps {
  config: LandingThemeConfig;
  setConfig: React.Dispatch<React.SetStateAction<LandingThemeConfig>>;
  onSave: () => void;
  onReset: () => void;
  showTemplateSection?: boolean;
  /** Optional utilities remain available in code while hidden in the editor. */
  showUtilityActions?: boolean;
  /** Sube la imagen a Supabase y devuelve la URL pública. Si se pasa, las imágenes se guardan en Storage. */
  uploadImage?: (file: File) => Promise<string>;
  /** Identificación básica de la landing (usada en el JSON exportado). */
  landingId?: string;
  landingName?: string;
  /** Comentario interno de la landing (identificación). */
  comment?: string;
  /** Tracking de la landing. */
  pixelId?: string;
  postUrl?: string;
  landingTag?: string;
  /** Obtiene un número según la config de redirección y devuelve el teléfono para armar wa.me. */
  getPhoneForPreview?: () => Promise<string | null>;
}

function updateConfig(
  setConfig: React.Dispatch<React.SetStateAction<LandingThemeConfig>>,
  patch: Partial<LandingThemeConfig>,
) {
  setConfig((prev) => ({ ...prev, ...patch }));
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={[
        "flex h-6 w-11 items-center rounded-full border px-0.5 transition",
        checked
          ? "border-emerald-400/60 bg-emerald-500/25"
          : "border-zinc-700 bg-zinc-800",
      ].join(" ")}
    >
      <span
        className={[
          "h-5 w-5 rounded-full transition-transform",
          checked ? "translate-x-5 bg-emerald-300" : "translate-x-0 bg-zinc-400",
        ].join(" ")}
      />
    </button>
  );
}

export function CollapsibleSection({
  title,
  defaultOpen,
  keepMounted = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  keepMounted?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-sm font-semibold text-zinc-200 hover:bg-zinc-800/50"
        aria-expanded={open}
      >
        {title}
        <span className="text-zinc-500 transition-transform" aria-hidden>
          {open ? "▼" : "▶"}
        </span>
      </button>
      {(open || keepMounted) && <div hidden={!open} className="space-y-4 border-t border-zinc-800 p-4">{children}</div>}
    </section>
  );
}

const TEMPLATE_OPTIONS: { label: string; value: TemplateOption }[] = [
  { label: "Plantilla 1", value: "template1" },
  { label: "Plantilla 2", value: "template2" },
  { label: "Plantilla 3 (redirect)", value: "template3" },
  { label: "Plantilla 4 (chat)", value: "template4" },
  { label: "Plantilla 5 (live)", value: "template5" },
  { label: "Plantilla 6 (portada)", value: "template6" },
  { label: "Plantilla 7", value: "template7" },
  { label: "Plantilla 8 (Atrio por página)", value: "template8" },
  { label: "Plantilla 9 (registro)", value: "template9" },
  { label: "Plantilla 10", value: "template10" },
  { label: "Plantilla 11", value: "template11" },
];

const LEAD_CAPTURE_DEFAULT_TITLE =
  "Desbloqueá atención personalizada";
const LEAD_CAPTURE_DEFAULT_DESCRIPTION =
  "Completá tus datos o seguí directo a WhatsApp.";

const TEMPLATE4_CHAT_DEFAULTS: LandingTemplate4ChatConfig = {
  profileImageUrl: "",
  backgroundImageUrl: "",
  bubble1Text: "Hola, soy {{name}}, enviame un mensaje y comenzamos ya mismo.",
  bubble2Intro: "Te acompaño en todo el proceso",
  bubble2Item1: "💸 Cargas y retiros las 24hs",
  bubble2Item2: "👤 Atencion personalizada",
  bubble2Item3: "🛡️ Respaldo y mas de 5 anos de experiencia",
  bubble3Text: "Arrancamos? Toca abajo y comenzamos",
};

const TEMPLATE5_LIVE_DEFAULTS: LandingTemplate5LiveConfig = {
  titleText: "ESTA PASANDO\nAHORA MISMO.",
  subtitleText:
    "Un asesor te abre la cuenta en 2 minutos por WhatsApp y te acompaña en todo el proceso...",
  profileImageUrl: "",
  backgroundImageUrl: "",
};

export function LandingTemplateSection({
  config,
  setConfig,
  allowAtrio = true,
  allowTemplate10 = false,
  allowTemplate11 = false,
}: {
  config: LandingThemeConfig;
  setConfig: React.Dispatch<React.SetStateAction<LandingThemeConfig>>;
  allowAtrio?: boolean;
  allowTemplate10?: boolean | null;
  allowTemplate11?: boolean;
}) {
  const template10Locked = config.template === "template10" && !allowTemplate10;
  const options = templatesForChannel(TEMPLATE_OPTIONS, templateChannel(config.template), allowAtrio, allowTemplate10 || template10Locked, allowTemplate11);
  return (
    <CollapsibleSection title="Plantilla" keepMounted>
      <div className="space-y-3">
        <p className="text-xs text-zinc-400">
          Elegí la plantilla de layout que define qué secciones se configuran.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {options.map((opt) => (
            <label
              key={opt.value}
              className="flex flex-1 cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 has-[:disabled]:cursor-not-allowed"
            >
              <input
                type="radio"
                name="landing-template"
                value={opt.value}
                checked={config.template === opt.value}
                disabled={opt.value === "template10" && template10Locked}
                onChange={() =>
                  setConfig((current) => switchLandingTemplate(current, opt.value))
                }
                className="h-3.5 w-3.5 rounded-full border-zinc-500"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
        {!allowAtrio && templateChannel(config.template) === "atrio" ? (
          <p className="text-xs text-amber-300" role="alert">
            Atrio no está habilitado para esta cuenta. Elegí el canal WhatsApp para guardar cambios.
          </p>
        ) : null}
        {allowTemplate10 === null ? (
          <p className="text-xs text-amber-300" role="alert">
            {TEMPLATE10_PERMISSION_RETRY_MESSAGE} {template10Locked ? "Volvé a tocar Guardar para reintentar." : "Volvé a abrir el editor para reintentar."}
          </p>
        ) : template10Locked && (
          <p className="text-xs text-amber-300" role="alert">{TEMPLATE10_PERMISSION_MESSAGE}</p>
        )}
      </div>
    </CollapsibleSection>
  );
}

/**
 * Formulario del dashboard del constructor de landing por secciones.
 * Cada sección es colapsable. El editor ofrece sus acciones en el pie de página.
 */
export function LandingEditorForm({
  config,
  setConfig,
  onSave,
  onReset,
  showTemplateSection = true,
  showUtilityActions = false,
  uploadImage,
  landingId,
  landingName,
  comment,
  pixelId,
  postUrl,
  landingTag,
  getPhoneForPreview,
}: LandingEditorFormProps) {
  const formId = useId();
  const fieldId = (name: string) => `${formId}-${name}`;
  const [probarLoading, setProbarLoading] = useState(false);
  const [probarError, setProbarError, probarErrorNoticeKey] = useActionMessage<string | null>(null);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyOk, setCopyOk] = useState(false);

  const fontSizeOptions = [
    { label: "Muy chico (12px)", value: 12 },
    { label: "Chico (14px)", value: 14 },
    { label: "Normal (16px)", value: 16 },
    { label: "Grande (18px)", value: 18 },
    { label: "Muy grande (22px)", value: 22 },
    { label: "Título (26px)", value: 26 },
    { label: "Título XL (30px)", value: 30 },
  ];

  const ctaPositionOptions: { label: string; value: CtaPositionOption }[] = [
    { label: "Arriba (debajo del logo)", value: "top" },
    {
      label: "Entre título e info (por defecto)",
      value: "between_title_and_info",
    },
    {
      label: "Entre info y texto final",
      value: "between_info_and_badge",
    },
    { label: "Abajo de todo", value: "bottom" },
  ];

  const isTemplate3 = config.template === "template3";
  const isTemplate4 = config.template === "template4";
  const isTemplate5 = config.template === "template5";
  const isTemplate11 = config.template === "template11";
  const isTemplate9 = config.template === "template9" || isTemplate11;
  const isTemplate10 = config.template === "template10";
  const isTemplate8 = config.template === "template8";
  const isTemplate6 = config.template === "template6" || isTemplate8;
  const isTemplate7 = config.template === "template7" || isTemplate8 || isTemplate9;
  const isFixedVisualTemplate =
    config.template === "template4" || config.template === "template5" || isTemplate6;
  const hidesVisualControls = isTemplate3 || isFixedVisualTemplate || isTemplate9 || isTemplate10;
  const template4Chat = {
    ...TEMPLATE4_CHAT_DEFAULTS,
    ...(config.template4Chat ?? {}),
  };
  const template5Live = {
    ...TEMPLATE5_LIVE_DEFAULTS,
    ...(config.template5Live ?? {}),
  };
  const template6Cover = { ...normalizeTemplate6Cover(config.template6Cover), ...(isTemplate8 ? { ...normalizeTemplate8Cover(config.template8Cover), showWhatsAppLogo: false } : {}) };
  const coverKey = isTemplate8 ? "template8Cover" : "template6Cover";
  const readCover = (current: LandingThemeConfig) => isTemplate8 ? normalizeTemplate8Cover(current.template8Cover) : normalizeTemplate6Cover(current.template6Cover);
  const template4CtaText =
    config.ctaText.trim() && config.ctaText !== "Acceder"
      ? config.ctaText
      : "ABRIR WHATSAPP";
  const template4CtaTextColor =
    config.ctaTextColor === "black" ? "white" : config.ctaTextColor;
  const template4CtaBackgroundColor =
    config.ctaBackgroundColor === "gold" ? "whatsapp_green" : config.ctaBackgroundColor;
  const leadCapture = config.leadCapture ?? {
    enabled: false,
    title: LEAD_CAPTURE_DEFAULT_TITLE,
    description: LEAD_CAPTURE_DEFAULT_DESCRIPTION,
    fields: {
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
    },
  };

  const updateLeadCapture = (
    patch: Omit<Partial<LandingThemeConfig["leadCapture"]>, "fields"> & {
      fields?: Partial<LandingThemeConfig["leadCapture"]["fields"]>;
    },
  ) => {
    updateConfig(setConfig, {
      leadCapture: {
        ...leadCapture,
        ...patch,
        fields: {
          ...leadCapture.fields,
          ...(patch.fields ?? {}),
        },
      },
    });
  };

  const updateTemplate4Chat = (
    patch: Partial<LandingTemplate4ChatConfig>,
  ) => {
    updateConfig(setConfig, {
      template4Chat: {
        ...template4Chat,
        ...patch,
      },
    });
  };

  const updateTemplate5Live = (
    patch: Partial<LandingTemplate5LiveConfig>,
  ) => {
    updateConfig(setConfig, {
      template5Live: {
        ...template5Live,
        ...patch,
      },
    });
  };

  const updateTemplate6Cover = (patch: Partial<typeof template6Cover>) => {
    setConfig((current) => ({
      ...current,
      [coverKey]: { ...readCover(current), ...patch },
    }));
  };

  const updateTemplate6Card = (index: number, patch: Partial<(typeof template6Cover.cards)[number]> & { targetProvider?: LandingThemeConfig["targetProvider"]; multiSkinCode?: MultiSkinCode }) => {
    setConfig((current) => {
      const cover = readCover(current);
      return {
        ...current,
        [coverKey]: {
          ...cover,
          cards: cover.cards.map((card, cardIndex) =>
            cardIndex === index ? { ...card, ...patch } : card,
          ),
        },
      };
    });
  };

  const updateTemplate6Line = (field: "headerText" | "footerText", index: number, text: string) => {
    setConfig((current) => {
      const cover = readCover(current);
      const lines = template6Lines(cover[field]);
      lines[index] = text.replace(/[\r\n]/g, "");
      return { ...current, [coverKey]: { ...cover, [field]: lines.join("\n") } };
    });
  };

  const handleProbarAhora = async () => {
    if (!getPhoneForPreview) return;
    setProbarLoading(true);
    setProbarError(null);
    try {
      const phone = await getPhoneForPreview();
      if (!phone) {
        setProbarError("No se pudo obtener un número. Revisá gerencias asignadas y sincronización.");
        return;
      }
      const digits = phone.replace(/\D/g, "");
      if (!digits.length) {
        setProbarError("Número inválido.");
        return;
      }
      window.open(`https://wa.me/${digits}`, "_blank", "noopener,noreferrer");
    } catch {
      setProbarError("Error al obtener el número.");
    } finally {
      setProbarLoading(false);
    }
  };

  const handleExportJson = () => {
    setShowJsonModal(true);
    setCopyOk(false);
  };

  const buildExportPayload = () => {
    return buildLandingConfig({
      id: landingId ?? "",
      name: landingName ?? "",
      comment: comment ?? "",
      pixelId: pixelId ?? "",
      postUrl: postUrl ?? "",
      landingTag: landingTag ?? "",
      config: withCurrentTemplateSnapshot(config),
      phoneMode: undefined,
      updatedAt: undefined,
    });
  };

  const handleCopyJson = async () => {
    try {
      setCopying(true);
      setCopyOk(false);
      const text = JSON.stringify(buildExportPayload(), null, 2);
      await navigator.clipboard.writeText(text);
      setCopyOk(true);
    } catch {
      setCopyOk(false);
    } finally {
      setCopying(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      {showTemplateSection && (
        <><CtaDestinationSection config={config} setConfig={setConfig} /><LandingTemplateSection config={config} setConfig={setConfig} /></>
      )}

      {isTemplate9 && <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-300">El logo y los colores se adaptan a la plataforma seleccionada. La tarjeta conserva el diseño de registro de Plantilla 9.</div>}
      {isTemplate11 && (
        <section className="space-y-3 rounded-xl border border-zinc-800 p-4">
          <h3 className="text-sm font-semibold">Pantalla de credenciales</h3>
          {Object.entries(template11CredentialsFields).map(([key, { label, max, fallback }]) => {
            const field = key as keyof typeof template11CredentialsFields;
            return (
              <label key={field} className="block text-sm font-medium">
                {label}
                <input className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2"
                  maxLength={max} value={config[field] ?? ""}
                  placeholder={fallback}
                  onChange={event => updateConfig(setConfig, { [field]: event.target.value })} />
              </label>
            );
          })}
        </section>
      )}
      {templateChannel(config.template) === "atrio" && <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <label htmlFor={fieldId("cta-meta-event")} className="block text-sm font-semibold">Evento de Meta al tocar el CTA</label>
        <CustomSelect portal id={fieldId("cta-meta-event")} value={config.ctaMetaEvent === "CompleteRegistration" ? "CompleteRegistration" : "Lead"}
          onChange={value => updateConfig(setConfig, { ctaMetaEvent: value === "CompleteRegistration" ? "CompleteRegistration" : "Lead" })}
          options={[{ value: "Lead", label: "Lead" }, { value: "CompleteRegistration", label: "CompleteRegistration" }]}
          className="mt-2" buttonClassName="h-10 bg-zinc-950 px-3 text-sm" />
        <p className="mt-2 text-xs text-zinc-400">Se envía al ingresar un nombre válido y continuar, antes de conocer el resultado de la creación de cuenta. El envío por servidor también respeta los eventos habilitados del píxel.</p>
      </div>}
      {(!hidesVisualControls || isTemplate6 || isTemplate10) && (
        <CollapsibleSection title="CTA">
        <div className="space-y-3">
          <div>
            <label
              htmlFor={fieldId("cta-text")}
              className="block text-xs font-medium text-zinc-400 mb-1"
            >
              Texto del botón
            </label>
            <input
              id={fieldId("cta-text")}
              type="text"
              value={config.ctaText}
              onChange={(e) =>
                updateConfig(setConfig, { ctaText: e.target.value })
              }
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
            />
          </div>
          {!isTemplate10 && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={fieldId("cta-font-size")}
                className="block text-xs font-medium text-zinc-400 mb-1"
              >
                Tamaño de letra del CTA
              </label>
              <CustomSelect
                portal
                id={fieldId("cta-font-size")}
                value={String(config.ctaFontSize)}
                onChange={(value) =>
                  updateConfig(setConfig, {
                    ctaFontSize: Number(value) || config.ctaFontSize,
                  })
                }
                options={fontSizeOptions.map((opt) => ({ value: String(opt.value), label: opt.label }))}
              />
            </div>
            <div className="flex items-end gap-2 pt-1">
              <input
                id={fieldId("cta-bold")}
                type="checkbox"
                checked={config.ctaBold}
                onChange={(e) =>
                  updateConfig(setConfig, { ctaBold: e.target.checked })
                }
                className="h-4 w-4 rounded border-zinc-600 bg-zinc-900"
              />
              <label
                htmlFor={fieldId("cta-bold")}
                className="text-xs font-medium text-zinc-300"
              >
                CTA en negrita
              </label>
            </div>
          </div>
          {isTemplate6 && !isTemplate8 && (
            <label className="flex items-center gap-2 text-xs font-medium text-zinc-300">
              <input
                type="checkbox"
                checked={template6Cover.showWhatsAppLogo}
                onChange={(event) => updateTemplate6Cover({ showWhatsAppLogo: event.target.checked })}
                className="h-4 w-4 rounded border-zinc-600 bg-zinc-900"
              />
              Incluir logo de WhatsApp en los CTA
            </label>
          )}
          {config.template !== "template2" && config.template !== "template7" && !isTemplate8 && !isTemplate6 && (
            <div>
              <label
                htmlFor={fieldId("cta-position")}
                className="block text-xs font-medium text-zinc-400 mb-1"
              >
                Posici?n del CTA
              </label>
              <CustomSelect
                portal
                id={fieldId("cta-position")}
                value={config.ctaPosition}
                onChange={(value) =>
                  updateConfig(setConfig, {
                    ctaPosition: value as CtaPositionOption,
                  })
                }
                options={ctaPositionOptions}
              />
            </div>
          )}
          <ColorSelect
            label="Color del texto del CTA"
            value={config.ctaTextColor}
            onChange={(ctaTextColor) =>
              updateConfig(setConfig, { ctaTextColor })
            }
          />
          <ColorSelect
            label="Color de fondo del CTA"
            value={config.ctaBackgroundColor}
            onChange={(ctaBackgroundColor) =>
              updateConfig(setConfig, { ctaBackgroundColor })
            }
          />
          {config.template !== "template2" && config.template !== "template7" && !isTemplate8 && (
            <ColorSelect
              label="Color del brillo del CTA"
              value={config.ctaGlowColor}
              onChange={(ctaGlowColor) =>
                updateConfig(setConfig, { ctaGlowColor })
              }
            />
          )}
          </>}
          {getPhoneForPreview && (
            <div className="mt-3 space-y-2 rounded-lg border border-zinc-800 bg-[var(--color-bg-3)] px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1">
                  <p className="text-[11px] text-zinc-400">
                    Proba ahora la redirección del CTA usando la configuración
                    actual de esta landing
                    {landingName ? ` (${landingName})` : ""}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleProbarAhora}
                  disabled={probarLoading}
                  className="inline-flex cursor-pointer items-center justify-center rounded-md bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 shadow-sm transition hover:bg-emerald-300 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {probarLoading ? "Probando..." : "Probar ahora"}
                </button>
              </div>
              {probarError && (
                <ActionNotice message={probarError} tone={"error"} noticeKey={probarErrorNoticeKey} />
              )}
            </div>
          )}
        </div>
        </CollapsibleSection>
      )}

      {!hidesVisualControls && (
        <CollapsibleSection title="Multimedia">
        <div className="space-y-6">
          <div className="space-y-4">
            <div>
              <span className="block text-xs font-medium text-zinc-400 mb-2">
                Fondo
              </span>
              <span className="block text-[11px] text-zinc-500 mb-2">
                Elegí cómo se ve el fondo de tu landing (una imagen fija o
                rotando entre varias).
              </span>
              <div className="space-y-3">
                <div>
                  <span className="block text-xs font-medium text-zinc-400 mb-2">
                    Modo
                  </span>
                  <div className="flex gap-4">
                    {(["single", "rotating"] as const).map((mode) => (
                      <label key={mode} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="backgroundMode"
                          value={mode}
                          checked={config.backgroundMode === mode}
                          onChange={() =>
                            updateConfig(setConfig, { backgroundMode: mode })
                          }
                          className="rounded border-zinc-600"
                        />
                        <span className="text-sm text-zinc-300">
                          {mode === "single" ? "Una imagen" : "Rotando"}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <ImageUploader
                  label="Imágenes de fondo"
                  multiple
                  value={config.backgroundImages}
                  onChange={(urls) =>
                    updateConfig(setConfig, { backgroundImages: urls })
                  }
                  onUpload={uploadImage}
                  maxFiles={config.backgroundMode === "rotating" ? 3 : undefined}
                />
                {config.backgroundMode === "rotating" && config.backgroundImages.length > 3 && (
                  <p className="text-[11px] text-amber-400">
                    Esta landing tiene más de 3 imágenes por configuración previa. No se eliminarán automáticamente, pero no podrás agregar nuevas hasta dejar 3 o menos.
                  </p>
                )}
                {config.backgroundMode === "rotating" && (
                  <div>
                    <label
                      htmlFor={fieldId("rotate-hours")}
                      className="block text-xs font-medium text-zinc-400 mb-1"
                    >
                      Rotar cada (horas)
                    </label>
                    <input
                      id={fieldId("rotate-hours")}
                      type="number"
                      min={1}
                      max={168}
                      value={config.rotateEveryHours}
                      onChange={(e) =>
                        updateConfig(setConfig, {
                          rotateEveryHours: Math.max(
                            1,
                            Math.min(168, Number(e.target.value) || 1),
                          ),
                        })
                      }
                      className="w-24 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="border-t border-zinc-800 pt-4">
            <ImageUploader
              label="Logo"
              multiple={false}
              value={config.logoUrl ? [config.logoUrl] : []}
              onChange={(urls) =>
                updateConfig(setConfig, { logoUrl: urls[0] ?? "" })
              }
              onUpload={uploadImage}
            />
          </div>
        </div>
        </CollapsibleSection>
      )}

      {isTemplate6 && (
        <CollapsibleSection title="Portada y tarjetas">
          <div className="space-y-5">
            <div>
              <label htmlFor={fieldId("template6-grid")} className="mb-1 block text-xs font-medium text-zinc-300">
                {isTemplate8 ? "Cantidad de tarjetas" : "Grilla"}
              </label>
              <CustomSelect
                portal
                id={fieldId("template6-grid")}
                value={isTemplate8 ? String(template6Cover.cardCount) : template6Cover.grid}
                onChange={(value) => updateTemplate6Cover(isTemplate8 ? { cardCount: Number(value) } : { grid: value as typeof template6Cover.grid })}
                options={isTemplate8 ? Array.from({ length: 6 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} tarjeta${i ? "s" : ""}` })) : [
                  { value: "2x1", label: "2 columnas × 1 fila" },
                  { value: "2x2", label: "2 columnas × 2 filas" },
                  { value: "2x3", label: "2 columnas × 3 filas" },
                ]}
                buttonClassName="h-10 px-3 text-sm"
              />
            </div>

            <ImageUploader
              label="Imagen de fondo (opcional)"
              value={template6Cover.backgroundImageUrl ? [template6Cover.backgroundImageUrl] : []}
              onChange={(urls) => updateTemplate6Cover({ backgroundImageUrl: urls[0] ?? "" })}
              onUpload={uploadImage}
            />

            {(["headerText", "footerText"] as const).map((field) => (
              <div key={field} className="rounded-lg border border-zinc-800 bg-[var(--color-bg-3)] p-3">
                <p className="mb-2 text-xs font-semibold text-zinc-200">
                  {field === "headerText" ? "Título superior" : "Texto inferior"}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[0, 1].map((index) => (
                    <label key={index} className="block text-xs text-zinc-400">
                      Línea {index + 1}
                      <input
                        type="text"
                        maxLength={60}
                        value={template6Lines(template6Cover[field])[index] ?? ""}
                        onChange={(event) => updateTemplate6Line(field, index, event.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}

            <div>
              <h4 className="mb-2 text-xs font-semibold text-zinc-200">Tarjetas</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                {template6Cover.cards.slice(0, isTemplate8 ? template6Cover.cardCount : TEMPLATE6_CARD_COUNT[template6Cover.grid]).map((card, index) => (
                  <div key={index} className="space-y-3 rounded-xl border border-zinc-700 bg-[var(--color-bg-3)] p-3">
                    <h5 className="text-xs font-semibold text-zinc-200">Tarjeta {index + 1}</h5>
                    {isTemplate8 && <label className="block text-xs text-zinc-400">Página<CustomSelect portal ariaLabel={`Página de tarjeta ${index + 1}`} value={normalizeTemplate8Cover(config.template8Cover).cards[index].targetProvider} onChange={value => updateTemplate6Card(index, { targetProvider: value as LandingThemeConfig["targetProvider"] })} options={Object.entries(TEMPLATE8_PROVIDER_NAMES).map(([value, label]) => ({ value, label }))} /></label>}
                    {isTemplate8 && normalizeTemplate8Cover(config.template8Cover).cards[index].targetProvider === "multi_skin" && (
                      <label className="block text-xs text-zinc-400">Página de Multi Skin
                        <CustomSelect portal ariaLabel={`Página de Multi Skin de tarjeta ${index + 1}`} value={normalizeTemplate8Cover(config.template8Cover).cards[index].multiSkinCode ?? "ganamos_plus"}
                          onChange={value => updateTemplate6Card(index, { multiSkinCode: value as MultiSkinCode })}
                          options={MULTI_SKIN_CODES.map(value => ({ value, label: MULTI_SKIN_CATALOG[value].name }))} />
                      </label>
                    )}
                    <ImageUploader
                      label="Imagen cuadrada"
                      value={card.imageUrl ? [card.imageUrl] : []}
                      onChange={(urls) => updateTemplate6Card(index, { imageUrl: urls[0] ?? "" })}
                      onUpload={uploadImage}
                    />
                    <label className="block text-xs text-zinc-400">
                      Texto bajo la imagen
                      <textarea
                        rows={2}
                        maxLength={90}
                        value={card.text}
                        onChange={(event) => updateTemplate6Card(index, { text: event.target.value })}
                        className="mt-1 w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                      />
                    </label>
                    <label className="block text-xs text-zinc-400">
                      Texto de este CTA (opcional)
                      <input
                        type="text"
                        maxLength={32}
                        value={card.ctaText}
                        placeholder={`Usar «${config.ctaText || "Acceder"}»`}
                        onChange={(event) => updateTemplate6Card(index, { ctaText: event.target.value })}
                        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-3 border-t border-zinc-800 pt-4 sm:grid-cols-3">
              <ColorSelect label="Color del título" value={config.titleColor} onChange={(titleColor) => updateConfig(setConfig, { titleColor })} />
              <ColorSelect label="Color del texto de tarjetas" value={config.subtitleColor} onChange={(subtitleColor) => updateConfig(setConfig, { subtitleColor })} />
              <ColorSelect label="Color del texto inferior" value={config.footerBadgeColor} onChange={(footerBadgeColor) => updateConfig(setConfig, { footerBadgeColor })} />
            </div>
          </div>
        </CollapsibleSection>
      )}

      {isTemplate4 && (
        <CollapsibleSection title="Chat">
          <div className="space-y-5">
            <div className="space-y-2">
              <label
                htmlFor={fieldId("template4-chat-name")}
                className="block text-xs font-medium text-zinc-400"
              >
                Nombre del chat
              </label>
              <input
                id={fieldId("template4-chat-name")}
                type="text"
                value={config.titleLine1}
                onChange={(e) => updateConfig(setConfig, { titleLine1: e.target.value })}
                placeholder="Ej.: Sofía"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
              <p className="text-[11px] text-zinc-500">
                Se muestra en el encabezado y reemplaza {"{{name}}"} en los mensajes. No cambia la URL de la landing.
              </p>
            </div>
            <ImageUploader
              label="Foto de perfil"
              multiple={false}
              value={template4Chat.profileImageUrl ? [template4Chat.profileImageUrl] : []}
              onChange={(urls) =>
                updateTemplate4Chat({ profileImageUrl: urls[0] ?? "" })
              }
              onUpload={uploadImage}
            />
            <p className="text-[11px] text-zinc-500">
              Se usa en la intro y en el avatar del chat.
            </p>

            <div className="space-y-2 border-t border-zinc-800 pt-4">
              <ImageUploader
                label="Fondo del chat"
                multiple={false}
                value={template4Chat.backgroundImageUrl ? [template4Chat.backgroundImageUrl] : []}
                onChange={(urls) =>
                  updateTemplate4Chat({ backgroundImageUrl: urls[0] ?? "" })
                }
                onUpload={uploadImage}
              />
              <p className="text-[11px] text-zinc-500">
                Reemplaza el patrón del área de mensajes.
              </p>
            </div>

            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <label
                htmlFor={fieldId("template4-cta-text")}
                className="block text-xs font-medium text-zinc-400"
              >
                Texto del CTA
              </label>
              <input
                id={fieldId("template4-cta-text")}
                type="text"
                value={template4CtaText}
                onChange={(e) =>
                  updateConfig(setConfig, { ctaText: e.target.value })
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <ColorSelect
                  label="Color texto e icono"
                  value={template4CtaTextColor}
                  onChange={(ctaTextColor) =>
                    updateConfig(setConfig, { ctaTextColor })
                  }
                />
                <ColorSelect
                  label="Color de fondo"
                  value={template4CtaBackgroundColor}
                  onChange={(ctaBackgroundColor) =>
                    updateConfig(setConfig, { ctaBackgroundColor })
                  }
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <label
                htmlFor={fieldId("template4-bubble-1")}
                className="block text-xs font-medium text-zinc-400"
              >
                Burbuja 1
              </label>
              <textarea
                id={fieldId("template4-bubble-1")}
                value={template4Chat.bubble1Text}
                onChange={(e) =>
                  updateTemplate4Chat({ bubble1Text: e.target.value })
                }
                rows={2}
                className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
              <p className="text-[11px] text-zinc-500">
                Podés usar {"{{name}}"} para insertar el Nombre del chat.
              </p>
            </div>

            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <label
                htmlFor={fieldId("template4-bubble-2-intro")}
                className="block text-xs font-medium text-zinc-400"
              >
                Burbuja 2
              </label>
              <input
                id={fieldId("template4-bubble-2-intro")}
                type="text"
                value={template4Chat.bubble2Intro}
                onChange={(e) =>
                  updateTemplate4Chat({ bubble2Intro: e.target.value })
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
              {(
                [
                  ["bubble2Item1", "Ítem 1"],
                  ["bubble2Item2", "Ítem 2"],
                  ["bubble2Item3", "Ítem 3"],
                ] as const
              ).map(([key, label]) => (
                <input
                  key={key}
                  type="text"
                  aria-label={label}
                  value={template4Chat[key]}
                  onChange={(e) =>
                    updateTemplate4Chat({ [key]: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                />
              ))}
            </div>

            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <label
                htmlFor={fieldId("template4-bubble-3")}
                className="block text-xs font-medium text-zinc-400"
              >
                Burbuja 3
              </label>
              <textarea
                id={fieldId("template4-bubble-3")}
                value={template4Chat.bubble3Text}
                onChange={(e) =>
                  updateTemplate4Chat({ bubble3Text: e.target.value })
                }
                rows={2}
                className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
          </div>
        </CollapsibleSection>
      )}

      {isTemplate5 && (
        <CollapsibleSection title="Live">
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <ImageUploader
                  label="Foto de perfil"
                  multiple={false}
                  value={template5Live.profileImageUrl ? [template5Live.profileImageUrl] : []}
                  onChange={(urls) =>
                    updateTemplate5Live({ profileImageUrl: urls[0] ?? "" })
                  }
                  onUpload={uploadImage}
                />
                <p className="text-[11px] text-zinc-500">
                  Se usa en la card del asesor.
                </p>
              </div>
              <div className="space-y-2">
              <ImageUploader
                label="Foto de fondo"
                multiple={false}
                value={template5Live.backgroundImageUrl ? [template5Live.backgroundImageUrl] : []}
                onChange={(urls) =>
                  updateTemplate5Live({ backgroundImageUrl: urls[0] ?? "" })
                }
                onUpload={uploadImage}
              />
              <p className="text-[11px] text-zinc-500">
                Reemplaza el fondo visual de la plantilla.
              </p>
              </div>
            </div>

            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <span className="block text-xs font-medium text-zinc-400">
                Título
              </span>
              <div className="space-y-3">
                {Array.from({ length: 3 }, (_, index) => {
                  const lines = template5Live.titleText.split(/\r?\n/);
                  return (
                    <div key={`template5-title-${index}`}>
                      <label
                        htmlFor={fieldId(`template5-title-${index + 1}`)}
                        className="block text-xs font-medium text-zinc-400 mb-1"
                      >
                        Línea {index + 1}
                      </label>
                      <input
                        id={fieldId(`template5-title-${index + 1}`)}
                        type="text"
                        value={lines[index] ?? ""}
                        onChange={(e) => {
                          const next = [...lines];
                          next[index] = e.target.value;
                          updateTemplate5Live({
                            titleText: next.slice(0, 3).join("\n"),
                          });
                        }}
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                      />
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-zinc-500">
                Hasta 3 líneas. La primera se muestra en blanco y las siguientes en dorado.
              </p>
            </div>

            <div className="space-y-3 border-t border-zinc-800 pt-4">
              <span className="block text-xs font-medium text-zinc-400">
                Subtítulo
              </span>
              <div className="space-y-3">
                {Array.from({ length: 2 }, (_, index) => {
                  const lines = template5Live.subtitleText.split(/\r?\n/);
                  return (
                    <div key={`template5-subtitle-${index}`}>
                      <label
                        htmlFor={fieldId(`template5-subtitle-${index + 1}`)}
                        className="block text-xs font-medium text-zinc-400 mb-1"
                      >
                        Línea {index + 1}
                      </label>
                      <input
                        id={fieldId(`template5-subtitle-${index + 1}`)}
                        type="text"
                        value={lines[index] ?? ""}
                        onChange={(e) => {
                          const next = [...lines];
                          next[index] = e.target.value;
                          updateTemplate5Live({
                            subtitleText: next.slice(0, 2).join("\n"),
                          });
                        }}
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </CollapsibleSection>
      )}

      {(!hidesVisualControls || isTemplate10) && (
        <CollapsibleSection title="Textos">
        <div className="space-y-6">
          <div className="space-y-3">
            <span className="block text-xs font-medium text-zinc-400 mb-1">
              Título
            </span>
            <div className={isTemplate10 ? "" : "grid gap-3 sm:grid-cols-3"}>
              <div className={isTemplate10 ? "grid grid-cols-2 gap-3" : "sm:col-span-2 space-y-3"}>
                {(isTemplate10 ? ["titleLine1", "titleLine2"] as const : ["titleLine1", "titleLine2", "titleLine3"] as const).map((key, index) => (
                  <div key={key} className="min-w-0">
                    <label
                      htmlFor={fieldId(`title-line-${index + 1}`)}
                      className="block text-xs font-medium text-zinc-400 mb-1"
                    >
                      {isTemplate10 ? (index === 0 ? "Primera frase" : "Frase destacada") : `Línea ${index + 1}`}
                    </label>
                    <input
                      id={fieldId(`title-line-${index + 1}`)}
                      type="text"
                      value={config[key]}
                      onChange={(event) => updateConfig(setConfig, { [key]: event.target.value })}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                    />
                  </div>
                ))}
              </div>
              {!isTemplate10 && <div className="space-y-3">
                <div>
                  <label
                    htmlFor={fieldId("title-font-size")}
                    className="block text-xs font-medium text-zinc-400 mb-1"
                  >
                    Tamaño
                  </label>
                  <CustomSelect
                    portal
                    id={fieldId("title-font-size")}
                    value={String(config.titleFontSize)}
                    onChange={(value) =>
                      updateConfig(setConfig, {
                        titleFontSize:
                          Number(value) || config.titleFontSize,
                      })
                    }
                    options={fontSizeOptions.map((opt) => ({ value: String(opt.value), label: opt.label }))}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id={fieldId("title-bold")}
                    type="checkbox"
                    checked={config.titleBold}
                    onChange={(e) =>
                      updateConfig(setConfig, {
                        titleBold: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-zinc-600 bg-zinc-900"
                  />
                  <label
                    htmlFor={fieldId("title-bold")}
                    className="text-xs font-medium text-zinc-300"
                  >
                    Negrita
                  </label>
                </div>
              </div>}
            </div>
            {!isTemplate10 && <div>
              <ColorSelect
                label="Color del título"
                value={config.titleColor}
                onChange={(titleColor) =>
                  updateConfig(setConfig, { titleColor })
                }
              />
            </div>}
          </div>

          <div className="space-y-3 border-t border-zinc-800 pt-4">
            {!isTemplate10 && <span className="block text-xs font-medium text-zinc-400 mb-1">Información</span>}
            <div className="space-y-3">
              {(
                isTemplate10 ? ["subtitleLine1"] as const : ["subtitleLine1", "subtitleLine2", "subtitleLine3"] as const
              ).map((key, i) => (
                <div key={key}>
                  <label
                    htmlFor={fieldId(key)}
                    className="block text-xs font-medium text-zinc-400 mb-1"
                  >
                    {isTemplate10 ? "Información" : `Línea ${i + 1}`}
                  </label>
                  <input
                    id={fieldId(key)}
                    type="text"
                    value={config[key]}
                    onChange={(e) =>
                      updateConfig(setConfig, { [key]: e.target.value })
                    }
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                  />
                </div>
              ))}
              {!isTemplate10 && <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={fieldId("subtitle-font-size")}
                    className="block text-xs font-medium text-zinc-400 mb-1"
                  >
                    Tamaño
                  </label>
                  <CustomSelect
                    portal
                    id={fieldId("subtitle-font-size")}
                    value={String(config.subtitleFontSize)}
                    onChange={(value) =>
                      updateConfig(setConfig, {
                        subtitleFontSize:
                          Number(value) || config.subtitleFontSize,
                      })
                    }
                    options={fontSizeOptions.map((opt) => ({ value: String(opt.value), label: opt.label }))}
                  />
                </div>
                <div className="flex items-end gap-2 pt-1">
                  <input
                    id={fieldId("subtitle-bold")}
                    type="checkbox"
                    checked={config.subtitleBold}
                    onChange={(e) =>
                      updateConfig(setConfig, {
                        subtitleBold: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-zinc-600 bg-zinc-900"
                  />
                  <label
                    htmlFor={fieldId("subtitle-bold")}
                    className="text-xs font-medium text-zinc-300"
                  >
                    Negrita
                  </label>
                </div>
              </div>
              <ColorSelect
                label="Color del texto"
                value={config.subtitleColor}
                onChange={(subtitleColor) =>
                  updateConfig(setConfig, { subtitleColor })
                }
              />
              </>}
            </div>
          </div>

          {!isTemplate7 && !isTemplate10 && <div className="space-y-3 border-t border-zinc-800 pt-4">
            <span className="block text-xs font-medium text-zinc-400 mb-1">
              Texto final (3 líneas)
            </span>
            <div className="space-y-3">
              {(
                [
                  "footerBadgeLine1",
                  "footerBadgeLine2",
                  "footerBadgeLine3",
                ] as const
              ).map((key, i) => (
                <div key={key}>
                  <label
                    htmlFor={fieldId(key)}
                    className="block text-xs font-medium text-zinc-400 mb-1"
                  >
                    Línea {i + 1}
                  </label>
                  <input
                    id={fieldId(key)}
                    type="text"
                    value={config[key]}
                    onChange={(e) =>
                      updateConfig(setConfig, { [key]: e.target.value })
                    }
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100"
                  />
                </div>
              ))}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={fieldId("badge-font-size")}
                    className="block text-xs font-medium text-zinc-400 mb-1"
                  >
                    Tamaño
                  </label>
                  <CustomSelect
                    portal
                    id={fieldId("badge-font-size")}
                    value={String(config.badgeFontSize)}
                    onChange={(value) =>
                      updateConfig(setConfig, {
                        badgeFontSize:
                          Number(value) || config.badgeFontSize,
                      })
                    }
                    options={fontSizeOptions.map((opt) => ({ value: String(opt.value), label: opt.label }))}
                  />
                </div>
                <div className="flex items-end gap-2 pt-1">
                  <input
                    id={fieldId("badge-bold")}
                    type="checkbox"
                    checked={config.badgeBold}
                    onChange={(e) =>
                      updateConfig(setConfig, {
                        badgeBold: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-zinc-600 bg-zinc-900"
                  />
                  <label
                    htmlFor={fieldId("badge-bold")}
                    className="text-xs font-medium text-zinc-300"
                  >
                    Negrita
                  </label>
                </div>
              </div>
              <ColorSelect
                label="Color del badge"
                value={config.footerBadgeColor}
                onChange={(footerBadgeColor) =>
                  updateConfig(setConfig, { footerBadgeColor })
                }
              />
            </div>
          </div>}
        </div>
        </CollapsibleSection>
      )}

      {!hidesVisualControls && !isTemplate7 && (
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Prueba social
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                Activa o desactiva el bloque de prueba social en la landing.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-zinc-400">
                {config.socialProofEnabled ? "Activada" : "Desactivada"}
              </span>
              <ToggleSwitch
                checked={config.socialProofEnabled}
                label="Activar prueba social"
                onChange={(socialProofEnabled) =>
                  updateConfig(setConfig, { socialProofEnabled })
                }
              />
            </div>
          </div>
        </section>
      )}

      {isTemplate7 && <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <h3 className="text-sm font-semibold text-zinc-100">Ingreso a la plataforma</h3>
        <p className="mt-1 text-xs text-zinc-500">Elegí qué sucede después de crear la cuenta en esta landing.</p>
        <div className="mt-3">
          <label className="mb-2 block text-xs text-zinc-300" htmlFor={fieldId("gateway-entry-mode")}>Modo de ingreso</label>
          <CustomSelect portal id={fieldId("gateway-entry-mode")}
            value={config.gatewayEntry?.mode ?? "legacy"}
            onChange={(mode) => {
              if (mode === "direct" || mode === "credentials" || mode === "credentials_manual") updateConfig(setConfig, {
                gatewayEntryFollowsTemplate: false,
                gatewayEntry: { mode, seconds: config.gatewayEntry?.seconds ?? 4 },
              });
            }}
            options={[
              ...(!config.gatewayEntry ? [{ value: "legacy", label: "Conservar configuración actual" }] : []),
              { value: "direct", label: "Ingresar directamente" },
              { value: "credentials", label: "Mostrar usuario y clave con ingreso automático" },
              { value: "credentials_manual", label: "Mostrar usuario y clave y esperar «Continuar»" },
            ]} />
        </div>
        {config.gatewayEntry?.mode === "credentials" && <div className="mt-3">
          <label className="block text-xs text-zinc-300" htmlFor={fieldId("gateway-entry-seconds")}>Ingresar automáticamente después de</label>
          <div className="mt-2 flex items-center gap-2">
            <input id={fieldId("gateway-entry-seconds")} type="number" min={1} max={60} step={1}
              value={config.gatewayEntry.seconds}
              onChange={(event) => updateConfig(setConfig, { gatewayEntryFollowsTemplate: false, gatewayEntry: {
                mode: "credentials", seconds: Math.min(60, Math.max(1, Math.trunc(Number(event.target.value) || 1))),
              } })}
              className="w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100" />
            <span className="text-xs text-zinc-400">segundos</span>
          </div>
          <p className="mt-2 text-xs text-zinc-500">Se muestran el usuario, la clave y el botón Continuar. El cliente puede ingresar antes de que termine la espera.</p>
        </div>}
      </section>}

      {isTemplate7 && (
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Pedir WhatsApp
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                {isTemplate11
                  ? "Agrega un campo opcional para cotejar el número ingresado con el que envía el mensaje."
                  : "Agrega un campo opcional. Si el número argentino es válido, se completa el teléfono del contacto en Atrio."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-zinc-400">
                {config.template7WhatsappEnabled ? "Activado" : "Desactivado"}
              </span>
              <ToggleSwitch
                checked={config.template7WhatsappEnabled === true}
                label="Pedir WhatsApp en Plantilla 7"
                onChange={(template7WhatsappEnabled) =>
                  updateConfig(setConfig, { template7WhatsappEnabled })
                }
              />
            </div>
          </div>
        </section>
      )}

      {(!hidesVisualControls || isTemplate10) && !isTemplate7 && (
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Captura de email</h3>
              <p className="mt-1 text-xs text-zinc-500">
                Agrega un campo opcional de email encima del botón.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-zinc-400">
                {config.emailCaptureEnabled ? "Activada" : "Desactivada"}
              </span>
              <ToggleSwitch
                checked={config.emailCaptureEnabled === true}
                label="Activar captura de email"
                onChange={(emailCaptureEnabled) => updateConfig(setConfig, { emailCaptureEnabled })}
              />
            </div>
          </div>
        </section>
      )}

      {!hidesVisualControls && !isTemplate7 && (
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Captura opcional antes de WhatsApp
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                Muestra un formulario al tocar el CTA. El visitante puede omitirlo y continuar igual.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-zinc-400">
                {leadCapture.enabled ? "Activada" : "Desactivada"}
              </span>
              <ToggleSwitch
                checked={leadCapture.enabled}
                label="Activar captura opcional antes de WhatsApp"
                onChange={(enabled) => updateLeadCapture({ enabled })}
              />
            </div>
          </div>

          {leadCapture.enabled && (
            <div className="mt-4 space-y-4 border-t border-zinc-800 pt-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["firstName", "Nombre"],
                  ["lastName", "Apellido"],
                  ["phone", "Teléfono"],
                  ["email", "Email"],
                ].map(([field, label]) => {
                  const key = field as keyof typeof leadCapture.fields;
                  return (
                    <div
                      key={field}
                      className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[var(--color-bg-3)] px-3 py-2"
                    >
                      <span className="text-xs font-medium text-zinc-300">
                        Pedir {label.toLowerCase()}
                      </span>
                      <ToggleSwitch
                        checked={leadCapture.fields[key] === true}
                        label={`Mostrar campo ${label}`}
                        onChange={(checked) =>
                          updateLeadCapture({
                            fields: { [key]: checked } as Partial<typeof leadCapture.fields>,
                          })
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor={fieldId("lead-capture-title")}
                  className="mb-1 block text-xs font-medium text-zinc-400"
                >
                  Título del modal
                </label>
                <input
                  id={fieldId("lead-capture-title")}
                  type="text"
                  value={leadCapture.title}
                  onChange={(e) => updateLeadCapture({ title: e.target.value })}
                  placeholder={LEAD_CAPTURE_DEFAULT_TITLE}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600"
                />
              </div>

              <div>
                <label
                  htmlFor={fieldId("lead-capture-description")}
                  className="mb-1 block text-xs font-medium text-zinc-400"
                >
                  Descripción del modal
                </label>
                <textarea
                  id={fieldId("lead-capture-description")}
                  value={leadCapture.description}
                  onChange={(e) => updateLeadCapture({ description: e.target.value })}
                  rows={3}
                  placeholder={LEAD_CAPTURE_DEFAULT_DESCRIPTION}
                  className="w-full resize-y rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600"
                />
              </div>
            </div>
          )}
        </section>
      )}

      {!isFixedVisualTemplate && !isTemplate7 && (
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Interacciones
            </h3>
            <p className="mt-1 text-xs text-zinc-500">
              Agrega texto al mensaje prellenado cuando la landing redirige a WhatsApp.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-zinc-400">
              {config.interactionsEnabled ? "Activadas" : "Desactivadas"}
            </span>
            <ToggleSwitch
              checked={config.interactionsEnabled}
              label="Activar interacciones"
              onChange={(interactionsEnabled) =>
                updateConfig(setConfig, { interactionsEnabled })
              }
            />
          </div>
        </div>

        {config.interactionsEnabled && (
          <div className="mt-4">
            <label
              htmlFor={fieldId("whatsapp-prefill")}
              className="mb-1 block text-xs font-medium text-zinc-400"
            >
              Texto para WhatsApp
            </label>
            <textarea
              id={fieldId("whatsapp-prefill")}
              value={config.whatsappPrefillText}
              onChange={(e) =>
                updateConfig(setConfig, { whatsappPrefillText: e.target.value })
              }
              rows={3}
              placeholder="Oportunidad desbloqueada: siguenos en nuestra fan page y reclama tu bono..."
              className="w-full resize-y rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600"
            />
          </div>
        )}
      </section>
      )}

      {/* Acciones */}
      {showUtilityActions && <div className="flex flex-wrap gap-3 border-t border-zinc-800 pt-6">
        <button
          type="button"
          onClick={onReset}
          className="cursor-pointer rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-300 transition hover:bg-zinc-800 active:scale-95"
        >
          Resetear
        </button>
        <button
          type="button"
          onClick={handleExportJson}
          className="cursor-pointer rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-300 transition hover:bg-zinc-800 active:scale-95"
        >
          Exportar JSON
        </button>
      </div>}
      {showJsonModal && (
        <ModalPortal>
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-3">
          <div className="max-h-[80vh] w-full max-w-2xl overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <h2 className="text-sm font-semibold text-zinc-100">
                JSON de configuración de la landing
              </h2>
              <button
                type="button"
                onClick={() => setShowJsonModal(false)}
                className="cursor-pointer rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                Cerrar
              </button>
            </div>
            <div className="flex flex-col gap-3 px-4 py-3">
              <p className="text-[11px] text-zinc-500">
                Este JSON incluye la identificación de la landing,{" "}
                <span className="font-medium">tracking</span> (pixel, URL Post,
                landing tag),{" "}
                <span className="font-medium">background</span>,{" "}
                <span className="font-medium">content</span> (logo, títulos,
                textos), <span className="font-medium">typography</span>,{" "}
                <span className="font-medium">colors</span> (en formato hex) y{" "}
                <span className="font-medium">layout</span> (posición del CTA y
                plantilla), <span className="font-medium">interactions</span>{" "}
                (mensaje prellenado de WhatsApp).
                No incluye la configuración de redirección (gerencias, pesos,
                modo, intervalos).
              </p>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  disabled={copying}
                  className="cursor-pointer rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 transition hover:bg-zinc-200 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {copying ? "Copiando..." : "Copiar JSON"}
                </button>
                {copyOk && (
                  <span className="text-[11px] text-emerald-400">
                    Copiado al portapapeles.
                  </span>
                )}
              </div>
              <div className="max-h-[55vh] overflow-auto rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                <pre className="text-[11px] text-zinc-100">
                  {JSON.stringify(buildExportPayload(), null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </form>
  );
}
