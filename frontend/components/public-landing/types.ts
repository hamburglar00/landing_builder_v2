import type { LandingTemplate8CoverConfig } from "../../lib/landing/types";
export type PublicLandingConfig = {
  schemaVersion: number;
  gatewayEntry?: import("../../lib/landing/gatewayEntry").GatewayEntry;
  updatedAt: string;
  id: string;
  name: string;
  comment: string;
  workspaceCurrency?: "ARS" | "PYG" | string;
  whatsappPilotDiagnostics?: boolean;
  tracking: {
    pixelId: string;
    postUrl: string;
    landingTag: string;
    sendContactPixel?: boolean;
    metaMatrix?: import("../../../supabase/functions/_shared/landing-meta-matrix").LandingMetaMatrix;
    ctaMetaEvent?: "Lead" | "CompleteRegistration";
    ctaDestination?: "whatsapp" | "atrio" | string;
    target_provider?: "rey_de_ases" | "multi_skin" | "ases_del_norte" | "ganamos_net";
    skin_code?: import("@/lib/multi-skin-catalog").MultiSkinCode;
    atrioRedirectUrl?: string;
    atrioClientId?: string;
    atrioId?: string;
    atrioSlug?: string;
    phoneCountryCode?: string;
    currency?: "ARS" | "PYG" | string;
    workspaceCurrency?: "ARS" | "PYG" | string;
  };
  phoneSelection?: {
    mode: "random" | "fixed" | "fair" | string;
  };
  background?: {
    mode: "single" | "rotating";
    images: string[];
    imagesOriginal?: string[];
    imagesResponsive?: Array<{
      mobile: string;
      tablet: string;
      desktop: string;
    }>;
    rotateEveryHours: number;
  };
  content?: {
    logoUrl: string;
    logoSrcSet?: string;
    logoOriginalUrl?: string;
    title: string[];
    subtitle: string[];
    footerBadgeText?: string;
    footerBadge?: string[];
    ctaText: string;
    template11WhatsappCta?: string;
    template11CredentialsTitle?: string;
    template11CredentialsHelp?: string;
    template4?: {
      profileImageUrl?: string;
      backgroundImageUrl?: string;
      bubble1Text?: string;
      bubble2Intro?: string;
      bubble2Items?: string[];
      bubble3Text?: string;
    };
    template5?: {
      titleText?: string;
      subtitleText?: string;
      profileImageUrl?: string;
      backgroundImageUrl?: string;
    };
    template8?: LandingTemplate8CoverConfig;
    template6?: {
      grid: "2x1" | "2x2" | "2x3";
      showWhatsAppLogo?: boolean;
      backgroundImageUrl?: string;
      headerText: string;
      footerText: string;
      cards: Array<{ imageUrl: string; text: string; ctaText: string }>;
    };
  };
  typography?: {
    fontFamily: "system" | string;
    title: { sizePx: number; weight: number };
    subtitle: { sizePx: number; weight: number };
    cta: { sizePx: number; weight: number };
    badge: { sizePx: number; weight: number };
  };
  colors?: {
    title: string;
    subtitle: string;
    badge: string;
    ctaText: string;
    ctaBackground: string;
    ctaGlow: string;
  };
  socialProof?: {
    enabled?: boolean;
  };
  interactions?: {
    enabled?: boolean;
    whatsappPrefillText?: string;
  };
  leadCapture?: {
    enabled?: boolean;
    title?: string;
    description?: string;
    fields?: {
      firstName?: boolean;
      lastName?: boolean;
      phone?: boolean;
      email?: boolean;
    };
  };
  entryExperimentMask?: number;
  template7Capture?: {
    whatsapp?: boolean;
  };
  emailCapture?: { enabled?: boolean };
  layout: {
    ctaPosition:
      | "top"
      | "between_title_and_info"
      | "between_info_and_badge"
      | "bottom"
      | "below_info"
      | string;
    template?: number;
  };
};

export type PublicLandingPhoneResponse = {
  phone: string;
  landingId: string;
  landingName: string;
  cacheRefreshedAt?: string;
  cacheSource?: string;
  phoneId?: number;
  phoneMode: string;
  gerenciaSelectionMode?: "weighted_random" | "weighted_quota" | "fair";
  assignmentReservationId?: string | null;
  fairCriterion?: string;
  phoneKind: string;
  phoneSelection?: {
    mode?: string;
    criterion?: string;
  };
  gerenciaSelection?: {
    mode?: string;
    criterion?: string;
  };
  gerencia?: {
    id: number;
    externalId: number;
    weight: number;
  };
};
