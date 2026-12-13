import type { Metadata } from "next";
import { type Locale, localeConfig, localePath, locales } from "./i18n";
import { appName, author, siteOrigin } from "./shared";

const copy = {
  en: {
    title: "Greenhouse Lab · Greenhouse tools for OpenStudio",
    // About 155 characters, so search results show it whole.
    description:
      "Free, open source OpenStudio measures for greenhouses and sunspaces: water storage, an automatic shade, a smart vent and a clear report of too-hot hours.",
    imageAlt: "Greenhouse Lab: greenhouse tools for OpenStudio",
  },
  fa: {
    title: "Greenhouse Lab · ابزارهای گلخانه برای OpenStudio",
    description:
      "مژرهای رایگان و متن‌باز OpenStudio برای گلخانه و فضای آفتابی: ذخیرهٔ آب، سایه‌بان خودکار، دریچهٔ هوشمند و گزارشی روشن از ساعت‌های گرم و سرد گیاه.",
    imageAlt: "Greenhouse Lab: ابزارهای گلخانه برای OpenStudio",
  },
} as const;

/**
 * Google Search Console's HTML-tag verification. Set the token Search Console
 * gives as `GOOGLE_SITE_VERIFICATION` in Vercel's environment variables (or
 * verify the domain by DNS instead, which needs nothing here). Without it no
 * tag is written.
 */
function verification(): Metadata["verification"] {
  const google = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  return google ? { google } : undefined;
}

/** Metadata shared by every page of one language. */
export function rootMetadata(lang: Locale): Metadata {
  const { title, description } = copy[lang];

  return {
    metadataBase: new URL(siteOrigin()),
    title: { default: title, template: `%s | ${appName}` },
    description,
    applicationName: appName,
    authors: [{ name: author.name.en, url: author.url }],
    creator: author.name.en,
    publisher: appName,
    keywords: [
      "OpenStudio",
      "EnergyPlus",
      "greenhouse",
      "sunspace",
      "thermal mass",
      "natural ventilation",
      "OpenStudio measure",
      "گلخانه",
      "شبیه‌سازی انرژی",
      "سان‌اسپیس",
      "اپن‌استودیو",
      "انرژی‌پلاس",
      "OpenStudio SketchUp plugin",
      "OpenStudio download",
      "EnergyPlus greenhouse",
    ],
    ...social(lang, { title, description, path: "/", type: "website" }),
    category: "technology",
    robots:
      process.env.VERCEL_ENV === "preview"
        ? { index: false }
        : { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
    verification: verification(),
  };
}

/** `canonical` and `hreflang` for a path that exists in every language. */
export function alternates(lang: Locale, path: string): Metadata["alternates"] {
  return {
    canonical: localePath(lang, path),
    languages: {
      en: localePath("en", path),
      fa: localePath("fa", path),
      "x-default": localePath("en", path),
    },
  };
}

/**
 * Open Graph and Twitter tags for one page. Next.js replaces, not merges, a
 * layout's `openGraph` and `twitter` when a page sets its own, so every page
 * sets them whole through this function.
 */
function social(
  lang: Locale,
  page: { title: string; description?: string; path: string; type: "website" | "article" },
): Pick<Metadata, "openGraph" | "twitter"> {
  const image = { url: "/og.png", width: 1200, height: 630, alt: copy[lang].imageAlt };
  return {
    openGraph: {
      type: page.type,
      siteName: appName,
      url: localePath(lang, page.path),
      locale: localeConfig[lang].ogLocale,
      alternateLocale: locales.filter((other) => other !== lang).map((other) => localeConfig[other].ogLocale),
      title: page.title,
      description: page.description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      creator: "@arya_askarzadeh",
      title: page.title,
      description: page.description,
      images: [image],
    },
  };
}

/** Metadata of a page that exists in every language, at `path` without the `/fa` prefix. */
export function pageMetadata(
  lang: Locale,
  path: string,
  page: { title?: string; description?: string; type?: "website" | "article" } = {},
): Metadata {
  const title = page.title ?? copy[lang].title;
  const description = page.description ?? copy[lang].description;
  return {
    ...(page.title ? { title: page.title } : {}),
    ...(page.description ? { description: page.description } : {}),
    alternates: alternates(lang, path),
    ...social(lang, { title, description, path, type: page.type ?? "website" }),
  };
}
