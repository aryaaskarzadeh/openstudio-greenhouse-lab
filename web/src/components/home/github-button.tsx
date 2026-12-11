import { Star } from "lucide-react";
import type { Locale } from "@/lib/i18n";
import { githubStars } from "@/lib/github";
import { repoUrl } from "@/lib/shared";

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3" />
    </svg>
  );
}

/** The hero's GitHub button, with the star count after a divider. */
export async function GitHubButton({ lang }: { lang: Locale }) {
  const stars = await githubStars();

  return (
    <a
      href={repoUrl}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-fd-border bg-fd-background/60 px-5 text-sm font-medium text-fd-foreground backdrop-blur-sm transition-colors hover:bg-fd-accent"
    >
      <GitHubMark className="size-4" />
      GitHub
      {stars === null ? null : (
        <>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-fd-border" />
          <span className="inline-flex items-center gap-1 text-fd-muted-foreground tabular-nums transition-colors group-hover:text-fd-foreground">
            <Star aria-hidden strokeWidth={1.75} className="size-3.5" />
            {stars.toLocaleString(lang === "fa" ? "fa-IR" : "en")}
            <span className="sr-only">{lang === "fa" ? " ستاره" : " stars"}</span>
          </span>
        </>
      )}
    </a>
  );
}
