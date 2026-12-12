import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  ChartLine,
  Clock,
  Container,
  Download,
  FileCheck2,
  FolderOpen,
  Languages,
  Package,
  Scale,
  Wind,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import Link from "next/link";
import { AuthorQuote } from "@/components/author-quote";
import { Hero } from "@/components/home/hero";
import { CopyCommand } from "@/components/home/copy-command";
import { InstallTabs } from "@/components/home/install-tabs";
import { ModelView } from "@/components/model/model-view";
import { JsonLd } from "@/components/json-ld";
import { siteJsonLd } from "@/lib/structured-data";
import { Reveal, RevealGroup, RevealItem } from "@/components/reveal";
import { SiteFooter } from "@/components/site-footer";
import { getDictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { installCommand, issuesUrl, siteOrigin } from "@/lib/shared";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary";
const glow =
  "pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(80%_60%_at_50%_0%,color-mix(in_oklab,var(--color-fd-primary)_12%,transparent),transparent)] opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100";

const measureIcons: LucideIcon[] = [Container, Wind, ChartLine];
const principleIcons: LucideIcon[] = [Package, FolderOpen, Clock, Scale, Languages, Bot];

function Section({
  labelledBy,
  id,
  children,
}: {
  labelledBy: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={labelledBy} className="scroll-mt-16 border-t border-fd-border">
      <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-28">{children}</div>
    </section>
  );
}

/** A section's label in the brand color, then its title, revealed in turn. */
function SectionHeading({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <RevealGroup className="mx-auto max-w-2xl text-center">
      <RevealItem>
        <p className="text-sm font-medium text-fd-primary">{eyebrow}</p>
      </RevealItem>
      <RevealItem>
        <h2
          id={id}
          className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-4xl rtl:tracking-normal"
        >
          {title}
        </h2>
      </RevealItem>
      {children ? <RevealItem>{children}</RevealItem> : null}
    </RevealGroup>
  );
}

function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  const external = href.endsWith(".html") || href.includes(".html?");
  const Icon = external ? ArrowUpRight : ArrowRight;
  const className =
    `group inline-flex items-center gap-1 rounded-sm text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground ${focusRing}`;
  const icon = (
    <Icon
      aria-hidden
      strokeWidth={1.75}
      className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
    />
  );
  return external ? (
    <a href={href} className={className}>
      {children}
      {icon}
    </a>
  ) : (
    <Link href={href} className={className}>
      {children}
      {icon}
    </Link>
  );
}

export function HomePage({ lang }: { lang: Locale }) {
  const t = getDictionary(lang);
  const path = (p: string) => localePath(lang, p);

  return (
    <div className="flex flex-1 flex-col">
      <JsonLd data={siteJsonLd(lang)} />
      <Hero lang={lang} t={t} />

      <Section labelledBy="install-heading" id="install">
        <SectionHeading id="install-heading" eyebrow={t.install.eyebrow} title={t.install.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.install.body}</p>
        </SectionHeading>
        <RevealGroup className="mx-auto mt-10 flex max-w-2xl flex-col items-center gap-8">
          <RevealItem className="w-full">
            <ol className="grid gap-3 sm:grid-cols-3">
              {t.install.steps.map((step, index) => (
                <li
                  key={step.title}
                  className="flex items-start gap-3 rounded-xl border border-fd-border bg-fd-card px-4 py-3.5 sm:flex-col sm:gap-2"
                >
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-xs font-semibold text-fd-primary tabular-nums"
                    aria-label={`${t.install.stepLabel} ${index + 1}`}
                  >
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-medium">{step.title}</p>
                    <p className="mt-1 text-xs leading-5 text-pretty text-fd-muted-foreground">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </RevealItem>
          <RevealItem className="w-full">
            <InstallTabs className="w-full" />
          </RevealItem>
          <RevealItem className="flex w-full flex-col items-center gap-2 text-center text-sm text-fd-muted-foreground">
            <p>
              {t.install.needOs}{" "}
              <Link
                href={path("/docs/downloads")}
                className={`rounded-sm font-medium text-fd-foreground underline decoration-fd-primary/50 underline-offset-4 hover:decoration-fd-primary ${focusRing}`}
              >
                {t.install.downloads}
              </Link>
            </p>
            <p className="max-w-full">
              {t.install.osSetup}{" "}
              <code
                dir="ltr"
                className="inline-block max-w-full overflow-x-auto rounded-md border border-fd-border bg-fd-card px-2 py-0.5 align-middle font-mono text-xs whitespace-nowrap text-fd-foreground"
              >
                uv run {siteOrigin()}/openstudio.py
              </code>
            </p>
          </RevealItem>
          <RevealItem className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
            <MoreLink href={path("/docs/installation")}>{t.install.guide}</MoreLink>
            <a
              href="/install.py"
              download
              className={`inline-flex items-center gap-1 rounded-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground ${focusRing}`}
            >
              <Download aria-hidden strokeWidth={1.75} className="size-3.5" />
              <span dir="ltr">{t.install.downloadInstaller}</span>
            </a>
            <a
              href="/install.py.sha256"
              className={`inline-flex items-center gap-1 rounded-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground ${focusRing}`}
            >
              <FileCheck2 aria-hidden strokeWidth={1.75} className="size-3.5" />
              {t.install.checksum}
            </a>
            <a
              href="/Greenhouse-Lab-OpenStudio-Measures.zip"
              className={`inline-flex items-center gap-1 rounded-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground ${focusRing}`}
            >
              <Download aria-hidden strokeWidth={1.75} className="size-3.5" />
              {t.install.downloadZip}
            </a>
          </RevealItem>
        </RevealGroup>
      </Section>

      <Section labelledBy="story-heading">
        <RevealGroup gap={0.15}>
          <RevealItem>
            <h2
              id="story-heading"
              className="mb-8 text-center text-sm font-medium text-fd-primary"
            >
              {t.story.eyebrow}
            </h2>
          </RevealItem>
          <RevealItem>
            <AuthorQuote lang={lang} role={t.story.role} size="lg">
              <p>
                <span className="text-fd-muted-foreground">{t.story.quoteMuted}</span>{" "}
                {t.story.quote}
              </p>
            </AuthorQuote>
          </RevealItem>
          <RevealItem className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2">
            <MoreLink href={path("/docs")}>{t.story.more}</MoreLink>
            <a
              href={issuesUrl}
              target="_blank"
              rel="noreferrer"
              className={`group inline-flex items-center gap-1 rounded-sm text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground ${focusRing}`}
            >
              {t.story.contact}
              <ArrowUpRight aria-hidden strokeWidth={1.75} className="size-3.5 rtl:-scale-x-100" />
            </a>
          </RevealItem>
        </RevealGroup>
      </Section>

      <Section labelledBy="diagnosis-heading">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <RevealGroup className="flex flex-col items-start gap-4">
            <RevealItem>
              <p className="text-sm font-medium text-fd-primary">{t.diagnosis.eyebrow}</p>
            </RevealItem>
            <RevealItem>
              <h2
                id="diagnosis-heading"
                className="text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-4xl rtl:tracking-normal"
              >
                {t.diagnosis.title}
              </h2>
            </RevealItem>
            <RevealItem>
              <p className="leading-7 text-pretty text-fd-muted-foreground">{t.diagnosis.body}</p>
            </RevealItem>
            <RevealItem>
              <p className="border-s-2 border-fd-primary ps-4 leading-7 text-pretty">
                {t.diagnosis.finding}
              </p>
            </RevealItem>
            <RevealItem>
              <ol className="space-y-3">
                {t.diagnosis.callouts.map((callout, index) => (
                  <li key={callout.title} className="flex items-start gap-3">
                    <span
                      aria-hidden
                      className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-fd-primary text-xs font-semibold text-fd-primary-foreground tabular-nums"
                    >
                      {index + 1}
                    </span>
                    <p className="text-sm leading-6">
                      <span className="font-medium">{callout.title}.</span>{" "}
                      <span className="text-fd-muted-foreground">{callout.body}</span>
                    </p>
                  </li>
                ))}
              </ol>
            </RevealItem>
            <RevealItem className="flex flex-wrap gap-x-5 gap-y-2">
              <MoreLink href={`/review.html?lang=${lang}`}>{t.diagnosis.open}</MoreLink>
              <MoreLink href={`/annual.html?lang=${lang}`}>{t.diagnosis.annual}</MoreLink>
            </RevealItem>
          </RevealGroup>
          <Reveal distance={40}>
            <figure className="relative">
              <div
                aria-hidden
                className="pointer-events-none absolute -inset-4 -z-10 rounded-[2rem] bg-[radial-gradient(70%_70%_at_50%_40%,color-mix(in_oklab,var(--color-fd-primary)_14%,transparent),transparent)]"
              />
              <a
                href={`/review.html?lang=${lang}`}
                className={`group block overflow-hidden rounded-2xl border border-fd-border bg-fd-card shadow-[0_24px_64px_-28px_rgb(0_0_0/0.3)] transition-colors hover:border-fd-primary/40 ${focusRing}`}
              >
                <div dir="ltr" className="flex items-center gap-3 border-b border-fd-border bg-fd-muted/50 px-4 py-2.5">
                  <span aria-hidden className="flex gap-1.5">
                    <span className="size-2.5 rounded-full bg-fd-foreground/15" />
                    <span className="size-2.5 rounded-full bg-fd-foreground/15" />
                    <span className="size-2.5 rounded-full bg-fd-foreground/15" />
                  </span>
                  <span
                    aria-hidden
                    className="mx-auto max-w-[60%] flex-1 truncate rounded-md bg-fd-background px-3 py-0.5 text-center font-mono text-[11px] text-fd-muted-foreground"
                  >
                    review.html
                  </span>
                  <span aria-hidden className="w-10" />
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
                <img
                  src="/tutorial/report-chart-light.png"
                  alt={t.diagnosis.imageAlt}
                  width={2240}
                  height={1019}
                  loading="lazy"
                  className="block h-auto w-full object-contain transition-transform duration-500 motion-safe:group-hover:scale-[1.015] dark:hidden"
                />
                {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
                <img
                  src="/tutorial/report-chart.png"
                  alt={t.diagnosis.imageAlt}
                  width={2240}
                  height={1019}
                  loading="lazy"
                  className="hidden h-auto w-full object-contain transition-transform duration-500 motion-safe:group-hover:scale-[1.015] dark:block"
                />
              </a>
              <figcaption className="mt-3 text-center text-xs text-fd-muted-foreground">
                {t.diagnosis.caption}
              </figcaption>
            </figure>
          </Reveal>
        </div>
      </Section>

      <Section labelledBy="measures-heading">
        <SectionHeading id="measures-heading" eyebrow={t.measures.eyebrow} title={t.measures.title} />
        <ul className="mt-12 grid gap-4 sm:mt-14 md:grid-cols-3">
          {t.measures.items.map((measure, index) => {
            const Icon = measureIcons[index];
            return (
              <li key={measure.name}>
                <RevealGroup delay={index * 0.1} className="h-full">
                  <Link
                    href={path(measure.href)}
                    className={`group relative isolate flex h-full flex-col overflow-hidden rounded-2xl border border-fd-border bg-fd-card p-6 transition-[border-color,box-shadow] duration-300 hover:border-fd-primary/40 hover:shadow-[0_18px_40px_-24px_color-mix(in_oklab,var(--color-fd-primary)_45%,transparent)] sm:p-7 ${focusRing}`}
                  >
                    <span aria-hidden className={glow} />
                    <RevealItem pop className="self-start">
                      <span className="flex size-11 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-fd-primary transition-transform duration-300 motion-safe:group-hover:-rotate-3 motion-safe:group-hover:scale-105">
                        <Icon aria-hidden strokeWidth={1.75} className="size-5" />
                      </span>
                    </RevealItem>
                    <RevealItem className="flex flex-1 flex-col">
                      <h3 className="mt-5 text-lg font-semibold tracking-tight" dir="ltr">
                        <span className="block text-start rtl:text-end">{measure.name}</span>
                      </h3>
                      <p className="mt-1.5 text-sm font-medium text-fd-foreground">{measure.benefit}</p>
                      <p className="mt-2 flex-1 text-sm leading-6 text-pretty text-fd-muted-foreground">
                        {measure.body}
                      </p>
                      <ul className="mt-5 flex flex-wrap gap-1.5">
                        {measure.chips.map((chip) => (
                          <li
                            key={chip}
                            className="rounded-full border border-fd-border bg-fd-background px-2.5 py-0.5 text-xs text-fd-muted-foreground"
                          >
                            {chip}
                          </li>
                        ))}
                      </ul>
                      <span className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-fd-primary">
                        {t.measures.inputs}
                        <ArrowRight
                          aria-hidden
                          strokeWidth={1.75}
                          className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                        />
                      </span>
                    </RevealItem>
                  </Link>
                </RevealGroup>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section labelledBy="principles-heading">
        <SectionHeading id="principles-heading" eyebrow={t.principles.eyebrow} title={t.principles.title} />
        <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-fd-border bg-fd-border sm:mt-14 sm:grid-cols-2 lg:grid-cols-3">
          {t.principles.items.map((principle, index) => {
            const Icon = principleIcons[index];
            return (
              <li key={principle.title} className="bg-fd-background">
                <RevealGroup delay={(index % 3) * 0.1} className="h-full">
                  <Link
                    href={path(principle.href)}
                    className={`group relative isolate flex h-full flex-col overflow-hidden p-6 transition-colors hover:bg-fd-card sm:p-8 focus-visible:-outline-offset-2 ${focusRing}`}
                  >
                    <span aria-hidden className={glow} />
                    <RevealItem pop className="self-start">
                      <span className="flex size-9 items-center justify-center rounded-lg border border-fd-border bg-fd-card shadow-xs transition-[translate,border-color] duration-300 group-hover:border-fd-primary/40 group-hover:text-fd-primary motion-safe:group-hover:-translate-y-0.5">
                        <Icon aria-hidden strokeWidth={1.75} className="size-4.5" />
                      </span>
                    </RevealItem>
                    <RevealItem>
                      <h3 className="mt-5 inline-flex items-center gap-1.5 font-medium">
                        {principle.title}
                        <ArrowRight
                          aria-hidden
                          strokeWidth={1.75}
                          className="size-3.5 text-fd-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                        />
                      </h3>
                      <p className="mt-2 text-sm leading-6 text-pretty text-fd-muted-foreground">
                        {principle.body}
                      </p>
                    </RevealItem>
                  </Link>
                </RevealGroup>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section labelledBy="lessons-heading">
        <SectionHeading id="lessons-heading" eyebrow={t.lessons.eyebrow} title={t.lessons.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.lessons.body}</p>
        </SectionHeading>
        <Reveal distance={32} className="mx-auto mt-12 max-w-4xl sm:mt-14">
          <ModelView model="studio-01" lang={lang} exchange compact />
        </Reveal>
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {t.lessons.items.map((lesson, index) => (
            <li key={lesson}>
              <Reveal delay={(index % 3) * 0.08} distance={16}>
                <Link
                  href={path(`/docs/quickstart#step${index + 1}`)}
                  className={`group flex items-center gap-4 rounded-xl border border-fd-border bg-fd-card px-5 py-4 transition-colors hover:border-fd-primary/40 ${focusRing}`}
                >
                  <span className="font-mono text-sm text-fd-primary tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex-1 font-medium">{lesson}</span>
                  <ArrowUpRight
                    aria-hidden
                    strokeWidth={1.75}
                    className="size-4 text-fd-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
                  />
                </Link>
              </Reveal>
            </li>
          ))}
        </ol>
        <div className="mt-8 flex justify-center">
          <MoreLink href={path("/docs/quickstart")}>{t.lessons.follow}</MoreLink>
        </div>
      </Section>

      <section aria-labelledby="start-heading" className="border-t border-fd-border">
        <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-28">
          <Reveal distance={32}>
            <div className="relative isolate overflow-hidden rounded-3xl border border-fd-border bg-fd-card px-6 py-12 text-center sm:px-12 sm:py-16">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_50%_0%,color-mix(in_oklab,var(--color-fd-primary)_18%,transparent),transparent)]"
              />
              <p className="text-sm font-medium text-fd-primary">{t.start.eyebrow}</p>
              <h2
                id="start-heading"
                className="mx-auto mt-3 max-w-xl text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-4xl rtl:tracking-normal"
              >
                {t.start.title}
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-pretty text-fd-muted-foreground">
                {t.start.body}
              </p>
              <div className="mx-auto mt-8 max-w-xl">
                <CopyCommand
                  command={installCommand()}
                  copyLabel={lang === "fa" ? "کپی دستور" : "Copy command"}
                  copiedLabel={lang === "fa" ? "کپی شد" : "Copied"}
                />
              </div>
              <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                <Link
                  href={path("/docs")}
                  className={`group inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-fd-primary px-6 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90 ${focusRing}`}
                >
                  {t.start.docs}
                  <ArrowRight
                    aria-hidden
                    strokeWidth={1.75}
                    className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </Link>
                <Link
                  href={path("/docs/downloads")}
                  className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-fd-border bg-fd-background/60 px-6 text-sm font-medium transition-colors hover:bg-fd-accent ${focusRing}`}
                >
                  <Download aria-hidden strokeWidth={1.75} className="size-4" />
                  {t.start.downloads}
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <SiteFooter lang={lang} />
    </div>
  );
}
