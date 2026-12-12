export const WHATSAPP_LANDING_PILOT_OWNER = "61f91ec8-9fe1-4831-9ab0-ba899f1fedec";

export function usesWhatsAppLandingPilot(ownerId: unknown, template: number, destination?: unknown): boolean {
  return ownerId === WHATSAPP_LANDING_PILOT_OWNER &&
    ([1, 2, 3, 4, 5, 6].includes(template) && destination !== "atrio" || template === 10);
}
