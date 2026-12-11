import type { Metadata } from "next";
import { type Locale, localeConfig, localePath } from "./i18n";
import { appName, author, siteOrigin } from "./shared";

const copy = {
  en: {
    title: "Greenhouse Lab · Greenhouse measures for OpenStudio",
    description:
      "MIT-licensed OpenStudio measures for attached sunspaces and standalone greenhouses. Test thermal mass, shade and summer ventilation, and trace a temperature spike to the hour.",
  },
  fa: {
    title: "Greenhouse Lab · شبیه‌سازی گلخانه در OpenStudio",
    description:
      "مژرهای متن‌باز OpenStudio برای گلخانهٔ مستقل و گلخانهٔ متصل به ساختمان. اثر جرم حرارتی، سایه‌بان و تهویهٔ تابستانی را بسنجید و ساعت اوج دما را پیدا کنید.",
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
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "Greenhouse Lab: greenhouse measures for OpenStudio" }],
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
