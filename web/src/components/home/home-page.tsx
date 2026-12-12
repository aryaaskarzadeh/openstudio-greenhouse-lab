import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  ChartLine,
  Check,
  Container,
  Download,
  FileCheck2,
  FlaskConical,
  GitPullRequest,
  GraduationCap,
  Languages,
  Scale,
  ScrollText,
  ShieldCheck,
  Sprout,
  Wind,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import Link from "next/link";
import { GitHubButton } from "@/components/home/github-button";
import { ExplorerSection } from "@/components/explorer/explorer-section";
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
import { homeNumbers, energy, type YearMetrics } from "@/lib/home-numbers";
import { homeTemplates } from "@/lib/home-templates";
import { fmtNum } from "@/components/model/model-scenarios";
import { installCommand, releasesUrl, repoUrl, siteOrigin } from "@/lib/shared";

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary";

const measureIcons: LucideIcon[] = [Container, Wind, ChartLine];
const whoIcons: LucideIcon[] = [Building2, Sprout, GraduationCap];
const openIcons: LucideIcon[] = [Scale, ScrollText, FlaskConical, ShieldCheck, Languages, GitPullRequest];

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

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`group inline-flex items-center gap-1 rounded-sm text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground ${focusRing}`}
    >
      {children}
      <ArrowUpRight aria-hidden strokeWidth={1.75} className="size-3.5 rtl:-scale-x-100" />
    </a>
  );
}

export function HomePage({ lang }: { lang: Locale }) {
  const t = getDictionary(lang);
  const path = (p: string) => localePath(lang, p);
  const fa = lang === "fa";
  const num = (n: number, d = 0) => fmtNum(n, d, fa);
  const n = homeNumbers();
  const templates = homeTemplates();
  const digits = (text: string) => (fa ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d] as string) : text);
  const high = num(n.limits.high_c);
  const [bandLo, bandHi] = n.limits.band_c;
  const fill = (text: string, values: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
  const unit = (kind: keyof typeof t.compare.units) => t.compare.units[kind];
  const rowLabels = { high, lo: num(bandLo), hi: num(bandHi) };
  const rows: { label: string; without: string; with: string }[] = [
    { id: "hot", d: 0, unit: "h", get: (m: YearMetrics) => m.hot_h },
    { id: "peak", d: 1, unit: "c", get: (m: YearMetrics) => m.peak_c },
    { id: "min", d: 1, unit: "c", get: (m: YearMetrics) => m.min_c },
    { id: "band", d: 0, unit: "h", get: (m: YearMetrics) => m.band_h },
    { id: "energy", d: 0, unit: "kwh", get: energy },
  ].map((row) => ({
    label: fill(t.compare.rows[row.id as keyof typeof t.compare.rows], rowLabels),
    without: `${num(row.get(n.without), row.d)} ${unit(row.unit as "h")}`,
    with: `${num(row.get(n.with), row.d)} ${unit(row.unit as "h")}`,
  }));
  const bigNumbers = [
    { from: n.without.hot_h, to: n.barrelsShade.hot_h },
    { from: n.without.hot_h, to: n.windowOnly.hot_h },
    { from: 0, to: 8760 },
  ];

  return (
    <div id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
      <JsonLd data={siteJsonLd(lang)} />
      <Hero lang={lang} t={t} />

      <Section labelledBy="get-heading" id="what-you-get">
        <SectionHeading id="get-heading" eyebrow={t.get.eyebrow} title={t.get.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.get.body}</p>
        </SectionHeading>
        <ul className="mt-12 grid gap-5 sm:mt-14 lg:grid-cols-2">
          {t.get.items.map((item, index) => {
            const Icon = measureIcons[index];
            const big = bigNumbers[index];
            const isReport = index === 2;
            return (
              <li key={item.name} className={isReport ? "lg:col-span-2" : undefined}>
                <Reveal distance={24} className="h-full">
                  <article
                    className={`flex h-full flex-col gap-8 rounded-2xl border border-fd-border bg-fd-card p-6 sm:p-8 ${isReport ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-12" : ""}`}
                  >
                    <div className="flex flex-col">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="flex size-11 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-fd-primary">
                          <Icon aria-hidden strokeWidth={1.75} className="size-5" />
                        </span>
                        <span className="rounded-full border border-fd-border bg-fd-background px-2.5 py-0.5 text-xs text-fd-muted-foreground">
                          {item.chip}
                        </span>
                      </div>
                      <h3 className="mt-5 text-xl font-semibold tracking-tight">
                        <span dir="ltr" className="block text-start rtl:text-end">{item.name}</span>
                        {fa ? (
                          <span className="mt-0.5 block text-sm font-normal text-fd-muted-foreground">{item.gloss}</span>
                        ) : null}
                      </h3>
                      <dl className="mt-5 space-y-4 text-sm leading-6">
                        <div>
                          <dt className="font-semibold text-fd-foreground">{t.get.what}</dt>
                          <dd className="mt-1 text-pretty text-fd-muted-foreground">{item.what}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-fd-foreground">{t.get.does}</dt>
                          <dd className="mt-1 text-pretty text-fd-muted-foreground">{item.does}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-fd-foreground">{t.get.helps}</dt>
                          <dd className="mt-1 text-pretty text-fd-foreground">{item.helps}</dd>
                        </div>
                      </dl>
                      <div className="mt-6 rounded-xl border border-fd-border bg-fd-background px-4 py-3">
                        <p className="text-2xl font-semibold tabular-nums tracking-tight text-emerald-800 dark:text-emerald-300">
                          {index === 2 ? (
                            num(big.to)
                          ) : (
                            <>
                              <span className="text-red-700 dark:text-red-300">{num(big.from)}</span>
                              <ArrowRight aria-hidden strokeWidth={1.75} className="mx-2 inline size-5 text-fd-muted-foreground rtl:rotate-180" />
                              <span>{num(big.to)}</span>
                            </>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-fd-muted-foreground">{fill(item.bigLabel, { high })}</p>
                      </div>
                      <div className="mt-6">
                        <MoreLink href={path(item.href)}>{t.get.docs}</MoreLink>
                      </div>
                    </div>
                    {isReport ? (
                      <figure>
                        <a
                          href={`/review.html?lang=${lang}`}
                          className={`group block overflow-hidden rounded-xl border border-fd-border bg-fd-background ${focusRing}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
                          <img
                            src="/tutorial/report-chart-light.png"
                            alt={t.get.imageAlt}
                            width={2240}
                            height={1019}
                            loading="lazy"
                            className="block h-auto w-full dark:hidden"
                          />
                          {/* eslint-disable-next-line @next/next/no-img-element -- static export */}
                          <img
                            src="/tutorial/report-chart.png"
                            alt={t.get.imageAlt}
                            width={2240}
                            height={1019}
                            loading="lazy"
                            className="hidden h-auto w-full dark:block"
                          />
                        </a>
                        <figcaption className="mt-3 text-center text-xs">
                          <MoreLink href={`/review.html?lang=${lang}`}>{t.get.openReport}</MoreLink>
                        </figcaption>
                      </figure>
                    ) : null}
                  </article>
                </Reveal>
              </li>
            );
          })}
        </ul>

        <div className="mt-12">
          <h3 className="text-center text-sm font-semibold">{t.get.moreTitle}</h3>
          <ul className="mt-5 grid gap-3 md:grid-cols-3">
            {t.get.more.map((item) => (
              <li
                key={item.name}
                className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-fd-border bg-fd-card px-4 py-3.5"
              >
                <p className="text-sm leading-6 text-fd-muted-foreground">
                  <span className="font-medium text-fd-foreground">{item.name}</span>
                  {fa ? "؛ " : ": "}
                  {item.body}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {item.links.map((link) => (
                    <MoreLink key={link.href} href={path(link.href)}>
                      {link.label}
                    </MoreLink>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12">
          <h3 className="text-center text-sm font-semibold">{t.get.toolsTitle}</h3>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {t.get.tools.map((tool) => (
              <li key={tool.name} className="min-w-0">
                <Link
                  href={path(tool.href)}
                  className={`group flex h-full min-w-0 flex-col rounded-xl border border-fd-border bg-fd-card px-4 py-3.5 transition-colors hover:border-fd-primary/40 ${focusRing}`}
                >
                  <span className="text-sm font-medium">{tool.name}</span>
                  <span className="mt-1 text-xs leading-5 text-fd-muted-foreground">{tool.body}</span>
                  {tool.code ? (
                    <code
                      dir="ltr"
                      className="mt-2 block rounded-md border border-fd-border bg-fd-background px-2 py-1 font-mono text-[11px] break-all text-fd-foreground"
                    >
                      {fill(tool.code, { origin: siteOrigin() })}
                    </code>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section labelledBy="compare-heading" id="with-without">
        <SectionHeading id="compare-heading" eyebrow={t.compare.eyebrow} title={t.compare.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.compare.body}</p>
        </SectionHeading>
        <Reveal distance={24} className="mx-auto mt-12 max-w-6xl sm:mt-14">
          <div className="overflow-hidden rounded-2xl border border-fd-border bg-fd-card">
            <div className="hidden grid-cols-[1.5fr_1fr_1fr] gap-px bg-fd-border text-sm font-semibold sm:grid">
              <div className="bg-fd-card px-5 py-3" />
              <div className="bg-red-500/[0.07] px-5 py-3 text-red-800 dark:text-red-300">{t.compare.without}</div>
              <div className="bg-emerald-500/[0.12] px-5 py-3 text-emerald-900 dark:text-emerald-300">{t.compare.with}</div>
            </div>
            <ul className="divide-y divide-fd-border">
              {rows.map((row) => (
                <li key={row.label} className="grid grid-cols-2 sm:grid-cols-[1.5fr_1fr_1fr]">
                  <p className="col-span-2 px-5 pt-4 pb-2 text-sm font-medium sm:col-span-1 sm:py-4">{row.label}</p>
                  <p className="border-t-0 bg-red-500/[0.07] px-5 py-3 sm:py-4">
                    <span className="block text-xs text-red-800 sm:hidden dark:text-red-300">{t.compare.without}</span>
                    <span className="text-lg font-semibold tabular-nums text-red-800 dark:text-red-300">{row.without}</span>
                  </p>
                  <p className="bg-emerald-500/[0.12] px-5 py-3 sm:py-4">
                    <span className="block text-xs text-emerald-900 sm:hidden dark:text-emerald-300">{t.compare.with}</span>
                    <span className="text-lg font-semibold tabular-nums text-emerald-900 dark:text-emerald-300">{row.with}</span>
                  </p>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-4 text-center text-sm text-fd-muted-foreground">
            {fill(t.compare.tutorial, { hot: num(n.tutorial.hot_h), band: num(n.tutorial.band_h), high })}
          </p>
          <p className="mt-2 text-center text-sm text-pretty text-fd-muted-foreground">{t.compare.honest}</p>
        </Reveal>
        <div className="mx-auto mt-12 max-w-3xl">
          <h3 className="text-center text-lg font-semibold">{t.compare.benefitsTitle}</h3>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {t.compare.benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-3 text-sm leading-6">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-fd-primary text-fd-primary-foreground">
                  <Check aria-hidden strokeWidth={2.5} className="size-3" />
                </span>
                {benefit}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2">
            <MoreLink href="#model">{t.compare.tryModel}</MoreLink>
            <MoreLink href={path("/docs/recommended-settings")}>{t.compare.settings}</MoreLink>
          </div>
        </div>
      </Section>

      <Section labelledBy="model-heading" id="model">
        <SectionHeading id="model-heading" eyebrow={t.model.eyebrow} title={t.model.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.model.body}</p>
        </SectionHeading>
        <Reveal distance={32} className="mx-auto mt-12 max-w-6xl sm:mt-14">
          <ModelView model="studio-01" lang={lang} exchange compact />
        </Reveal>
      </Section>

      <Section labelledBy="climate-heading" id="climate">
        <SectionHeading id="climate-heading" eyebrow={t.climate.eyebrow} title={t.climate.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.climate.body}</p>
        </SectionHeading>
        <Reveal distance={32} className="mt-12 sm:mt-14">
          <ExplorerSection lang={lang} t={t.explorer} />
        </Reveal>
        <p className="mx-auto mt-6 max-w-2xl text-center text-sm text-pretty text-fd-muted-foreground">
          {t.climate.groundNote}
        </p>
      </Section>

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
                    aria-label={`${t.install.stepLabel} ${num(index + 1)}`}
                  >
                    {num(index + 1)}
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
                href={path("/docs/downloads#openstudio-and-energyplus")}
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
            <MoreLink href={path("/docs/openstudio")}>{t.install.whatIsOs}</MoreLink>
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

      <Section labelledBy="who-heading">
        <SectionHeading id="who-heading" eyebrow={t.who.eyebrow} title={t.who.title} />
        <ul className="mt-12 grid gap-4 sm:mt-14 md:grid-cols-3">
          {t.who.items.map((item, index) => {
            const Icon = whoIcons[index];
            return (
              <li key={item.title}>
                <Reveal delay={index * 0.08} distance={20} className="h-full">
                  <div className="h-full rounded-2xl border border-fd-border bg-fd-card p-6">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-fd-primary">
                      <Icon aria-hidden strokeWidth={1.75} className="size-5" />
                    </span>
                    <h3 className="mt-4 font-semibold text-balance">{item.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-pretty text-fd-muted-foreground">{item.body}</p>
                  </div>
                </Reveal>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section labelledBy="templates-heading" id="templates">
        <SectionHeading id="templates-heading" eyebrow={t.templates.eyebrow} title={t.templates.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.templates.body}</p>
        </SectionHeading>
        <ul className="mt-12 grid gap-4 sm:mt-14 sm:grid-cols-2 lg:grid-cols-4">
          {templates.map((tpl, index) => (
            <li key={tpl.id}>
              <Reveal delay={index * 0.08} distance={20} className="h-full">
                <Link
                  href={path(`/docs/templates#${tpl.id}`)}
                  className={`group flex h-full flex-col rounded-2xl border border-fd-border bg-fd-card p-5 transition-colors hover:border-fd-primary/40 ${focusRing}`}
                >
                  <bdi className="w-fit rounded-md bg-fd-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-fd-muted-foreground">
                    {tpl.id}
                  </bdi>
                  <h3 className="mt-3 font-semibold text-balance">{tpl.name[lang]}</h3>
                  <dl className="mt-3 space-y-2 text-sm leading-6">
                    <div>
                      <dt className="text-xs text-fd-muted-foreground">{t.templates.crop}</dt>
                      <dd>{tpl.crop[lang]}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-fd-muted-foreground">{t.templates.cover}</dt>
                      <dd>{tpl.cover[lang]}</dd>
                    </div>
                  </dl>
                </Link>
              </Reveal>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex justify-center">
          <MoreLink href={path("/docs/templates")}>{t.templates.all}</MoreLink>
        </div>
      </Section>

      <Section labelledBy="open-heading" id="open-source">
        <SectionHeading id="open-heading" eyebrow={t.open.eyebrow} title={t.open.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.open.body}</p>
        </SectionHeading>
        <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-fd-border bg-fd-border sm:mt-14 sm:grid-cols-2 lg:grid-cols-3">
          {t.open.items.map((item, index) => {
            const Icon = openIcons[index];
            const content = (
              <>
                <span className="flex size-9 items-center justify-center rounded-lg border border-fd-border bg-fd-card text-fd-primary">
                  <Icon aria-hidden strokeWidth={1.75} className="size-4.5" />
                </span>
                <h3 className="mt-4 font-medium">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-pretty text-fd-muted-foreground">{item.body}</p>
              </>
            );
            return (
              <li key={item.title} className="bg-fd-background">
                {"href" in item && item.href ? (
                  <Link
                    href={path(item.href)}
                    className={`block h-full p-6 transition-colors hover:bg-fd-card sm:p-7 focus-visible:-outline-offset-2 ${focusRing}`}
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="h-full p-6 sm:p-7">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-10 flex flex-col items-center gap-5">
          <GitHubButton lang={lang} />
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <ExternalLink href={repoUrl}>{t.open.repo}</ExternalLink>
            <ExternalLink href={`${releasesUrl}/latest`}>{t.open.release}</ExternalLink>
            <ExternalLink href={`${repoUrl}/blob/main/CHANGELOG.md`}>{t.open.changelog}</ExternalLink>
            <ExternalLink href={`${repoUrl}/blob/main/LICENSE`}>{t.open.licence}</ExternalLink>
          </div>
        </div>
      </Section>

      <Section labelledBy="lessons-heading">
        <SectionHeading id="lessons-heading" eyebrow={t.lessons.eyebrow} title={t.lessons.title}>
          <p className="mt-4 text-pretty text-fd-muted-foreground">{t.lessons.body}</p>
        </SectionHeading>
        <ol className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {t.lessons.items.map((lesson, index) => (
            <li key={lesson}>
              <Reveal delay={(index % 3) * 0.08} distance={16}>
                <Link
                  href={path(`/docs/quickstart#step${index + 1}`)}
                  className={`group flex items-center gap-4 rounded-xl border border-fd-border bg-fd-card px-5 py-4 transition-colors hover:border-fd-primary/40 ${focusRing}`}
                >
                  <span className="font-mono text-sm text-fd-primary tabular-nums">
                    {digits(String(index + 1).padStart(2, "0"))}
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
                  href={path("/docs/downloads#greenhouse-lab")}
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
