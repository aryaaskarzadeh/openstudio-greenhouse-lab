import type { Metadata } from "next";
import { type Locale, localeConfig, localePath } from "./i18n";
import { appName, author, siteOrigin } from "./shared";

const copy = {
  en: {
    title: "Greenhouse Lab · Greenhouse tools for OpenStudio",
    description:
      "Free, open source OpenStudio measures for greenhouses and attached sunspaces. Add water storage, an automatic shade and a smart vent, then read a clear report of the hours your plants are too hot or too cold.",
  },
  fa: {
    title: "Greenhouse Lab · ابزارهای گلخانه برای OpenStudio",
    description:
      "مژرهای رایگان و متن‌باز OpenStudio برای گلخانه و گلخانهٔ متصل به ساختمان. ذخیرهٔ آب، سایه‌بان خودکار و دریچهٔ هوشمند اضافه کنید و در یک گزارش روشن ببینید گیاه‌ها چند ساعت بیش از حد گرم یا سرد بوده‌اند.",
  },
} as const;

/** Metadata shared by every page of one language. */
export function rootMetadata(lang: Locale): Metadata {
  const { title, description } = copy[lang];

  return {
    metadataBase: new URL(siteOrigin()),
    title: { default: title, template: `%s | ${appName}` },
    description,
    applicationName: appName,
    authors: [{ name: author.name.en, url: author.url }],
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
    openGraph: {
      type: "website",
      siteName: appName,
      locale: localeConfig[lang].ogLocale,
      title,
      description,
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "Greenhouse Lab: greenhouse tools for OpenStudio" }],
    },
    twitter: { card: "summary_large_image", title, description, creator: "@arya_askarzadeh", images: ["/og.png"] },
    category: "technology",
    robots: process.env.VERCEL_ENV === "preview" ? { index: false } : { index: true, follow: true },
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
