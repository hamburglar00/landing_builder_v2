export const WHATSAPP_LANDING_PILOT_OWNER = "61f91ec8-9fe1-4831-9ab0-ba899f1fedec";

export function usesWhatsAppLandingPilot(ownerId: unknown, template: number, stored: Record<string, unknown>): boolean {
  const storedTemplate = stored.template == null || stored.template === "" ? "template1" : stored.template;
  return ownerId === WHATSAPP_LANDING_PILOT_OWNER && storedTemplate === `template${template}` &&
    ([1, 2, 3, 4, 5, 6].includes(template) && stored.ctaDestination !== "atrio" || template === 10 || template === 11);
}
