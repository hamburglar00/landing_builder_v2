export const WHATSAPP_LANDING_PILOT_OWNER = "61f91ec8-9fe1-4831-9ab0-ba899f1fedec";

export const template11CredentialsFields = {
  template11CredentialsTitle: { label: "Título", max: 80, fallback: "¡Cuenta creada!" },
  template11CredentialsHelp: { label: "Texto de ayuda", max: 240, fallback: "Se va a abrir WhatsApp con un mensaje listo. Tocá Enviar para que un asesor pueda ayudarte." },
  template11WhatsappCta: { label: "Botón de WhatsApp", max: 64, fallback: "Hablar con un asesor por WhatsApp" },
} as const;

export function template11CredentialsCopy(config: Record<string, unknown> | undefined) {
  return Object.fromEntries(Object.entries(template11CredentialsFields).map(([field, { max, fallback }]) => {
    const value = config?.[field];
    return [field, (typeof value === "string" && value.trim().slice(0, max)) || fallback];
  })) as Record<keyof typeof template11CredentialsFields, string>;
}

export function usesWhatsAppLandingPilot(ownerId: unknown, template: number, stored: Record<string, unknown>): boolean {
  const storedTemplate = stored.template == null || stored.template === "" ? "template1" : stored.template;
  return ownerId === WHATSAPP_LANDING_PILOT_OWNER && storedTemplate === `template${template}` &&
    ([1, 2, 3, 4, 5, 6].includes(template) && stored.ctaDestination !== "atrio" || template === 10 || template === 11);
}
