import type { ReactNode } from "react";
import { Globe, MapPin } from "lucide-react";
import { cn } from "cn";
import type { Locale } from "@/lib/i18n";
import { author } from "@/lib/shared";

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3" />
    </svg>
  );
}

function XMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}

const linkClass =
  "inline-flex h-9 items-center gap-2 rounded-full border border-fd-border bg-fd-background px-3.5 text-sm font-medium text-fd-muted-foreground transition-colors hover:border-fd-primary/40 hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary";

/**
 * A quote from the creator, after dimah-s3's `AuthorQuote`: an opening
 * quotation mark in the brand color, the words, then the byline with the
 * photo, role, place and links. `lg` is the landing page's pull quote.
 */
export function AuthorQuote({
  children,
  lang,
  role,
  size = "default",
  className,
}: {
  children: ReactNode;
  lang: Locale;
  role: string;
  size?: "default" | "lg";
  className?: string;
}) {
  const lg = size === "lg";
  const name = author.name[lang];
  const labels =
    lang === "fa"
      ? { site: "وب‌سایت", github: "گیت‌هاب", x: "ایکس" }
      : { site: "Website", github: "GitHub", x: "X" };

  return (
    <figure
      className={cn(
        "not-prose",
        lg ? "mx-auto flex max-w-3xl flex-col items-center" : "my-8",
        className,
      )}
    >
      <blockquote
        className={cn(
          "text-pretty",
          lg
            ? "space-y-5 text-center text-2xl leading-[1.45] font-medium tracking-tight text-balance sm:text-[1.75rem]"
            : "space-y-4 border-s-2 border-fd-primary ps-6 text-[1.0625rem] leading-8 text-fd-foreground [&>p:last-child]:font-medium",
        )}
      >
        <QuoteMark
          className={cn(
            "text-fd-primary rtl:-scale-x-100",
            lg ? "mx-auto mb-6 size-9" : "mb-4 size-7",
          )}
        />
        {children}
      </blockquote>
      <figcaption
        className={cn(
          "relative w-full overflow-hidden rounded-3xl border border-fd-border bg-fd-card p-5 shadow-[0_20px_50px_-30px_rgb(0_0_0/0.35)] sm:p-7",
          lg ? "mt-10 max-w-2xl" : "mt-6",
        )}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(70%_100%_at_50%_0%,color-mix(in_oklab,var(--color-fd-primary)_14%,transparent),transparent)]"
        />
        <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:items-start sm:gap-6 sm:text-start">
          {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
          <img
            src={author.image}
            alt={name}
            width={160}
            height={160}
            loading="lazy"
            className="size-24 shrink-0 rounded-full object-cover ring-2 ring-fd-primary/40 ring-offset-4 ring-offset-fd-card"
          />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 sm:items-start">
            <a
              href={author.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm text-xl font-semibold tracking-tight text-fd-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary rtl:tracking-normal"
            >
              {name}
            </a>
            <p className="inline-flex w-fit rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-xs font-medium text-fd-primary">
              {role}
            </p>
            <p className="mt-1 max-w-prose text-sm leading-6 text-pretty text-fd-muted-foreground">
              {author.bio[lang]}
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-fd-muted-foreground">
              <MapPin aria-hidden className="size-3.5" strokeWidth={1.75} />
              {author.location[lang]}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
              <a href={author.url} target="_blank" rel="noreferrer" className={linkClass}>
                <Globe aria-hidden className="size-4" strokeWidth={1.75} />
                {labels.site}
              </a>
              <a href={author.github} target="_blank" rel="noreferrer" className={linkClass}>
                <GitHubMark className="size-4" />
                {labels.github}
              </a>
              <a href={author.x} target="_blank" rel="noreferrer" className={linkClass}>
                <XMark className="size-3.5" />
                {labels.x}
              </a>
            </div>
          </div>
        </div>
      </figcaption>
    </figure>
  );
}

/** An opening quotation mark, drawn so it does not depend on the font. */
function QuoteMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 32 24"
      fill="currentColor"
      className={cn("block", className)}
    >
      <path d="M0 24V14.4C0 6.24 4.16 1.44 12.48 0l1.2 3.36C9.6 4.56 7.44 7.2 7.2 11.04H13.2V24H0Zm18.24 0V14.4C18.24 6.24 22.4 1.44 30.72 0L31.92 3.36C27.84 4.56 25.68 7.2 25.44 11.04H31.44V24h-13.2Z" />
    </svg>
  );
}
