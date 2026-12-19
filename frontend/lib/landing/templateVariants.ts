import { TEMPLATE9_DEFAULTS, TEMPLATE10_CTA_TEXT, TEMPLATE10_DEFAULT_TITLE } from "./template9";
import { defaultGatewayEntry } from "./gatewayEntry";
import { DEFAULT_CONFIG } from "./mocks";
import type {
  LandingLeadCaptureConfig,
  LandingTemplate4ChatConfig,
  LandingTemplate5LiveConfig,
  LandingTemplate6CoverConfig,
  LandingTemplateVariantConfig,
  LandingThemeConfig,
  TemplateOption,
} from "./types";
import { normalizeTemplate8Cover } from "./template8";
import { normalizeTemplate6Cover } from "./template6";

function cloneLeadCapture(
  value: LandingLeadCaptureConfig,
): LandingLeadCaptureConfig {
  return {
    ...value,
    fields: { ...value.fields },
  };
}

function cloneTemplate4Chat(
  value: LandingTemplate4ChatConfig | undefined,
): LandingTemplate4ChatConfig | undefined {
  return value ? { ...value } : undefined;
}

function cloneTemplate5Live(
  value: LandingTemplate5LiveConfig | undefined,
): LandingTemplate5LiveConfig | undefined {
  return value ? { ...value } : undefined;
}

function cloneTemplate6Cover(
  value: LandingTemplate6CoverConfig | undefined,
): LandingTemplate6CoverConfig {
  return normalizeTemplate6Cover(value);
}

export function snapshotTemplateVariant(
  config: LandingThemeConfig,
): LandingTemplateVariantConfig {
  return {
    backgroundMode: config.backgroundMode,
    backgroundImages: [...config.backgroundImages],
    rotateEveryHours: config.rotateEveryHours,
    logoUrl: config.logoUrl,
    titleLine1: config.titleLine1,
    titleLine2: config.titleLine2,
    titleLine3: config.titleLine3,
    subtitleLine1: config.subtitleLine1,
    subtitleLine2: config.subtitleLine2,
    subtitleLine3: config.subtitleLine3,
    footerBadgeLine1: config.footerBadgeLine1,
    footerBadgeLine2: config.footerBadgeLine2,
    footerBadgeLine3: config.footerBadgeLine3,
    ctaText: config.ctaText,
    ctaDestination: config.ctaDestination,
    targetProvider: config.targetProvider,
    template7WhatsappEnabled: config.template7WhatsappEnabled,
    ...(config.template === "template9" ? { template9PlayerPasswordEnabled: config.template9PlayerPasswordEnabled === true } : {}),
    multiSkinCode: config.multiSkinCode,
    fontFamily: config.fontFamily,
    titleFontSize: config.titleFontSize,
    subtitleFontSize: config.subtitleFontSize,
    ctaFontSize: config.ctaFontSize,
    badgeFontSize: config.badgeFontSize,
    titleBold: config.titleBold,
    subtitleBold: config.subtitleBold,
    ctaBold: config.ctaBold,
    badgeBold: config.badgeBold,
    ctaPosition: config.ctaPosition,
    titleColor: config.titleColor,
    subtitleColor: config.subtitleColor,
    footerBadgeColor: config.footerBadgeColor,
    ctaTextColor: config.ctaTextColor,
    ctaBackgroundColor: config.ctaBackgroundColor,
    ctaGlowColor: config.ctaGlowColor,
    socialProofEnabled: config.socialProofEnabled,
    emailCaptureEnabled: config.emailCaptureEnabled,
    interactionsEnabled: config.interactionsEnabled,
    whatsappPrefillText: config.whatsappPrefillText,
    leadCapture: cloneLeadCapture(config.leadCapture),
    template4Chat: cloneTemplate4Chat(config.template4Chat),
    template5Live: cloneTemplate5Live(config.template5Live),
    template6Cover: cloneTemplate6Cover(config.template6Cover),
    template8Cover: normalizeTemplate8Cover(config.template8Cover),
  };
}

function globalConfig(config: LandingThemeConfig) {
  return {
    gatewayEntry: config.gatewayEntry,
    marketCountry: config.marketCountry,
    sendContactPixel: config.sendContactPixel,
    metaMatrix: config.metaMatrix,
    sendViewContentPixel: config.sendViewContentPixel ?? false,
    ctaMetaEvent: config.ctaMetaEvent,
    ctaDestination: config.ctaDestination,
    atrioRedirectUrl: config.atrioRedirectUrl,
    atrioClientId: config.atrioClientId,
    atrioId: config.atrioId,
    atrioSlug: config.atrioSlug,
  } satisfies Partial<LandingThemeConfig>;
}

function withTemplate4Defaults(config: LandingThemeConfig): LandingThemeConfig {
  if (config.template !== "template4") return config;

  return {
    ...config,
    ...(!config.ctaText.trim() || config.ctaText === "Acceder"
      ? { ctaText: "ABRIR WHATSAPP" }
      : {}),
    ...(config.ctaTextColor === "black"
      ? { ctaTextColor: "white" as const }
      : {}),
    ...(config.ctaBackgroundColor === "gold"
      ? { ctaBackgroundColor: "whatsapp_green" as const }
      : {}),
  };
}

export function withCurrentTemplateSnapshot(
  config: LandingThemeConfig,
): LandingThemeConfig {
  return {
    ...config,
    ctaDestination: (config.template === "template7" || config.template === "template8" || config.template === "template9") ? "atrio" : "whatsapp",
    templateConfigs: {
      ...(config.templateConfigs ?? {}),
      [config.template]: snapshotTemplateVariant(config),
    },
  };
}

export function switchLandingTemplate(
  config: LandingThemeConfig,
  nextTemplate: TemplateOption,
): LandingThemeConfig {
  if (config.template === nextTemplate) {
    return withCurrentTemplateSnapshot(config);
  }

  const withCurrentSnapshot = withCurrentTemplateSnapshot(config);
  const savedNextVariant = withCurrentSnapshot.templateConfigs?.[nextTemplate];
  const nextConfig: LandingThemeConfig = {
    ...DEFAULT_CONFIG,
    ...config,
    ...(savedNextVariant ?? {}),
    ...globalConfig(config),
    template: nextTemplate,
    ...(config.gatewayEntryFollowsTemplate ? { gatewayEntry: defaultGatewayEntry(nextTemplate) } : {}),
    template9PlayerPasswordEnabled: nextTemplate === "template9" && savedNextVariant?.template9PlayerPasswordEnabled === true,
    ...(nextTemplate === "template9" && !savedNextVariant ? { ...TEMPLATE9_DEFAULTS, template7WhatsappEnabled: false } : {}),
    ...(nextTemplate === "template10" && !savedNextVariant ? {
      ...TEMPLATE9_DEFAULTS,
      titleLine1: TEMPLATE10_DEFAULT_TITLE[0],
      titleLine2: TEMPLATE10_DEFAULT_TITLE[1],
      ctaText: TEMPLATE10_CTA_TEXT,
      socialProofEnabled: false,
    } : {}),
    ...((config.template === "template7" || config.template === "template8" || config.template === "template9") && (nextTemplate !== "template7" && nextTemplate !== "template8" && nextTemplate !== "template9") ? {
      ctaDestination: savedNextVariant?.ctaDestination ?? DEFAULT_CONFIG.ctaDestination,
    } : {}),
    ...((nextTemplate !== "template7" && nextTemplate !== "template8" && nextTemplate !== "template9") ? { ctaDestination: "whatsapp" as const } : {}),
    ...((nextTemplate === "template7" || nextTemplate === "template8" || nextTemplate === "template9") ? {
      ctaDestination: "atrio" as const,
      socialProofEnabled: false,
      emailCaptureEnabled: false,
      leadCapture: { ...config.leadCapture, enabled: false },
    } : {}),
    templateConfigs: withCurrentSnapshot.templateConfigs,
  };

  return withTemplate4Defaults(nextConfig);
}
