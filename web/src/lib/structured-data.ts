import type { Locale } from "./i18n";
import { localePath } from "./i18n";
import { appName, author, packageVersion, repoUrl, siteOrigin } from "./shared";

const person = () => ({
  "@type": "Person",
  name: author.name.en,
  alternateName: author.name.fa,
  url: author.url,
  image: `${siteOrigin()}${author.image}`,
  jobTitle: "Co-founder & CEO, Nothing · Askarzadeh Architecture Studio",
  sameAs: [author.github, author.x],
});

/** schema.org data for the landing page: the software, its author and the site. */
export function siteJsonLd(lang: Locale) {
  const origin = siteOrigin();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: appName,
        alternateName: "OpenStudio Greenhouse Lab",
        applicationCategory: "DesignApplication",
        applicationSubCategory: "Building energy simulation",
        operatingSystem: "Windows, macOS, Linux",
        softwareVersion: packageVersion,
        license: "https://opensource.org/licenses/MIT",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        url: `${origin}${localePath(lang, "/")}`,
        downloadUrl: `${origin}/install.py`,
        installUrl: `${origin}${localePath(lang, "/docs/installation")}`,
        codeRepository: repoUrl,
        softwareRequirements: "OpenStudio Application 1.10 or newer",
        inLanguage: ["en", "fa"],
        keywords: "OpenStudio, EnergyPlus, greenhouse, sunspace, thermal mass, natural ventilation, شبیه‌سازی گلخانه",
        description:
          "Free, open source OpenStudio measures for greenhouses and attached sunspaces: water thermal mass, automatic shade, a smart summer vent and an hourly bilingual performance report.",
        author: person(),
        image: `${origin}/og.png`,
      },
      {
        "@type": "WebSite",
        name: appName,
        url: origin,
        inLanguage: lang,
        publisher: person(),
      },
    ],
  };
}

/** schema.org data for a docs page: the article and its breadcrumb. */
export function docsJsonLd(lang: Locale, page: { title: string; description?: string; url: string }) {
  const origin = siteOrigin();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: page.title,
        description: page.description,
        url: `${origin}${page.url}`,
        inLanguage: lang,
        author: person(),
        isPartOf: { "@type": "WebSite", name: appName, url: origin },
        about: { "@type": "SoftwareApplication", name: appName },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: appName, item: `${origin}${localePath(lang, "/")}` },
          { "@type": "ListItem", position: 2, name: lang === "fa" ? "مستندات" : "Docs", item: `${origin}${localePath(lang, "/docs")}` },
          { "@type": "ListItem", position: 3, name: page.title, item: `${origin}${page.url}` },
        ],
      },
    ],
  };
}
