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
import { InstallTabs } from "@/components/home/install-tabs";
import { ModelView } from "@/components/model/model-view";
import { JsonLd } from "@/components/json-ld";
import { siteJsonLd } from "@/lib/structured-data";
import { Reveal, RevealGroup, RevealItem } from "@/components/reveal";
import { SiteFooter } from "@/components/site-footer";
import { getDictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { issuesUrl } from "@/lib/shared";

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
    "group inline-flex items-center gap-1 text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground";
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
        <RevealGroup className="mx-auto mt-10 flex max-w-2xl flex-col items-center gap-6">
          <RevealItem className="w-full">
            <InstallTabs className="w-full" />
          </RevealItem>
          <RevealItem className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm">
            <MoreLink href={path("/docs/installation")}>{t.install.guide}</MoreLink>
            <a
              href="/install.py"
              download
              className="inline-flex items-center gap-1 font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground"
            >
              <Download aria-hidden strokeWidth={1.75} className="size-3.5" />
              <span dir="ltr">{t.install.downloadInstaller}</span>
            </a>
            <a
              href="/install.py.sha256"
              className="inline-flex items-center gap-1 font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground"
            >
              <FileCheck2 aria-hidden strokeWidth={1.75} className="size-3.5" />
              {t.install.checksum}
            </a>
            <a
              href="/Greenhouse-Lab-OpenStudio-Measures.zip"
              className="inline-flex items-center gap-1 font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground"
            >
              <Download aria-hidden strokeWidth={1.75} className="size-3.5" />
              {t.install.downloadZip}
            </a>
          </RevealItem>
        </RevealGroup>
      </Section>

      <section aria-labelledby="story-heading" className="border-t border-fd-border">
        <div className="mx-auto w-full max-w-6xl px-6 py-20 sm:py-28">
          <RevealGroup gap={0.15}>
            <RevealItem>
              <h2
                id="story-heading"
                className="mb-8 text-center text-sm font-medium text-fd-muted-foreground"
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
                className="group inline-flex items-center gap-1 text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground"
              >
                {t.story.contact}
                <ArrowUpRight aria-hidden strokeWidth={1.75} className="size-3.5 rtl:-scale-x-100" />
              </a>
            </RevealItem>
          </RevealGroup>
        </div>
      </section>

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
            <RevealItem className="flex flex-wrap gap-x-5 gap-y-2">
              <MoreLink href={`/review.html?lang=${lang}`}>{t.diagnosis.open}</MoreLink>
              <MoreLink href={`/annual.html?lang=${lang}`}>{t.diagnosis.annual}</MoreLink>
            </RevealItem>
          </RevealGroup>
          <Reveal distance={40}>
            <a
              href={`/review.html?lang=${lang}`}
              className="group block overflow-hidden rounded-2xl border border-fd-border bg-fd-card shadow-[0_24px_64px_-28px_rgb(0_0_0/0.3)] transition-colors hover:border-fd-primary/40"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
              <img
                src="/results.png"
                alt={t.diagnosis.title}
                width={1600}
                height={1000}
                loading="lazy"
                className="h-auto w-full transition-transform duration-500 motion-safe:group-hover:scale-[1.015]"
              />
            </a>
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
                    className="group flex h-full flex-col rounded-2xl border border-fd-border bg-fd-card p-6 transition-colors hover:border-fd-primary/40 sm:p-7"
                  >
                    <RevealItem pop className="self-start">
                      <span className="flex size-10 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-fd-primary">
                        <Icon aria-hidden strokeWidth={1.75} className="size-5" />
                      </span>
                    </RevealItem>
                    <RevealItem className="flex flex-1 flex-col">
                      <h3 className="mt-5 font-semibold" dir="ltr">
                        <span className="block text-start rtl:text-end">{measure.name}</span>
                      </h3>
                      <p className="mt-2 flex-1 text-sm leading-6 text-pretty text-fd-muted-foreground">
                        {measure.body}
                      </p>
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
                    className="group flex h-full flex-col p-6 transition-colors hover:bg-fd-card sm:p-8"
                  >
                    <RevealItem pop className="self-start">
                      <span className="flex size-9 items-center justify-center rounded-lg border border-fd-border bg-fd-card shadow-xs transition-[translate,border-color] duration-300 group-hover:border-fd-foreground/20 motion-safe:group-hover:-translate-y-0.5">
                        <Icon aria-hidden strokeWidth={1.75} className="size-4.5 text-fd-foreground" />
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
          <ModelView model="studio-01" lang={lang} />
        </Reveal>
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {t.lessons.items.map((lesson, index) => (
            <li key={lesson}>
              <Reveal delay={(index % 3) * 0.08} distance={16}>
                <Link
                  href={path(`/docs/quickstart#step${index + 1}`)}
                  className="group flex items-center gap-4 rounded-xl border border-fd-border bg-fd-card px-5 py-4 transition-colors hover:border-fd-primary/40"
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

      <Section labelledBy="start-heading">
        <SectionHeading id="start-heading" eyebrow={t.start.eyebrow} title={t.start.title} />
        <RevealGroup className="mx-auto mt-10 flex max-w-xl flex-col items-center gap-6">
          <RevealItem className="w-full">
            <InstallTabs className="w-full" />
          </RevealItem>
          <RevealItem>
            <MoreLink href={path("/docs/installation")}>{t.start.more}</MoreLink>
          </RevealItem>
        </RevealGroup>
      </Section>

      <SiteFooter lang={lang} />
    </div>
  );
}
