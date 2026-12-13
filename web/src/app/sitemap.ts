import type { MetadataRoute } from "next";
import { defaultLocale, localePath, locales } from "@/lib/i18n";
import { siteOrigin } from "@/lib/shared";
import { source } from "@/lib/source";

export const dynamic = "force-static";

/**
 * Every indexable page in both languages, each listing its translations and
 * `x-default` (English), as the pages' own `hreflang` links do. The static
 * report pages (`/review`, `/annual`, `/csv`, `/demo`) are `noindex` and left out.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  const paths = ["/", ...source.getPages("en").map((page) => page.url)];

  return paths.flatMap((path) =>
    locales.map((lang) => ({
      url: `${origin}${localePath(lang, path)}`,
      alternates: {
        languages: {
          ...Object.fromEntries(locales.map((other) => [other, `${origin}${localePath(other, path)}`])),
          "x-default": `${origin}${localePath(defaultLocale, path)}`,
        },
      },
    })),
  );
}
