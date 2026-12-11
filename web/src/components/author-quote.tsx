import type { ReactNode } from "react";
import { cn } from "cn";
import type { Locale } from "@/lib/i18n";
import { author } from "@/lib/shared";

/**
 * A quote from the creator, after dimah-s3's `AuthorQuote`: an opening
 * quotation mark in the brand color, the words, then the byline.
 * `lg` is the landing page's centered pull quote.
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
          "flex items-center gap-3",
          lg ? "mt-8" : "mt-6 ps-[calc(1.5rem+2px)]",
        )}
      >
        <span
          aria-hidden
          className="flex size-10 items-center justify-center rounded-full border border-fd-border bg-fd-muted text-sm font-semibold text-fd-primary"
        >
          {name.slice(0, 1)}
        </span>
        <div className="text-start text-sm leading-5">
          <a
            href={author.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-fd-foreground hover:underline"
          >
            {name}
          </a>
          <p className="text-fd-muted-foreground">{role}</p>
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
