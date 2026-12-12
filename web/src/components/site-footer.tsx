import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { getDictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { appName, author, issuesUrl, repoUrl } from "@/lib/shared";

const linkClass =
  "group inline-flex items-center gap-1 rounded-sm transition-colors hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary";

function External({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={linkClass}>
      {children}
      <ArrowUpRight
        aria-hidden
        strokeWidth={1.75}
        className="size-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 rtl:-scale-x-100"
      />
    </a>
  );
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-sm font-medium text-fd-foreground">{title}</h2>
      <ul className="mt-4 space-y-3 text-sm text-fd-muted-foreground">{children}</ul>
    </div>
  );
}

/** The footer of the landing page, after dimah-s3's: brand, link columns, author. */
export function SiteFooter({ lang }: { lang: Locale }) {
  const dict = getDictionary(lang);
  const t = dict.footer;
  const path = (p: string) => localePath(lang, p);
  const thisYear = String(new Date().getFullYear());
  const year = lang === "fa" ? thisYear.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d] as string) : thisYear;

  return (
    <footer className="border-t border-fd-border bg-fd-card/40">
      <div className="mx-auto w-full max-w-6xl px-6 pt-14 pb-8 sm:pt-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-8">
          <div className="max-w-xs sm:col-span-2 lg:col-span-1">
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
            <li>
              <Link href={path("/docs")} className={linkClass}>
                {t.links.docs}
              </Link>
            </li>
            <li>
              <Link href={path("/docs/openstudio")} className={linkClass}>
                {t.links.openstudio}
              </Link>
            </li>
            <li>
              <Link href={path("/docs/downloads#greenhouse-lab")} className={linkClass}>
                {dict.nav.downloads}
              </Link>
            </li>
            <li>
              <a href={`/review.html?lang=${lang}`} className={linkClass}>
                {t.links.report}
              </a>
            </li>
            <li>
              <a href={`/annual.html?lang=${lang}`} className={linkClass}>
                {dict.nav.annual}
              </a>
            </li>
          </Column>

          <Column title={t.project}>
            <li>
              <Link href={path("/docs/faq")} className={linkClass}>
                {t.links.faq}
              </Link>
            </li>
            <li>
              <Link href={path("/docs/changelog")} className={linkClass}>
                {t.links.changelog}
              </Link>
            </li>
            <li>
              <Link href={path("/docs/support")} className={linkClass}>
                {t.links.support}
              </Link>
            </li>
            <li>
              <Link href={path("/docs/privacy")} className={linkClass}>
                {t.links.privacy}
              </Link>
            </li>
            <li>
              <External href={repoUrl}>{t.links.github}</External>
            </li>
            <li>
              <External href={issuesUrl}>{t.links.issues}</External>
            </li>
            <li>
              <a href="/notices.txt" className={linkClass}>
                {t.links.credits}
              </a>
            </li>
            <li>
              <External href={`${repoUrl}/blob/main/LICENSE`}>{t.links.license}</External>
            </li>
          </Column>

          <Column title={t.author}>
            <li>
              <External href={author.url}>{author.name[lang]}</External>
            </li>
            <li>
              <External href={author.github}>{t.links.github}</External>
            </li>
            <li>
              <External href={author.x}>{t.x}</External>
            </li>
          </Column>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-fd-border pt-6 text-xs text-fd-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            <bdi dir="ltr">
              © {year} {appName}
            </bdi>{" "}
            · {t.license}
          </p>
          <p>
            {t.by}{" "}
            <a href={author.url} target="_blank" rel="noreferrer" className={linkClass}>
              {author.name[lang]}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
