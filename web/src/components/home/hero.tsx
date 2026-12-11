import { ArrowRight } from "lucide-react";
import { Fragment } from "react";
import Link from "next/link";
import { cn } from "cn";
import { GitHubButton } from "@/components/home/github-button";
import { ExplorerSection } from "@/components/explorer/explorer-section";
import { Spotlight } from "@/components/spotlight";
import type { Dictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { enter, enterDelay, enterHeadline } from "@/lib/motion";

/*
 * The hero, after dimah-s3's: the light comes on, the badge, the headline one
 * word after another, the copy, then the window, which stands up into place.
 */
const words = { start: 80, step: 70 };

const ink =
  "bg-linear-to-b from-fd-foreground from-35% to-fd-foreground/70 bg-clip-text text-transparent";
/** The highlighted word in greenhouse green, light to deep. */
const green =
  "bg-linear-to-b from-[#2f9e6e] from-30% to-[#145a3e] bg-clip-text text-transparent dark:from-[#c9f2dc] dark:via-[#86dcb1] dark:to-[#3fae7c]";

type Word = { text: string; at: number; green: boolean };

function splitWords(text: string, highlight: string): Word[] {
  const from = text.indexOf(highlight);
  const to = from + highlight.length;
  let at = 0;
  return text.split(" ").map((word) => {
    const start = text.indexOf(word, at);
    at = start + word.length;
    return { text: word, at: start, green: from !== -1 && start >= from && at <= to };
  });
}

function Words({ words: list, first }: { words: Word[]; first: number }) {
  return list.map((word, index) => (
    <Fragment key={word.at}>
      {index > 0 ? " " : null}
      <span
        className={cn(
          enter,
          "inline-block motion-safe:animation-duration-800 motion-safe:blur-in-sm motion-safe:slide-in-from-bottom-[0.3em]",
        )}
        style={enterDelay(words.start + (first + index) * words.step)}
      >
        <span className={word.green ? green : ink}>{word.text}</span>
      </span>
    </Fragment>
  ));
}

/** The tagline on two lines from `sm` up, broken before `breakBefore`. */
function HeroHeading({ t }: { t: Dictionary["hero"] }) {
  const all = splitWords(t.tagline, t.highlight);
  const at = t.tagline.indexOf(t.breakBefore);
  if (at === -1) return <Words words={all} first={0} />;
  const split = all.findIndex((word) => word.at > at);

  return (
    <>
      <span className="sm:block">
        <Words words={all.slice(0, split)} first={0} />
      </span>{" "}
      <span className="sm:block">
        <Words words={all.slice(split)} first={split} />
      </span>
    </>
  );
}

export function Hero({ lang, t }: { lang: Locale; t: Dictionary }) {
  const headlineEnd = words.start + (t.hero.tagline.split(" ").length - 1) * words.step;

  return (
    <section aria-labelledby="hero-heading" className="relative isolate">
      <Spotlight />
      <div className="mx-auto w-full max-w-6xl px-6 pt-20 pb-20 sm:pt-28 sm:pb-28">
        <div className="@container mx-auto flex max-w-5xl flex-col items-center text-center">
          <Link
            href={localePath(lang, "/docs/quickstart")}
            className={cn(
              enterHeadline,
              "group relative inline-flex items-center gap-2 rounded-full border border-fd-border bg-fd-background/50 py-1 ps-2.5 pe-3 text-xs font-medium text-fd-muted-foreground shadow-sm backdrop-blur-md transition-colors hover:text-fd-foreground",
            )}
          >
            <span
              aria-hidden
              className="absolute inset-x-5 -top-px h-px bg-linear-to-r from-transparent via-fd-primary/70 to-transparent"
            />
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-fd-primary shadow-[0_0_8px_var(--color-fd-primary)]"
            />
            {t.hero.hook}
            <ArrowRight
              aria-hidden
              strokeWidth={1.75}
              className="size-3 transition-transform duration-200 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            />
          </Link>
          <h1
            id="hero-heading"
            className="mt-7 pb-1 text-[length:clamp(2.25rem,calc(100cqi/7.75),3.5rem)] leading-[1.12] font-semibold tracking-[-0.04em] sm:text-[2.75rem] sm:leading-[1.08] md:text-[3.375rem] lg:text-7xl rtl:tracking-normal"
          >
            <HeroHeading t={t.hero} />
          </h1>
          <p
            className={cn(
              enterHeadline,
              "mt-6 max-w-2xl text-base leading-7 text-pretty text-fd-muted-foreground sm:text-lg sm:leading-8",
            )}
            style={enterDelay(headlineEnd + 100)}
          >
            <span className="text-fd-foreground">{t.hero.slogan}</span> {t.hero.body}
          </p>
          <div
            className={cn(enterHeadline, "mt-10 flex flex-wrap items-center justify-center gap-3")}
            style={enterDelay(headlineEnd + 200)}
          >
            <Link
              href={localePath(lang, "/docs")}
              className="group inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-fd-primary px-5 text-sm font-medium text-fd-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_1px_2px_rgb(0_0_0/0.15),0_10px_28px_-8px_var(--color-fd-primary)] transition-[background-color,box-shadow] hover:bg-fd-primary/90"
            >
              {t.hero.start}
              <ArrowRight
                aria-hidden
                strokeWidth={1.75}
                className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </Link>
            <GitHubButton lang={lang} />
          </div>
        </div>
        <div
          className="relative mt-16 motion-safe:animate-tilt-in sm:mt-20"
          style={enterDelay(headlineEnd + 300)}
        >
          <div
            aria-hidden
            className={cn(
              enter,
              "pointer-events-none absolute inset-x-[18%] top-0 -z-10 h-20 -translate-y-1/2 rounded-[100%] bg-fd-primary/15 blur-3xl motion-safe:animation-duration-1000",
            )}
            style={enterDelay(headlineEnd + 1000)}
          />
          <ExplorerSection lang={lang} t={t.explorer} />
        </div>
      </div>
    </section>
  );
}
