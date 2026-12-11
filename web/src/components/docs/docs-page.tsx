import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createRelativeLink } from "fumadocs-ui/mdx";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  EditOnGitHub,
} from "fumadocs-ui/layouts/spacious/page";
import { cn } from "cn";
import { getMDXComponents } from "@/components/mdx";
import { type Locale, localePath } from "@/lib/i18n";
import { alternates } from "@/lib/metadata";
import { enterPart } from "@/lib/motion";
import { githubContentUrl } from "@/lib/shared";
import { source } from "@/lib/source";
import { JsonLd } from "@/components/json-ld";
import { docsJsonLd } from "@/lib/structured-data";

const editLabel = { en: "Edit this page on GitHub", fa: "ویرایش این صفحه در گیت‌هاب" } as const;

/**
 * A docs page in one language, after dimah-s3's docs page: the title, the
 * description, then the body, each entering in turn.
 */
export async function DocsPageView({ lang, slug }: { lang: Locale; slug?: string[] }) {
  const page = source.getPage(slug, lang);
  if (!page) notFound();

  const { body: MDX, toc } = await page.data.load();
  const file = page.path;
  const RelativeLink = createRelativeLink(source, page);

  return (
    <DocsPage toc={toc} full={page.data.full}>
      <JsonLd data={docsJsonLd(lang, { title: page.data.title, description: page.data.description, url: page.url })} />
      <DocsTitle className={enterPart}>{page.data.title}</DocsTitle>
      <DocsDescription className={cn(enterPart, "mb-0 border-b pb-6 motion-safe:delay-75")}>
        {page.data.description}
      </DocsDescription>
      <DocsBody className={cn(enterPart, "motion-safe:delay-150")}>
        <MDX
          components={getMDXComponents({
            // Absolute docs links in a Persian page stay in Persian.
            a: (props) => (
              <RelativeLink
                {...props}
                href={
                  lang !== "en" && props.href?.startsWith("/docs")
                    ? localePath(lang, props.href)
                    : props.href
                }
              />
            ),
          })}
        />
      </DocsBody>
      <EditOnGitHub href={githubContentUrl(`docs/${file}`, "edit")} className="mt-4">
        {editLabel[lang]}
      </EditOnGitHub>
    </DocsPage>
  );
}

export function docsStaticParams(lang: Locale) {
  return source
    .generateParams()
    .filter((params) => (params as { lang?: string }).lang === lang)
    .map(({ slug }) => ({ slug }));
}

export function docsMetadata(lang: Locale, slug?: string[]): Metadata {
  const page = source.getPage(slug, lang);
  if (!page) notFound();
  const path = page.url.replace(/^\/fa(?=\/|$)/, "");

  return {
    title: page.data.title,
    description: page.data.description,
    alternates: alternates(lang, path),
    openGraph: { title: page.data.title, description: page.data.description, type: "article", images: [{ url: "/og.png", width: 1200, height: 630 }] },
  };
}
