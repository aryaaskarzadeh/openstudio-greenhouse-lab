import Link from "next/link";
import { Logo } from "@/components/logo";
import { getDictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { appName, author, issuesUrl, repoUrl } from "@/lib/shared";

const linkClass = "transition-colors hover:text-fd-foreground";

/** The footer of the landing page, after dimah-s3's: name, license, author, links. */
export function SiteFooter({ lang }: { lang: Locale }) {
  const t = getDictionary(lang).footer;

  return (
    <footer className="border-t border-fd-border">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-6 py-8 text-sm text-fd-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Logo />
          <span className="font-medium text-fd-foreground" dir="ltr">
            {appName}
          </span>
          <span aria-hidden>·</span>
          <span>{t.license}</span>
          <span aria-hidden>·</span>
          <span>
            {t.by}{" "}
            <a href={author.url} target="_blank" rel="noreferrer" className={linkClass}>
              {author.name[lang]}
            </a>
          </span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href={localePath(lang, "/docs")} className={linkClass}>
            {t.links.docs}
          </Link>
          <Link href={localePath(lang, "/docs/downloads")} className={linkClass}>
            {getDictionary(lang).nav.downloads}
          </Link>
          <a href={`/review.html?lang=${lang}`} className={linkClass}>
            {t.links.report}
          </a>
          <a href={repoUrl} target="_blank" rel="noreferrer" className={linkClass}>
            {t.links.github}
          </a>
          <a href={issuesUrl} target="_blank" rel="noreferrer" className={linkClass}>
            {t.links.issues}
          </a>
          <a href="/notices.txt" className={linkClass}>
            {t.links.credits}
          </a>
        </nav>
      </div>
    </footer>
  );
}
