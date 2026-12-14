import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { phoneCountryCodeForWorkspace } from "./market.ts";
import { targetProviderForTemplate7 } from "./provider.ts";
import { publicSkinCode } from "./skin.ts";
import { resolveEffectiveLandingConfig } from "../_shared/effective-landing-config.ts";
import { templateNumberForOption, usesAtrioTemplate, usesBrandedPage } from "../_shared/landing-template.ts";
import { normalizeLandingMetaMatrix, publicLandingMetaRules } from "../_shared/landing-meta-matrix.ts";
import { template11CredentialsCopy, usesWhatsAppLandingPilot, WHATSAPP_LANDING_PILOT_OWNER } from "../_shared/whatsapp-landing-pilot.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// Mapa de colores name -> hex, alineado con el frontend.
const COLOR_MAP: Record<string, string> = {
  white: "#FFFFFF",
  black: "#000000",
  gold: "#FFD700",
  yellow: "#FFF000",
  red: "#FF3B30",
  green: "#1FAF38",
  whatsapp_green: "#25D366",
  blue: "#007BFF",
  cyan: "#00D8FF",
  orange: "#FF8C00",
  pink: "#FF4FC3",
  purple: "#9B59B6",
  gray_light: "#D9D9D9",
  gray_dark: "#4A4A4A",
};

function toHex(color: unknown, fallback: string): string {
  if (typeof color !== "string") return fallback;
  if (color.startsWith("#")) return color;
  return COLOR_MAP[color] ?? fallback;
}

const STORAGE_PUBLIC_SEGMENT = "/storage/v1/object/public/";
const STORAGE_RENDER_PUBLIC_SEGMENT = "/storage/v1/render/image/public/";

function isSupabaseStoragePublicUrl(url: string): boolean {
  return url.includes(STORAGE_PUBLIC_SEGMENT) ||
    url.includes(STORAGE_RENDER_PUBLIC_SEGMENT);
}

function buildOptimizedImageUrl(
  rawUrl: string,
  width = 1280,
  quality = 65,
): string {
  if (!rawUrl) return rawUrl;
  if (!isSupabaseStoragePublicUrl(rawUrl)) return rawUrl;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }

  parsed.pathname = parsed.pathname.replace(
    STORAGE_PUBLIC_SEGMENT,
    STORAGE_RENDER_PUBLIC_SEGMENT,
  );

  if (Number.isFinite(width) && width > 0) {
    parsed.searchParams.set("width", String(Math.round(width)));
  }
  if (Number.isFinite(quality) && quality > 0) {
    parsed.searchParams.set("quality", String(Math.round(quality)));
  }
  return parsed.toString();
}

function buildResponsiveImageSet(rawUrl: string): {
  mobile: string;
  tablet: string;
  desktop: string;
} {
  return {
    mobile: buildOptimizedImageUrl(rawUrl, 640, 60),
    tablet: buildOptimizedImageUrl(rawUrl, 1024, 65),
    desktop: buildOptimizedImageUrl(rawUrl, 1600, 70),
  };
}

function brandTrackingForTemplate(template: number, theme: Record<string, unknown>, publishedSkin?: unknown) {
  if (!usesBrandedPage(template)) return {};
  const provider = targetProviderForTemplate7(theme);
  return {
    target_provider: provider,
    ...(provider === "multi_skin"
      ? { skin_code: publicSkinCode(theme.multiSkinCode, publishedSkin) }
      : template === 10 ? { skin_code: undefined } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function compileTemplate8Cover(value: unknown) {
  const cover = isRecord(value) ? value : {};
  const count = Number(cover.cardCount ?? 4);
  const cardCount = Number.isInteger(count) ? Math.max(1,Math.min(6,count)) : 4;
  const cards = Array.isArray(cover.cards) ? cover.cards : [];
  return { cardCount, backgroundImageUrl: typeof cover.backgroundImageUrl === "string" ? buildOptimizedImageUrl(cover.backgroundImageUrl,960,65) : "",
    headerText: String(cover.headerText ?? "Elegí tu página"),footerText: String(cover.footerText ?? "Te acompañamos en tu chat"),
    cards: Array.from({length:cardCount},(_,i)=>{const card=isRecord(cards[i])?cards[i]:{};return {imageUrl:typeof card.imageUrl==="string"?buildOptimizedImageUrl(card.imageUrl,480,65):"",text:String(card.text||""),ctaText:String(card.ctaText||""),targetProvider:String(card.targetProvider||""),...(card.targetProvider === "multi_skin" ? { multiSkinCode: publicSkinCode(card.multiSkinCode) } : {})};}) };
}

/**
 * API público: devuelve toda la configuración de una landing por su nombre.
 * Uso: GET /functions/v1/builder-config?name=MiLanding
 * Pensado para consumir desde el dominio base al estilo https://url_base/name
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      status: 200,
      headers: corsHeaders,
    });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Solo se permiten GET y POST" }),
      {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  try {
    let name: string | undefined;

    if (req.method === "GET") {
      const url = new URL(req.url);
      name = url.searchParams.get("name")?.trim() || undefined;
    } else {
      const body = await req.json().catch(() => null) as
        | { name?: string | null }
        | null;
      name = body?.name?.trim() || undefined;
    }

    if (!name) {
      return new Response(
        JSON.stringify({
          error: "Falta el nombre de la landing (parámetro 'name').",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({
          error: "Configuración del servidor incompleta.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data, error } = await supabase
      .from("landings")
      .select(
        "id, user_id, workspace_currency, name, pixel_id, phone_mode, phone_kind, phone_interval_start_hour, phone_interval_end_hour, post_url, landing_tag, comment, config, landing_config, updated_at",
      )
      .eq("name", name)
      .maybeSingle();

    if (error) {
      return new Response(
        JSON.stringify({ error: "Error al obtener la landing." }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (!data) {
      return new Response(
        JSON.stringify({ error: "Landing no encontrada." }),
        {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Asegurar que post_url sea SIEMPRE el endpoint de conversiones (nunca Sheet u otra URL).
    const supabaseBase = (Deno.env.get("SUPABASE_URL") ?? "").replace(
      /\/$/,
      "",
    );
    const isWrongUrl = (url: string) =>
      !url ||
      url.includes("script.google.com") ||
      url.includes("docs.google.com") ||
      !url.includes("/conversions?name=");
    let effectivePostUrl = (data.post_url ?? "").trim();
    if (isWrongUrl(effectivePostUrl) && supabaseBase) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("nombre")
        .eq("id", data.user_id)
        .maybeSingle();
      const nombre = (profile?.nombre ?? "").trim();
      if (nombre) {
        effectivePostUrl = `${supabaseBase}/functions/v1/conversions?name=${
          encodeURIComponent(nombre)
        }`;
      }
    }

    const asAny = data as {
      landing_config?: unknown;
      updated_at?: string;
      phone_mode?: "random" | "fair" | null;
    };

    const rawConfig = resolveEffectiveLandingConfig(data.config, asAny.landing_config);
    const storedConfig = isRecord(data.config) ? data.config : {};
    // The private template is enabled only by the exact value guarded by RLS in config.
    const isTemplate10 = isRecord(data.config) && data.config.template === "template10";
    const isTemplate11 = data.user_id === WHATSAPP_LANDING_PILOT_OWNER && storedConfig.template === "template11";
    const legacyTemplate = templateNumberForOption(String(rawConfig.template || "").trim().toLowerCase());
    const configuredTemplate = isTemplate11 ? 11 : isTemplate10 ? 10 : [10, 11].includes(legacyTemplate) ? 1 : legacyTemplate;
    const workspaceCurrency = String(data.workspace_currency ?? "ARS").trim().toUpperCase() === "PYG"
      ? "PYG"
      : "ARS";
    const phoneCountryCode = phoneCountryCodeForWorkspace(workspaceCurrency);

    // Si ya existe landing_config persistido, lo devolvemos pero SIEMPRE inyectamos
    // post_url (effectivePostUrl = conversiones, nunca Sheet) y refrescamos
    // algunos campos desde config para evitar drift de versiones viejas.
    if (asAny.landing_config != null) {
      const cfg = asAny.landing_config as Record<string, unknown>;
      const tracking = (cfg.tracking as Record<string, unknown>) ?? {};
      const typography = (cfg.typography as Record<string, unknown>) ?? {};
      const ctaTypography = (typography.cta as Record<string, unknown>) ?? {};
      const rawBackground = (cfg.background as Record<string, unknown>) ?? {};
      const rawInteractions = (cfg.interactions as Record<string, unknown>) ??
        {};
      const rawLeadCapture = (cfg.leadCapture as Record<string, unknown>) ?? {};
      const rawLeadCaptureFields =
        (rawLeadCapture.fields as Record<string, unknown>) ?? {};
      const rawConfigLeadCapture =
        (rawConfig.leadCapture as Record<string, unknown>) ?? {};
      const rawConfigLeadCaptureFields =
        (rawConfigLeadCapture.fields as Record<string, unknown>) ?? {};
      const layoutTemplate = (cfg.layout as Record<string, unknown> | undefined)?.template;
      const layoutNumber = typeof layoutTemplate === "number" || typeof layoutTemplate === "string"
        ? Number(layoutTemplate)
        : configuredTemplate;
      const useConfiguredTemplate = isTemplate10 || isTemplate11 || usesAtrioTemplate(templateNumberForOption(rawConfig.template));
      const publishedTemplate = useConfiguredTemplate || [10, 11].includes(layoutNumber) ? configuredTemplate : layoutNumber;
      const usesAtrio = usesAtrioTemplate(publishedTemplate);
      const rawImages = Array.isArray(rawBackground.images)
        ? (rawBackground.images as string[])
        : [];
      const merged = {
        ...cfg,
        whatsappPilotDiagnostics: usesWhatsAppLandingPilot(data.user_id, publishedTemplate, storedConfig),
        ...(isTemplate11 ? { content: {
          ...(isRecord(cfg.content) ? cfg.content : {}),
          ...template11CredentialsCopy(storedConfig),
        } } : {}),
        entryExperimentMask: publishedTemplate === 9 ? cfg.entryExperimentMask ?? 0 : 0,
        workspaceCurrency,
        tracking: {
          ...tracking,
          metaMatrix: usesWhatsAppLandingPilot(data.user_id, publishedTemplate, storedConfig)
            ? publicLandingMetaRules(normalizeLandingMetaMatrix(storedConfig.metaMatrix ?? tracking.metaMatrix, publishedTemplate)) : undefined,
          ctaDestination: usesAtrio ? "atrio" : [10, 11].includes(publishedTemplate) ? "whatsapp" : tracking.ctaDestination,
          ...brandTrackingForTemplate(publishedTemplate, rawConfig, tracking.skin_code),
          postUrl: effectivePostUrl,
          phoneCountryCode,
          currency: workspaceCurrency,
          workspaceCurrency,
          sendContactPixel: typeof tracking.sendContactPixel === "boolean"
            ? tracking.sendContactPixel
            : ((rawConfig.sendContactPixel as boolean | undefined) ?? true),
        },
        typography: {
          ...typography,
          fontFamily: "system",
          cta: {
            ...ctaTypography,
            sizePx: (rawConfig.ctaFontSize as number) ??
              (ctaTypography.sizePx as number) ?? 18,
            weight: (rawConfig.ctaBold as boolean | undefined)
              ? 700
              : ((rawConfig.ctaBold as boolean | undefined) === false
                ? 500
                : ((ctaTypography.weight as number) ?? 500)),
          },
        },
        background: {
          ...rawBackground,
          images: rawImages.map((url) => buildOptimizedImageUrl(url)),
          imagesResponsive: rawImages.map((url) =>
            buildResponsiveImageSet(url)
          ),
        },
        ...(publishedTemplate === 8 ? {
          content: {
            ...((cfg.content as Record<string, unknown> | undefined) ?? {}),
            template8: compileTemplate8Cover(
              rawConfig.template8Cover ?? (cfg.content as Record<string, unknown> | undefined)?.template8,
            ),
          },
        } : {}),
        interactions: {
          ...rawInteractions,
          enabled: usesAtrio ? false : typeof rawConfig.interactionsEnabled === "boolean"
            ? rawConfig.interactionsEnabled
            : ((rawInteractions.enabled as boolean | undefined) ?? false),
          whatsappPrefillText: usesAtrio ? "" : typeof rawConfig.whatsappPrefillText === "string"
            ? rawConfig.whatsappPrefillText
            : ((rawInteractions.whatsappPrefillText as string | undefined) ??
              ""),
        },
        leadCapture: {
          ...rawLeadCapture,
          enabled: usesAtrio || [10, 11].includes(publishedTemplate) ? false : typeof rawConfigLeadCapture.enabled === "boolean"
            ? rawConfigLeadCapture.enabled
            : ((rawLeadCapture.enabled as boolean | undefined) ?? false),
          title: typeof rawConfigLeadCapture.title === "string"
            ? rawConfigLeadCapture.title
            : ((rawLeadCapture.title as string | undefined) ?? ""),
          description: typeof rawConfigLeadCapture.description === "string"
            ? rawConfigLeadCapture.description
            : ((rawLeadCapture.description as string | undefined) ?? ""),
          fields: {
            ...rawLeadCaptureFields,
            firstName: typeof rawConfigLeadCaptureFields.firstName === "boolean"
              ? rawConfigLeadCaptureFields.firstName
              : ((rawLeadCaptureFields.firstName as boolean | undefined) ??
                true),
            lastName: typeof rawConfigLeadCaptureFields.lastName === "boolean"
              ? rawConfigLeadCaptureFields.lastName
              : ((rawLeadCaptureFields.lastName as boolean | undefined) ??
                true),
            phone: typeof rawConfigLeadCaptureFields.phone === "boolean"
              ? rawConfigLeadCaptureFields.phone
              : ((rawLeadCaptureFields.phone as boolean | undefined) ?? true),
            email: typeof rawConfigLeadCaptureFields.email === "boolean"
              ? rawConfigLeadCaptureFields.email
              : ((rawLeadCaptureFields.email as boolean | undefined) ?? true),
          },
        },
        ...(usesAtrio || isTemplate11 ? {
          template7Capture: {
            whatsapp: rawConfig.template7WhatsappEnabled === true,
          },
        } : {}),
        emailCapture: {
          enabled: [1, 2, 10].includes(publishedTemplate) && (typeof rawConfig.emailCaptureEnabled === "boolean"
            ? rawConfig.emailCaptureEnabled
            : ((cfg.emailCapture as Record<string, unknown> | undefined)?.enabled === true)),
        },
        layout: {
          ...((cfg.layout as Record<string, unknown> | undefined) ?? {}),
          template: publishedTemplate,
        },
      };
      return new Response(JSON.stringify(merged), {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=10, must-revalidate",
        },
      });
    }

    const themeWithHex = {
      ...rawConfig,
      titleColor: toHex(rawConfig.titleColor, "#FFFFFF"),
      subtitleColor: toHex(rawConfig.subtitleColor, "#FFFFFF"),
      footerBadgeColor: toHex(rawConfig.footerBadgeColor, "#FFD700"),
      ctaTextColor: toHex(rawConfig.ctaTextColor, "#000000"),
      ctaBackgroundColor: toHex(rawConfig.ctaBackgroundColor, "#25D366"),
      ctaGlowColor: toHex(rawConfig.ctaGlowColor, "#000000"),
    } as Record<string, unknown>;
    const templateNumber = configuredTemplate;
    const usesAtrio = usesAtrioTemplate(templateNumber);
    const fixedVisualTemplate = templateNumber === 4 || templateNumber === 5 || usesAtrio;
    const rawImages = (themeWithHex.backgroundImages as string[]) ?? [];

    const payload = {
      schemaVersion: 1,
      whatsappPilotDiagnostics: usesWhatsAppLandingPilot(data.user_id, templateNumber, storedConfig),
      entryExperimentMask: templateNumber === 9 ? (data.config as Record<string, unknown>)?.entryExperimentMask ?? 0 : 0,
      updatedAt: asAny.updated_at ??
        new Date().toISOString(),
      id: data.id,
      name: data.name,
      comment: data.comment ?? "",
      workspaceCurrency,
      tracking: {
        pixelId: data.pixel_id ?? "",
        metaMatrix: usesWhatsAppLandingPilot(data.user_id, templateNumber, storedConfig)
          ? publicLandingMetaRules(normalizeLandingMetaMatrix(storedConfig.metaMatrix, templateNumber)) : undefined,
        postUrl: effectivePostUrl,
        landingTag: data.landing_tag ?? "",
        ctaDestination: usesAtrio || (templateNumber !== 10 && themeWithHex.ctaDestination === "atrio") ? "atrio" : "whatsapp",
        ...brandTrackingForTemplate(templateNumber, rawConfig),
        atrioRedirectUrl: (themeWithHex.atrioRedirectUrl as string) ?? "",
        atrioClientId: (themeWithHex.atrioClientId as string) ?? "",
        atrioId: (themeWithHex.atrioId as string) ?? "",
        atrioSlug: (themeWithHex.atrioSlug as string) ?? "",
        phoneCountryCode,
        currency: workspaceCurrency,
        workspaceCurrency,
        sendContactPixel: (rawConfig.sendContactPixel as boolean | undefined) ??
          true,
      },
      background: {
        mode: (themeWithHex.backgroundMode as string) ?? "single",
        images: rawImages.map((url) => buildOptimizedImageUrl(url)),
        imagesResponsive: rawImages.map((url) => buildResponsiveImageSet(url)),
        rotateEveryHours: (themeWithHex.rotateEveryHours as number) ?? 24,
      },
      content: {
        ...(templateNumber === 8 ? { template8: compileTemplate8Cover(themeWithHex.template8Cover) } : {}),
        logoUrl: (themeWithHex.logoUrl as string) ?? "",
        title: [
          (themeWithHex.titleLine1 as string) ?? "",
          (themeWithHex.titleLine2 as string) ?? "",
          (themeWithHex.titleLine3 as string) ?? "",
        ],
        subtitle: [
          (themeWithHex.subtitleLine1 as string) ?? "",
          (themeWithHex.subtitleLine2 as string) ?? "",
          (themeWithHex.subtitleLine3 as string) ?? "",
        ],
        footerBadge: [
          (themeWithHex.footerBadgeLine1 as string) ?? "",
          (themeWithHex.footerBadgeLine2 as string) ?? "",
          (themeWithHex.footerBadgeLine3 as string) ?? "",
        ],
        ctaText: (themeWithHex.ctaText as string) ?? "",
      },
      typography: {
        fontFamily: "system",
        title: {
          sizePx: (themeWithHex.titleFontSize as number) ?? 28,
          weight: (themeWithHex.titleBold as boolean | undefined) ? 700 : 500,
        },
        subtitle: {
          sizePx: (themeWithHex.subtitleFontSize as number) ?? 16,
          weight: (themeWithHex.subtitleBold as boolean | undefined)
            ? 600
            : 400,
        },
        cta: {
          sizePx: (themeWithHex.ctaFontSize as number) ?? 18,
          weight: (themeWithHex.ctaBold as boolean | undefined) ? 700 : 500,
        },
        badge: {
          sizePx: (themeWithHex.badgeFontSize as number) ?? 12,
          weight: (themeWithHex.badgeBold as boolean | undefined) ? 700 : 400,
        },
      },
      colors: {
        title: themeWithHex.titleColor,
        subtitle: themeWithHex.subtitleColor,
        badge: themeWithHex.footerBadgeColor,
        ctaText: themeWithHex.ctaTextColor,
        ctaBackground: themeWithHex.ctaBackgroundColor,
        ctaGlow: themeWithHex.ctaGlowColor,
      },
      phoneSelection: {
        mode: (data.phone_mode as "random" | "fair" | null) ??
          "random",
      },
      interactions: {
        enabled: fixedVisualTemplate
          ? false
          : ((themeWithHex.interactionsEnabled as boolean | undefined) ??
            false),
        whatsappPrefillText: fixedVisualTemplate
          ? ""
          : ((themeWithHex.whatsappPrefillText as string) ?? ""),
      },
      leadCapture: {
        enabled: fixedVisualTemplate || templateNumber === 10
          ? false
          : (((themeWithHex.leadCapture as Record<string, unknown> | undefined)
            ?.enabled as boolean | undefined) ?? false),
        title:
          ((themeWithHex.leadCapture as Record<string, unknown> | undefined)
            ?.title as string | undefined) ?? "",
        description:
          ((themeWithHex.leadCapture as Record<string, unknown> | undefined)
            ?.description as string | undefined) ?? "",
        fields: {
          firstName:
            (((themeWithHex.leadCapture as Record<string, unknown> | undefined)
              ?.fields as Record<string, unknown> | undefined)
              ?.firstName as boolean | undefined) ?? true,
          lastName:
            (((themeWithHex.leadCapture as Record<string, unknown> | undefined)
              ?.fields as Record<string, unknown> | undefined)
              ?.lastName as boolean | undefined) ?? true,
          phone:
            (((themeWithHex.leadCapture as Record<string, unknown> | undefined)
              ?.fields as Record<string, unknown> | undefined)
              ?.phone as boolean | undefined) ?? true,
          email:
            (((themeWithHex.leadCapture as Record<string, unknown> | undefined)
              ?.fields as Record<string, unknown> | undefined)
              ?.email as boolean | undefined) ?? true,
        },
      },
      ...(usesAtrio ? {
        template7Capture: {
          whatsapp: themeWithHex.template7WhatsappEnabled === true,
        },
      } : {}),
      emailCapture: {
        enabled: [1, 2, 10].includes(templateNumber) && themeWithHex.emailCaptureEnabled === true,
      },
      layout: {
        ctaPosition: (themeWithHex.ctaPosition as
          | "top"
          | "between_title_and_info"
          | "between_info_and_badge"
          | "bottom") ?? "between_title_and_info",
        template: templateNumber,
      },
    };

    // TODO(backfill): persistir este payload en landing_config para esta fila
    // mediante un script de backfill o migración dedicada.

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch (err) {
    console.error(err);
    return new Response(
      JSON.stringify({ error: "Error inesperado." }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
