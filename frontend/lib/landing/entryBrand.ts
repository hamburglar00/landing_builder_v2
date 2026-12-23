import { isMultiSkinCode } from "../multi-skin-catalog";
import { getMultiSkinBrand } from "../skin-branding";
import { GATEWAY_ENTRY_BRANDS } from "../gateway-entry-transition";

/** Landing-only artwork. The gateway origin, provider and skin stay with the published page. */
export function landingEntryBrand(provider: unknown, skin: unknown, template: unknown) {
  if (provider === "ganamos_net") {
    return { name: "Ganamos", logo: GATEWAY_ENTRY_BRANDS.ganamos_net.logo };
  }
  if (provider !== "multi_skin") return undefined;
  if ((template === 7 || template === 9) && (!skin || skin === "ganamos_plus")) {
    return { name: "Ganamos+", logo: "/ganamos-wordmark.webp" };
  }
  return isMultiSkinCode(skin) ? getMultiSkinBrand(skin) : undefined;
}
