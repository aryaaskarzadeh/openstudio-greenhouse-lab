import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locale } from "./i18n";
import { localePath } from "./i18n";
import { appName, author, coAuthor, packageVersion, repoUrl, siteOrigin, testedOpenStudio } from "./shared";

/*
 * schema.org data, as JSON-LD. Each node has an `@id` on this site, so pages
 * refer to the same people, site and software instead of repeating them.
 */

const ids = () => {
  const origin = siteOrigin();
  return {
    website: `${origin}/#website`,
    software: `${origin}/#software`,
    arya: `${origin}/#arya-askarzadeh`,
    dimah: `${origin}/#dimah`,
  };
};

const creators = () => [
  {
    "@type": "Person",
    "@id": ids().arya,
    name: author.name.en,
    alternateName: author.name.fa,
    url: author.url,
    image: `${siteOrigin()}${author.image}`,
    jobTitle: "Co-founder & CEO, Nothing · Askarzadeh Architecture Studio",
    sameAs: [author.github, author.x],
  },
  {
    "@type": "Person",
    "@id": ids().dimah,
    name: coAuthor.name.en,
    url: coAuthor.url,
    sameAs: [coAuthor.github],
  },
];

const creatorRefs = () => [{ "@id": ids().arya }, { "@id": ids().dimah }];

const website = (lang: Locale) => ({
  "@type": "WebSite",
  "@id": ids().website,
  name: appName,
  url: `${siteOrigin()}/`,
  inLanguage: ["en", "fa"],
  description:
    lang === "fa"
      ? "ابزارهای رایگان و متن‌باز گلخانه برای OpenStudio"
      : "Free, open source greenhouse tools for OpenStudio",
  creator: creatorRefs(),
  publisher: { "@id": ids().arya },
});

/** schema.org data for the landing page: the software, its creators and the site. */
export function siteJsonLd(lang: Locale) {
  const origin = siteOrigin();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "@id": ids().software,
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
        author: creatorRefs(),
        creator: creatorRefs(),
        image: `${origin}/og.png`,
      },
      website(lang),
      ...creators(),
    ],
  };
}

/** schema.org data for a docs page: the article and its breadcrumb. */
export function docsJsonLd(lang: Locale, page: { title: string; description?: string; url: string }) {
  const origin = siteOrigin();
  const docsUrl = localePath(lang, "/docs");
  const crumbs = [
    { name: appName, url: localePath(lang, "/") },
    { name: lang === "fa" ? "مستندات" : "Docs", url: docsUrl },
    // The docs index is the "Docs" crumb itself.
    ...(page.url === docsUrl ? [] : [{ name: page.title, url: page.url }]),
  ];

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        headline: page.title,
        description: page.description,
        url: `${origin}${page.url}`,
        mainEntityOfPage: `${origin}${page.url}`,
        inLanguage: lang,
        image: `${origin}/og.png`,
        author: creatorRefs(),
        publisher: { "@id": ids().arya },
        isPartOf: { "@id": ids().website },
        about: { "@id": ids().software },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: crumb.name,
          item: `${origin}${crumb.url}`,
        })),
      },
      website(lang),
      { "@type": "SoftwareApplication", "@id": ids().software, name: appName, url: `${origin}/` },
      ...creators(),
    ],
  };
}

/**
 * The questions of the FAQ page (`content/docs/faq*.mdx`), read from its
 * `<Accordion title="…">` blocks at build time, with the answers as plain text.
 */
export function faqEntries(lang: Locale): { question: string; answer: string }[] {
  const file = join(process.cwd(), "content", "docs", lang === "en" ? "faq.mdx" : `faq.${lang}.mdx`);
  const mdx = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const tested = testedOpenStudio[lang].replace(/[⁦-⁩]/g, "");

  return [...mdx.matchAll(/<Accordion title="([^"]+)"[^>]*>([\s\S]*?)<\/Accordion>/g)].map(([, question, body]) => ({
    question,
    answer: body
      .replace(/<TestedOpenStudio[^>]*\/>/g, tested)
      .replace(/```[a-z]*\n([\s\S]*?)```/g, "$1")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|`/g, "")
      .replace(/<[^>]+>/g, "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
  }));
}

/** schema.org `FAQPage` for the FAQ page; its answers are on the page, in accordions. */
export function faqJsonLd(lang: Locale, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    url: `${siteOrigin()}${url}`,
    inLanguage: lang,
    mainEntity: faqEntries(lang).map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}
