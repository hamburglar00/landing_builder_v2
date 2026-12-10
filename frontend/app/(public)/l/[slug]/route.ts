import { getCachedLandingPhone } from "@/components/public-landing/getCachedLandingPhone";
import { getPublicLandingConfig } from "@/components/public-landing/getLandingConfig";
import { renderPublicLandingHtml } from "@/components/public-landing/renderPublicLandingHtml";
import { getConstructorLandingBaseUrl } from "@/lib/landing/publicUrls";
import { usesAtrioTemplate } from "@/lib/landing/template-classification";

type RouteContext = {
  params: Promise<{
    slug: string;
  }>;
};

export const revalidate = 15;
export const dynamic = "force-static";

export async function GET(_request: Request, context: RouteContext) {
  const { slug } = await context.params;
  const config = await getPublicLandingConfig(slug);

  if (!config) {
    return new Response("Not found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=0, s-maxage=15",
      },
    });
  }

  // Template 7 always resolves an Atrio advisor and never redirects to WhatsApp.
  // Avoid holding its first byte behind an RPC whose result cannot be consumed.
  const cachedPhone = usesAtrioTemplate(config.layout?.template ?? 0)
    ? null
    : await getCachedLandingPhone(slug);
  const canonicalUrl = new URL(
    `/l/${encodeURIComponent(slug)}`,
    `${getConstructorLandingBaseUrl()}/`,
  ).toString();
  const html = renderPublicLandingHtml({
    slug,
    config,
    cachedPhone,
    canonicalUrl,
  });

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=15, stale-while-revalidate=86400",
    },
  });
}
