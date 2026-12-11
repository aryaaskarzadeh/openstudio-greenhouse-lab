import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { Logo } from "@/components/logo";
import { getDictionary } from "./dictionary";
import { type Locale, localePath } from "./i18n";
import { appName, packageVersion, repoUrl } from "./shared";

/** Navigation shared by the landing page and the docs, per language. */
export function baseOptions(lang: Locale): BaseLayoutProps {
  const t = getDictionary(lang).nav;

  return {
    i18n: true,
    nav: {
      url: localePath(lang, "/"),
      title: (
        <span className="flex flex-row items-center gap-1.75" dir="ltr">
          <Logo />
          {appName}
          <span className="ms-0.5 rounded-full border border-fd-border bg-fd-muted/80 px-1.5 py-0.5 text-[11px] font-medium tracking-wide text-fd-muted-foreground tabular-nums">
            v{packageVersion}
          </span>
        </span>
      ),
    },
    githubUrl: repoUrl,
    links: [
      {
        text: t.docs,
        url: localePath(lang, "/docs"),
        active: "nested-url",
        on: "nav",
      },
      {
        text: t.downloads,
        url: localePath(lang, "/docs/downloads"),
        active: "url",
        on: "nav",
      },
      {
        // review.html is a static file, not a Next route: a plain anchor avoids
        // next/link prefetching a non-existent route (404) and `external` (new tab).
        type: "custom",
        on: "nav",
        children: (
          <a
            href={`/review.html?lang=${lang}`}
            className="[&_svg]:size-4 inline-flex items-center gap-1 p-2 text-sm text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground"
          >
            {t.report}
          </a>
        ),
      },
    ],
  };
}
