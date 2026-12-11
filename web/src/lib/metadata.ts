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
    ],
    openGraph: {
      type: "website",
      siteName: appName,
      locale: localeConfig[lang].ogLocale,
      title,
      description,
      images: [{ url: "/studio.jpg", width: 1536, height: 1024 }],
    },
    twitter: { card: "summary_large_image", title, description },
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
