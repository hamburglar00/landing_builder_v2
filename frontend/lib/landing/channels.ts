import type { LandingCtaDestination, TemplateOption } from "./types";
import { templateNumberForOption, usesAtrioTemplate } from "./template-classification";

export const TEMPLATE10_PERMISSION_MESSAGE = "Plantilla 10 no está habilitada para este cliente. Elegí otra plantilla para guardar.";
export const TEMPLATE10_PERMISSION_RETRY_MESSAGE = "No se pudo verificar el permiso de Plantilla 10.";
export function templateChannel(template: string): LandingCtaDestination {
  return usesAtrioTemplate(templateNumberForOption(template)) ? "atrio" : "whatsapp";
}
export function templatesForChannel<T extends { value: TemplateOption }>(options: readonly T[], channel: LandingCtaDestination, allowAtrio: boolean, allowTemplate10 = false, allowTemplate11 = false): T[] {
  return options.filter(option =>
    templateChannel(option.value) === channel &&
    (channel !== "atrio" || allowAtrio) &&
    (option.value !== "template10" || allowTemplate10) &&
    (option.value !== "template11" || allowTemplate11)
  );
}
