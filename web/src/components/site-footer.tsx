import { Fragment, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { getDictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { appName, author, coAuthor, issuesUrl, repoUrl } from "@/lib/shared";

const focusRing =
  "rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary";

// On phones each link gets a taller hit area (py-1.5); from `sm` the list's
// own spacing takes over.
const linkClass = `group inline-flex items-center gap-1 py-1.5 transition-colors hover:text-fd-foreground sm:py-0 ${focusRing}`;

/** The small links of the bottom row: underlined so they read as links at text-xs. */
const legalClass = `inline-block py-1.5 underline decoration-fd-border underline-offset-4 transition-colors hover:text-fd-foreground hover:decoration-fd-primary sm:py-0 ${focusRing}`;

/**
 * - `route`: a page of this Next.js app, prefetched by `next/link`.
 * - `file`: a static file beside the app (`review.html`, `notices.txt`). A plain
 *   anchor, so Next does not prefetch a route that does not exist.
 * - `external`: another site, in a new tab, with no opener and no referrer.
 */
type Kind = "route" | "file" | "external";

type Item = { label: string; href: string; kind: Kind };

function FooterLink({
  href,
  kind,
  className = linkClass,
  arrow = className === linkClass,
  children,
}: {
  href: string;
  kind: Kind;
  className?: string;
  arrow?: boolean;
  children: ReactNode;
}) {
  if (kind === "route") {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  if (kind === "file") {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      {arrow ? (
        <ArrowUpRight
          aria-hidden
          strokeWidth={1.75}
          className="size-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 rtl:-scale-x-100"
        />
      ) : null}
    </a>
  );
}

function Column({
  title,
  className,
  listClassName = "space-y-0.5 sm:space-y-3",
  children,
}: {
  title: string;
  className?: string;
  listClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <h2 className="text-sm font-medium text-fd-foreground">{title}</h2>
      <ul className={`mt-2 text-sm text-fd-muted-foreground sm:mt-4 ${listClassName}`}>{children}</ul>
    </div>
  );
}

function Links({ items }: { items: Item[] }) {
  return items.map((item) => (
    <li key={item.href}>
      <FooterLink href={item.href} kind={item.kind}>
        {item.label}
      </FooterLink>
    </li>
  ));
}

/** The footer of the landing page, after dimah-s3's: brand, link columns, creators. */
export function SiteFooter({ lang }: { lang: Locale }) {
  const dict = getDictionary(lang);
  const t = dict.footer;
  const path = (p: string) => localePath(lang, p);
  const thisYear = String(new Date().getFullYear());
  const year = lang === "fa" ? thisYear.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d] as string) : thisYear;

  const product: Item[] = [
    { label: t.links.docs, href: path("/docs"), kind: "route" },
    { label: t.links.openstudio, href: path("/docs/openstudio"), kind: "route" },
    { label: dict.nav.downloads, href: path("/docs/downloads#greenhouse-lab"), kind: "route" },
    { label: t.links.report, href: `/review.html?lang=${lang}`, kind: "file" },
    { label: dict.nav.annual, href: `/annual.html?lang=${lang}`, kind: "file" },
  ];
  const project: Item[] = [
    { label: t.links.faq, href: path("/docs/faq"), kind: "route" },
    { label: t.links.changelog, href: path("/docs/changelog"), kind: "route" },
    { label: t.links.support, href: path("/docs/support"), kind: "route" },
    { label: t.links.github, href: repoUrl, kind: "external" },
    { label: t.links.issues, href: issuesUrl, kind: "external" },
  ];
  // Each creator: the name to their website, then their profiles.
  const creators = [
    {
      name: author.name[lang],
      url: author.url,
      profiles: [
        { label: t.links.github, href: author.github },
        { label: t.x, href: author.x },
      ],
    },
    {
      name: coAuthor.name[lang],
      url: coAuthor.url,
      profiles: [{ label: t.links.github, href: coAuthor.github }],
    },
  ];

  return (
    <footer className="border-t border-fd-border bg-fd-card/40">
      <div className="mx-auto w-full max-w-6xl px-6 pt-12 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pt-16">
        {/* Phones: brand, then Product and Project side by side, then the creators. */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:gap-10 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-8">
          <div className="col-span-2 max-w-sm lg:col-span-1 lg:max-w-xs">
            <div className="flex items-center gap-2">
              <Logo />
              <span className="font-semibold text-fd-foreground" dir="ltr">
                {appName}
              </span>
            </div>
            <p className="mt-4 text-sm leading-6 text-pretty text-fd-muted-foreground">
              <bdi>{dict.hero.tagline}</bdi>. <bdi>{t.rights}</bdi>
            </p>
          </div>

          <Column title={t.product}>
            <Links items={product} />
          </Column>

          <Column title={t.project}>
            <Links items={project} />
          </Column>

          <Column title={t.author} className="col-span-2 sm:col-span-1">
            {creators.map((c) => (
              <li key={c.url} className="flex flex-wrap items-center gap-x-3 sm:block">
                <FooterLink href={c.url} kind="external">
                  <bdi>{c.name}</bdi>
                </FooterLink>
                <span className="flex gap-x-3 text-xs sm:mt-1">
                  {c.profiles.map((p) => (
                    <FooterLink key={p.href} href={p.href} kind="external" arrow={false}>
                      {p.label}
                    </FooterLink>
                  ))}
                </span>
              </li>
            ))}
          </Column>
        </div>

        {/* Copyright and licence, then the legal links: one row from `sm`, two lines on phones. */}
        <div className="mt-10 flex flex-col gap-3 border-t border-fd-border pt-6 text-xs text-fd-muted-foreground sm:mt-12 sm:flex-row sm:items-center sm:justify-between">
          <p>
            <bdi dir="ltr">
              © {year} {appName}
            </bdi>{" "}
            ·{" "}
            <FooterLink href={`${repoUrl}/blob/main/LICENSE`} kind="external" className={legalClass}>
              {t.license}
            </FooterLink>
          </p>
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <li>
              <FooterLink href={path("/docs/privacy")} kind="route" className={legalClass}>
                {t.links.privacy}
              </FooterLink>
            </li>
            <li>
              <FooterLink href="/notices.txt" kind="file" className={legalClass}>
                {t.links.credits}
              </FooterLink>
            </li>
            <li>
              {t.by}{" "}
              {creators.map((c, i) => (
                <Fragment key={c.url}>
                  {i > 0 ? ` ${t.and} ` : null}
                  <FooterLink href={c.url} kind="external" className={legalClass}>
                    <bdi>{c.name}</bdi>
                  </FooterLink>
                </Fragment>
              ))}
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
