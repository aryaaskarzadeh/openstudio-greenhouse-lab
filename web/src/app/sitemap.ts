import type { MetadataRoute } from "next";
import { localePath, locales } from "@/lib/i18n";
import { siteOrigin } from "@/lib/shared";
import { source } from "@/lib/source";

export const dynamic = "force-static";

/** Every page in both languages, each listing its translation. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  const paths = ["/", ...source.getPages("en").map((page) => page.url)];

  return paths.flatMap((path) =>
    locales.map((lang) => ({
      url: `${origin}${localePath(lang, path)}`,
      alternates: {
        languages: Object.fromEntries(
          locales.map((other) => [other, `${origin}${localePath(other, path)}`]),
        ),
      },
    })),
  );
}
