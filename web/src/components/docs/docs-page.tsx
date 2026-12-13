import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createRelativeLink } from "fumadocs-ui/mdx";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/spacious/page";
import { cn } from "cn";
import { ArrowUpRight, Pencil } from "lucide-react";
import { getMDXComponents } from "@/components/mdx";
import { type Locale, localePath } from "@/lib/i18n";
import { alternates } from "@/lib/metadata";
import { enterPart } from "@/lib/motion";
import { githubContentUrl } from "@/lib/shared";
import { source } from "@/lib/source";
import { JsonLd } from "@/components/json-ld";
import { docsJsonLd } from "@/lib/structured-data";

const editLabel = { en: "Edit this page on GitHub", fa: "ویرایش این صفحه در گیت‌هاب" } as const;

const FILE_LINK = /\.(?:md|py|sha256|zip|html|json|txt|csv|osm|epw|png|pdf|xml)(?:[?#].*)?$/i;

/** Links to downloads and static files (and `/api/`), which `next/link` must not prefetch. */
function isFileHref(href: string | undefined) {
  return !!href && (href.startsWith("/api/") || FILE_LINK.test(href));
}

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
      <DocsTitle className={cn(enterPart, "text-balance tracking-tight")}>{page.data.title}</DocsTitle>
      <DocsDescription className={cn(enterPart, "mb-0 border-b pb-6 text-pretty motion-safe:delay-75")}>
        {page.data.description}
      </DocsDescription>
      <DocsBody className={cn(enterPart, "motion-safe:delay-150")}>
        <MDX
          components={getMDXComponents({
            // Absolute docs links in a Persian page stay in Persian.
            a: (props) =>
              isFileHref(props.href) ? (
                // A file, not an app route: a plain link, so Next does not prefetch it.
                <a {...props} />
              ) : (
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
      <div className="mt-10 flex border-t border-fd-border pt-5">
        <a
          href={githubContentUrl(`docs/${file}`, "edit")}
          target="_blank"
          rel="noreferrer"
          className="group inline-flex items-center gap-2 rounded-lg border border-fd-border px-3 py-1.5 text-sm text-fd-muted-foreground transition-colors hover:border-fd-primary/40 hover:bg-fd-muted/50 hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary"
        >
          <Pencil aria-hidden className="size-3.5" />
          {editLabel[lang]}
          <ArrowUpRight aria-hidden className="size-3.5 opacity-60 transition-transform group-hover:-translate-y-px group-hover:translate-x-px motion-reduce:transition-none rtl:-scale-x-100" />
        </a>
      </div>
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
