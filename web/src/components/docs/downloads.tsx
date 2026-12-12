import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CodeBlockTab, CodeBlockTabs, CodeBlockTabsList, CodeBlockTabsTrigger } from "fumadocs-ui/components/codeblock";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { cn } from "cn";
import { Apple, AppWindow, ArrowUpRight, Box, ChevronDown, Download, FileArchive, FileCheck2, FileCode2, Globe, LayoutTemplate, Lock, Package, Sparkles, Terminal } from "lucide-react";
import { CopyHash } from "@/components/docs/copy-hash";
import { Logo } from "@/components/logo";
import { localePath, type Locale } from "@/lib/i18n";
import { installCommand, packageVersion, repoUrl, siteOrigin } from "@/lib/shared";

type File = { platform: string; name: string; size: number; url: string; sha256: string };
type Release = { version: string; prerelease: boolean; date: string; page: string; files: File[] };
type Asset = { name: string; size: number; url: string; sha256: string };
type OwnRelease = { repo: string; version: string; tag: string; date: string; page: string; assets: Asset[] };
type Snapshot = { updated: string; products: Record<string, { repo: string; releases: Release[] }>; greenhouse_lab?: OwnRelease };

function snapshot(): Snapshot {
  return JSON.parse(readFileSync(join(process.cwd(), "data", "releases.json"), "utf8")) as Snapshot;
}

const MEMBERS = "https://openstudiocoalition.org/";

const t = {
  en: {
    version: "Version",
    date: "Released",
    files: "Download",
    rc: "release candidate",
    alpha: "preview",
    members: "Free account at openstudiocoalition.org",
    sdk: "SDK",
    updated: "Versions as of",
    mb: "MB",
    platforms: {
      windows: "Windows",
      "windows-zip": "Windows ZIP (portable)",
      "macos-arm64": "macOS Apple silicon",
      "macos-x86_64": "macOS Intel",
      "ubuntu-20.04": "Ubuntu 20.04",
      "ubuntu-22.04": "Ubuntu 22.04",
      "ubuntu-24.04": "Ubuntu 24.04",
      sketchup: ".rbz for SketchUp",
    } as Record<string, string>,
  },
  fa: {
    version: "نسخه",
    date: "انتشار",
    files: "دانلود",
    rc: "نسخهٔ آزمایشی",
    alpha: "پیش‌نمایش",
    members: "حساب رایگان در openstudiocoalition.org",
    sdk: "SDK",
    updated: "نسخه‌ها تا تاریخ",
    mb: "مگابایت",
    platforms: {
      windows: "ویندوز",
      "windows-zip": "ویندوز ZIP (بدون نصب)",
      "macos-arm64": "مک Apple silicon",
      "macos-x86_64": "مک اینتل",
      "ubuntu-20.04": "اوبونتو 20.04",
      "ubuntu-22.04": "اوبونتو 22.04",
      "ubuntu-24.04": "اوبونتو 24.04",
      sketchup: "فایل .rbz اسکچاپ",
    } as Record<string, string>,
  },
};

const APP_SDK: Record<string, string> = { "1.12": "3.11", "1.11": "3.11", "1.10": "3.10", "1.9": "3.9", "1.8": "3.8", "1.7": "3.7" };
/** Minor versions Greenhouse Lab is tested with. */
const TESTED: Record<string, string[]> = { app: ["1.12", "1.10"], sdk: ["3.11", "3.10"] };

const text = {
  en: {
    recommended: "Recommended",
    newest: "Newest download",
    tested: "Tested with Greenhouse Lab",
    older: "Older versions",
    free: "Free account",
    copied: "Copied",
    sha: "Copy SHA-256",
    github: "Open on GitHub",
    notes: "Release notes",
  },
  fa: {
    recommended: "پیشنهادی",
    newest: "جدیدترین دانلود",
    tested: "آزمایش‌شده با Greenhouse Lab",
    older: "نسخه‌های قدیمی‌تر",
    free: "حساب رایگان",
    copied: "کپی شد",
    sha: "کپی SHA-256",
    github: "باز کردن در گیت‌هاب",
    notes: "یادداشت‌های انتشار",
  },
};

function WindowsIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0" fill="currentColor">
      <path d="M1 2.6 6.8 1.8v5.3H1zM7.6 1.7 15 .6v6.5H7.6zM1 7.9h5.8v5.3L1 12.4zM7.6 7.9H15v6.5l-7.4-1z" />
    </svg>
  );
}

function PlatformIcon({ platform }: { platform: string }) {
  if (platform.startsWith("windows")) return <WindowsIcon />;
  if (platform.startsWith("macos")) return <Apple aria-hidden className="size-4 shrink-0" />;
  if (platform.startsWith("ubuntu")) return <Terminal aria-hidden className="size-4 shrink-0" />;
  if (platform === "sketchup") return <Box aria-hidden className="size-4 shrink-0" />;
  return <Package aria-hidden className="size-4 shrink-0" />;
}

/** Tells apart files that share a platform (for example EnergyPlus x86_64 and arm64 installers). */
function variant(f: File): string {
  const arch = /(arm64|i386|x86_64)/.exec(f.name)?.[1];
  const hardened = f.name.includes("HardenedRuntime") ? " · hardened" : "";
  return arch ? `${arch}${hardened}` : hardened.slice(3);
}

function Badge({ tone, children }: { tone: "primary" | "muted" | "warn"; children: React.ReactNode }) {
  const cls = {
    primary: "bg-fd-primary text-fd-primary-foreground",
    muted: "bg-fd-muted text-fd-muted-foreground",
    warn: "bg-(--heat-color)/10 text-(--heat-color)",
  }[tone];
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4", cls)}>{children}</span>;
}

function ReleaseCard({ product, release: r, lang, featured, tested }: { product: string; release: Release; lang: Locale; featured?: boolean; tested?: boolean }) {
  const l = t[lang];
  const x = text[lang];
  const minor = r.version.split(".").slice(0, 2).join(".");
  const tag = r.version.includes("alpha") ? l.alpha : r.prerelease ? l.rc : null;
  const sdk = product === "app" ? APP_SDK[minor] : undefined;
  const members = !r.files.length && product === "app" && !r.prerelease;
  const dup = new Set(r.files.map((f) => f.platform).filter((p, i, a) => a.indexOf(p) !== i));

  return (
    <li className={cn("rounded-xl border p-4", featured ? "border-fd-primary/40 bg-fd-card shadow-sm ring-1 ring-fd-primary/10" : "border-fd-border bg-fd-card/50")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <a href={r.page} target="_blank" rel="noreferrer" dir="ltr" className="font-mono text-base font-semibold text-fd-foreground hover:underline">
          {r.version}
        </a>
        <div className="flex flex-wrap items-center gap-1.5">
          {featured ? (
            <Badge tone="primary">
              <Sparkles aria-hidden className="me-1 size-3" />
              {r.prerelease ? x.newest : x.recommended}
            </Badge>
          ) : null}
          {tag ? <Badge tone="warn">{tag}</Badge> : null}
          {members ? (
            <Badge tone="muted">
              <Lock aria-hidden className="me-1 size-3" />
              {x.free}
            </Badge>
          ) : null}
          {tested ? <Badge tone="muted">{x.tested}</Badge> : null}
        </div>
        <span className="ms-auto flex items-center gap-3 text-xs text-fd-muted-foreground">
          {sdk ? (
            <span dir="ltr">
              {l.sdk} {sdk}
            </span>
          ) : null}
          <time dateTime={r.date} dir="ltr" className="tabular-nums">
            {r.date}
          </time>
        </span>
      </div>

      {r.files.length ? (
        <ul className={cn("mt-3 grid gap-2", featured ? "lg:grid-cols-2" : "md:grid-cols-2")}>
          {r.files.map((f) => {
            const v = dup.has(f.platform) ? variant(f) : "";
            return (
              <li key={f.name} className="flex flex-wrap items-center gap-2 rounded-lg border border-fd-border bg-fd-background p-1.5">
                <a
                  href={f.url}
                  className="group inline-flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors hover:bg-fd-primary/10 hover:text-fd-primary focus-visible:outline-2 focus-visible:outline-fd-primary"
                >
                  <PlatformIcon platform={f.platform} />
                  <span className="min-w-0">
                    {l.platforms[f.platform] ?? f.platform}
                    {v ? (
                      <span dir="ltr" className="ms-1.5 font-mono text-[11px] font-normal text-fd-muted-foreground">
                        {v}
                      </span>
                    ) : null}
                  </span>
                  <span dir="ltr" className="ms-auto flex items-center gap-1.5 text-xs font-normal text-fd-muted-foreground tabular-nums">
                    {Math.round(f.size / 1e6)} {l.mb}
                    <Download aria-hidden className="size-3.5 transition-transform group-hover:translate-y-0.5 motion-reduce:transition-none" />
                  </span>
                </a>
                {f.sha256 ? <CopyHash hash={f.sha256} label={x.sha} copied={x.copied} /> : null}
              </li>
            );
          })}
        </ul>
      ) : members ? (
        <a href={MEMBERS} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-fd-border bg-fd-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-fd-primary/40 hover:text-fd-primary">
          <Lock aria-hidden className="size-3.5" />
          {l.members}
          <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
        </a>
      ) : (
        <a href={r.page} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-sm text-fd-muted-foreground hover:text-fd-foreground">
          {x.github}
          <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
        </a>
      )}
    </li>
  );
}

/**
 * Official releases from GitHub, as saved by tools/releases/snapshot.py.
 * The newest usable release is the featured "Recommended" card; the rest
 * collapse under "Older versions". One responsive layout, no wide table.
 */
export function ReleaseTable({ product, lang = "en" }: { product: "app" | "sdk" | "sketchup" | "energyplus"; lang?: Locale }) {
  const data = snapshot();
  const { releases } = data.products[product];
  const l = t[lang];
  const x = text[lang];
  const best = releases.find((r) => r.files.length && !r.version.includes("alpha")) ?? releases[0];
  const rest = releases.filter((r) => r !== best);
  const isTested = (r: Release) => TESTED[product]?.includes(r.version.split(".").slice(0, 2).join(".")) ?? false;

  return (
    <div className="not-prose my-6">
      <ul className="flex flex-col gap-3">
        <ReleaseCard product={product} release={best} lang={lang} featured tested={isTested(best)} />
      </ul>
      {rest.length ? (
        <details className="group mt-3 rounded-xl border border-fd-border bg-fd-card/30">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-primary [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            {x.older}
            <span className="tabular-nums">({rest.length})</span>
          </summary>
          <ul className="flex flex-col gap-3 p-3 pt-0">
            {rest.map((r) => (
              <ReleaseCard key={r.version} product={product} release={r} lang={lang} tested={isTested(r)} />
            ))}
          </ul>
        </details>
      ) : null}
      <p className="mt-2 text-xs text-fd-muted-foreground">
        {l.updated} <span dir="ltr">{data.updated}</span> · <span dir="ltr">github.com/{data.products[product].repo}</span>
      </p>
    </div>
  );
}

/** The OpenStudio setup helper on this deployment's origin. */
export function SetupCommand({ args }: { args?: string }) {
  const code = `uv run ${siteOrigin()}/openstudio.py${args ? ` ${args}` : ""}`;
  return (
    <div dir="ltr">
      <ServerCodeBlock code={code} lang="bash" />
    </div>
  );
}

const tools = [
  {
    name: "Ladybug Tools (Honeybee)",
    url: "https://www.ladybug.tools/",
    en: "Model in Rhino and Grasshopper and export to OpenStudio. The measures run on Honeybee models with named zones.",
    fa: "مدل‌سازی در راینو و گرس‌هاپر و خروجی به OpenStudio. مژرها روی مدل‌های Honeybee با زون‌های نام‌دار اجرا می‌شوند.",
  },
  {
    name: "Building Component Library (BCL)",
    url: "https://bcl.nlr.gov/",
    en: "The official library of OpenStudio measures and components, also searchable from inside the application.",
    fa: "کتابخانهٔ رسمی مژرها و اجزای OpenStudio که از داخل برنامه هم قابل جست‌وجوست.",
  },
  {
    name: "Climate.OneBuilding.Org",
    url: "https://climate.onebuilding.org/",
    en: "Free TMYx weather files (EPW) for thousands of stations, Iran included. The weather behind the climate explorer.",
    fa: "فایل‌های رایگان اقلیم TMYx (EPW) برای هزاران ایستگاه، از جمله ایران. همان اقلیم‌های کاوشگر سایت.",
  },
  {
    name: "Elements",
    url: "https://bigladdersoftware.com/projects/elements/",
    en: "A free editor for EPW weather files by Big Ladder Software: inspect, chart and adjust a weather year.",
    fa: "ویرایشگر رایگان فایل اقلیم EPW از Big Ladder Software: بررسی، نمودار و اصلاح سال اقلیمی.",
  },
  {
    name: "DView",
    url: "https://github.com/NatLabRockies/wex",
    en: "Time-series viewer for EnergyPlus SQL and CSV output. It ships with OpenStudio Application.",
    fa: "نمایشگر سری زمانی خروجی SQL و CSV انرژی‌پلاس که همراه OpenStudio Application نصب می‌شود.",
  },
  {
    name: "OpenStudio documentation",
    url: "https://natlabrockies.github.io/OpenStudio-user-documentation/",
    en: "The official user guide: the application, measures, the command line and workflows.",
    fa: "راهنمای رسمی کاربر: برنامه، مژرها، خط فرمان و روند کار.",
  },
  {
    name: "Unmet Hours",
    url: "https://unmethours.com/",
    en: "The question-and-answer community for building energy simulation. Search before you ask.",
    fa: "انجمن پرسش و پاسخ شبیه‌سازی انرژی ساختمان. پیش از پرسیدن جست‌وجو کنید.",
  },
  {
    name: "uv",
    url: "https://docs.astral.sh/uv/getting-started/installation/",
    en: "Runs the one-command installers on this site. One install, no Python setup needed.",
    fa: "دستورهای نصب یک‌خطی این سایت را اجرا می‌کند. یک بار نصب، بدون نیاز به راه‌اندازی پایتون.",
  },
];

export function ToolCards({ lang = "en" }: { lang?: Locale }) {
  return (
    <ul className="not-prose my-6 grid gap-3 sm:grid-cols-2">
      {tools.map((tool) => (
        <li key={tool.name}>
          <a
            href={tool.url}
            target="_blank"
            rel="noreferrer"
            className="group flex h-full flex-col gap-1.5 rounded-xl border border-fd-border bg-fd-card p-4 transition-colors hover:border-fd-primary/40"
          >
            <span className="inline-flex items-center gap-1 font-medium" dir="ltr">
              {tool.name}
              <ArrowUpRight aria-hidden className="size-3.5 text-fd-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
            <span className="text-sm leading-6 text-pretty text-fd-muted-foreground">{tool[lang]}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const own = {
  en: {
    tagline: "Our own product: the measures, the Windows app and the model for OpenStudio, free and open source.",
    release: "Release",
    released: "Released",
    notes: "Release notes",
    changelog: "CHANGELOG",
    install: "Installation guide",
    settings: "Recommended settings",
    tutorial: "Studio 01 tutorial",
    cmdTitle: "Install the measures with one command",
    cmdBody: "With uv, this puts the Greenhouse Lab measures into My Measures of OpenStudio Application and checks each one.",
    sums: "SHA-256 of install.py",
    download: "Download",
    sha: "Copy SHA-256",
    copied: "Copied",
    full: "Full SHA-256",
    templatesTitle: "Templates",
    templatesBody: "Ready-made greenhouse models you can open in OpenStudio and change: sunspace, high tunnel and more.",
    templatesLink: "Open the template gallery",
    mb: "MB",
    kb: "KB",
    cards: {
      measures: ["Measures for OpenStudio (ZIP)", "The measures, the Studio 01 model (Studio-01.osm) and START.txt. For anyone using OpenStudio Application who prefers to copy files by hand."],
      windows: ["Windows app (x64)", "The companion app with its own embedded Python, ready to run. For Windows users who want the viewers and tools without installing Python."],
      source: ["Source code", "Every file of this release, for people who want to read, check or build it themselves. For developers and reviewers."],
      site: ["Website (offline copy)", "This site as static files, to read the documentation and open the tools without a network."],
      sums: ["Checksums (SHA256.txt)", "The SHA-256 of every file in this release, to check your download."],
    } as Record<string, [string, string]>,
  },
  fa: {
    tagline: "محصول خودمان: مژرها، برنامهٔ ویندوز و مدل برای OpenStudio، رایگان و متن‌باز.",
    release: "انتشار",
    released: "تاریخ انتشار",
    notes: "یادداشت‌های انتشار",
    changelog: "CHANGELOG",
    install: "راهنمای نصب",
    settings: "تنظیمات پیشنهادی",
    tutorial: "آموزش استودیو ۰۱",
    cmdTitle: "نصب مژرها با یک دستور",
    cmdBody: "با uv، این دستور مژرهای Greenhouse Lab را در My Measures برنامهٔ OpenStudio Application می‌گذارد و هر کدام را بررسی می‌کند.",
    sums: "SHA-256 فایل ⁦install.py⁩",
    download: "دانلود",
    sha: "کپی SHA-256",
    copied: "کپی شد",
    full: "مقدار کامل SHA-256",
    templatesTitle: "قالب‌ها",
    templatesBody: "مدل‌های آمادهٔ گلخانه که در OpenStudio باز می‌کنید و تغییر می‌دهید: گلخانهٔ چسبیده، تونل بلند و بیشتر.",
    templatesLink: "باز کردن گالری قالب‌ها",
    mb: "مگابایت",
    kb: "کیلوبایت",
    cards: {
      measures: ["مژرها برای OpenStudio (ZIP)", "مژرها، مدل استودیو ۰۱ (⁦Studio-01.osm⁩) و ⁦START.txt⁩. برای کسانی که با OpenStudio Application کار می‌کنند و ترجیح می‌دهند فایل‌ها را خودشان کپی کنند."],
      windows: ["برنامهٔ ویندوز (x64)", "برنامهٔ همراه با Python داخلی خودش، آمادهٔ اجرا. برای کاربران ویندوز که ابزارها و نمایشگرها را بدون نصب Python می‌خواهند."],
      source: ["کد منبع", "همهٔ فایل‌های این انتشار، برای کسانی که می‌خواهند خودشان بخوانند، بررسی کنند یا بسازند. برای توسعه‌دهندگان و داوران."],
      site: ["وب‌سایت (نسخهٔ آفلاین)", "همین سایت به‌صورت فایل‌های ایستا، برای خواندن مستندات و باز کردن ابزارها بدون اینترنت."],
      sums: ["جمع‌های بررسی (⁦SHA256.txt⁩)", "SHA-256 همهٔ فایل‌های این انتشار، برای بررسی دانلود شما."],
    } as Record<string, [string, string]>,
  },
};

/** Which card an asset of our release belongs to; the second source ZIP has the same bytes as the first. */
const CARD_OF: Record<string, { key: string; icon: typeof Package }> = {
  "Greenhouse-Lab-OpenStudio-Measures.zip": { key: "measures", icon: FileArchive },
  "OpenStudio-Greenhouse-Lab-Windows-x64.zip": { key: "windows", icon: AppWindow },
  "Greenhouse-Lab-Full-Source.zip": { key: "source", icon: FileCode2 },
  "openstudio-greenhouse-lab-site.zip": { key: "site", icon: Globe },
  "Greenhouse-Lab-SHA256.txt": { key: "sums", icon: FileCheck2 },
};
const CARD_ORDER = ["measures", "windows", "source", "site", "sums"];

function sizeText(bytes: number, lang: Locale): string {
  const o = own[lang];
  const nf = (n: number, d: number) => n.toLocaleString(lang === "fa" ? "fa-IR" : "en-US", { maximumFractionDigits: d });
  return bytes >= 1e6 ? `${nf(bytes / 1e6, 1)} ${o.mb}` : `${nf(Math.max(1, bytes / 1e3), 0)} ${o.kb}`;
}

function dateText(iso: string, lang: Locale): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat(lang === "fa" ? "fa-IR-u-ca-gregory" : "en-US", { dateStyle: "long", timeZone: "UTC" }).format(d);
}

/** Whether the template library (`templates/catalog.json`) exists in the repository this site is built from. */
function hasTemplates(): boolean {
  return existsSync(join(process.cwd(), "..", "templates", "catalog.json"));
}

function PillLink({ href, children, external }: { href: string; children: React.ReactNode; external?: boolean }) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="inline-flex items-center gap-1.5 rounded-full border border-fd-border bg-fd-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-[#13694a]/50 hover:text-[#13694a] focus-visible:outline-2 focus-visible:outline-fd-primary dark:hover:text-[#7fd3a9]"
    >
      {children}
      {external ? <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" /> : null}
    </a>
  );
}

const qs = {
  en: {
    hero: "Greenhouse Lab",
    subtitle: "Measures for OpenStudio, a desktop app and ready-made models to study greenhouses and attached sunspaces. Free and open source.",
    install: "Install",
    reference: "Reference",
    mockLabel: "Example output of the measure installer",
    values: [
      ["Measures that work inside OpenStudio", "Six measures that build a greenhouse, set it up, check the model and write the report, right in My Measures."],
      ["A desktop app with a guided study", "The companion app walks you through Studio 01, from the model to the report, with viewers for your results."],
      ["Free and open source", "MIT licence, in English and Persian. Read it, check it, change it."],
    ] as [string, string][],
    quickstart: "Quickstart",
    quickstartLead: "From nothing to your first report in three steps.",
    s1: "Install",
    s1Lead: "Pick the way that suits you. Every way installs the same release.",
    tabs: { measures: "Measures (uv)", windows: "Windows app", uvx: "App with uv", zip: "Manual ZIP", source: "From source" },
    update: "Update",
    measuresBody: "Needs uv and OpenStudio Application. This puts the measures into My Measures and checks each one.",
    measuresUpdate: "To update, run it again with --update. It backs up your copy and replaces it:",
    windowsBody: "Download the ZIP, extract it under your user folder (for example C:\\Users\\you\\GreenhouseLab) and start the app from there. No Python needed.",
    windowsNote: "Windows may show SmartScreen for a new file. The SHA-256 below lets you check the download first.",
    uvxBody: "No exe and no SmartScreen. Needs uv. The wheel name is exact because uv accepts only the standard form.",
    zipBody: "Download the measures ZIP, extract it and copy the measure folders into My Measures. START.txt explains it in two minutes.",
    sourceBody: "For developers and reviewers. Needs Git and Python 3.10 or later.",
    download: "Download",
    sha: "Copy SHA-256",
    copied: "Copied",
    s2: "Open OpenStudio and add the measures",
    s2Body: "Open OpenStudio Application, load a model and find Greenhouse Lab under My Measures. Or open the Greenhouse Lab app and follow its guided study.",
    s2Link: "Read the tutorial",
    s3: "Run your first study",
    s3Body: "Start with Studio 01 or a template, run it, then read the report. The report says what it saw and what to check.",
    s3Links: ["Studio 01 tutorial", "Templates", "Companion app"],
    next: "Next steps",
    settings: "Recommended settings",
    doctor: "Model Doctor",
    templates: "Templates",
    signing: "Code signing policy",
    changelog: "CHANGELOG",
    all: "All files in this release",
    allLead: "Every file of the release, with its size and SHA-256.",
    released: "Released",
    notes: "Release notes",
    full: "Full SHA-256",
    tail: [
      ["measures", "Measures for OpenStudio (ZIP)"],
      ["windows", "Windows app (x64)"],
      ["source", "Source code"],
      ["site", "Website (offline copy)"],
      ["sums", "Checksums (SHA256.txt)"],
    ] as [string, string][],
  },
  fa: {
    hero: "Greenhouse Lab",
    subtitle: "مژرهایی برای OpenStudio، یک برنامهٔ دسکتاپ و مدل‌های آماده برای بررسی گلخانه و گلخانهٔ چسبیده. رایگان و متن‌باز.",
    install: "نصب",
    reference: "مرجع",
    mockLabel: "نمونهٔ خروجی نصب‌کنندهٔ مژرها",
    values: [
      ["مژرهایی که درون OpenStudio کار می‌کنند", "شش مژر که گلخانه می‌سازند، آن را تنظیم می‌کنند، مدل را بررسی می‌کنند و گزارش می‌نویسند، مستقیم در My Measures."],
      ["برنامهٔ دسکتاپ با مطالعهٔ گام‌به‌گام", "برنامهٔ همراه شما را از مدل تا گزارش در استودیو ۰۱ همراهی می‌کند و نمایشگرهایی برای نتایج دارد."],
      ["رایگان و متن‌باز", "با پروانهٔ MIT، به دو زبان فارسی و انگلیسی. می‌توانید آن را بخوانید، بررسی کنید و تغییر دهید."],
    ] as [string, string][],
    quickstart: "شروع سریع",
    quickstartLead: "از هیچ تا نخستین گزارش، در سه گام.",
    s1: "نصب",
    s1Lead: "روشی را که به کارتان می‌آید برگزینید. همهٔ روش‌ها یک انتشار را نصب می‌کنند.",
    tabs: { measures: "مژرها (uv)", windows: "برنامهٔ ویندوز", uvx: "برنامه با uv", zip: "ZIP دستی", source: "از کد منبع" },
    update: "به‌روزرسانی",
    measuresBody: "به uv و OpenStudio Application نیاز دارد. این دستور مژرها را در My Measures می‌گذارد و هر کدام را بررسی می‌کند.",
    measuresUpdate: "برای به‌روزرسانی، همین دستور را با ⁦--update⁩ دوباره اجرا کنید. از نسخهٔ شما پشتیبان می‌گیرد و آن را جایگزین می‌کند:",
    windowsBody: "فایل ZIP را دانلود کنید، آن را زیر پوشهٔ کاربری خودتان باز کنید (مثلاً C:\\Users\\you\\GreenhouseLab) و برنامه را از همان‌جا اجرا کنید. به Python نیازی نیست.",
    windowsNote: "ممکن است ویندوز برای یک فایل تازه SmartScreen نشان دهد. با SHA-256 زیر می‌توانید دانلود را پیش از اجرا بررسی کنید.",
    uvxBody: "بدون فایل exe و بدون SmartScreen. به uv نیاز دارد. نام فایل wheel باید دقیق باشد، چون uv فقط شکل استاندارد را می‌پذیرد.",
    zipBody: "ZIP مژرها را دانلود کنید، آن را باز کنید و پوشهٔ مژرها را در My Measures کپی کنید. فایل START.txt آن را در دو دقیقه توضیح می‌دهد.",
    sourceBody: "برای توسعه‌دهندگان و داوران. به Git و Python نسخهٔ ۳٫۱۰ یا جدیدتر نیاز دارد.",
    download: "دانلود",
    sha: "کپی SHA-256",
    copied: "کپی شد",
    s2: "OpenStudio را باز کنید و مژرها را بیفزایید",
    s2Body: "OpenStudio Application را باز کنید، یک مدل بارگذاری کنید و Greenhouse Lab را در My Measures پیدا کنید. یا برنامهٔ Greenhouse Lab را باز کنید و مطالعهٔ گام‌به‌گام آن را دنبال کنید.",
    s2Link: "خواندن آموزش",
    s3: "نخستین مطالعهٔ خود را اجرا کنید",
    s3Body: "با استودیو ۰۱ یا یکی از قالب‌ها شروع کنید، آن را اجرا کنید و سپس گزارش را بخوانید. گزارش می‌گوید چه دیده و چه چیزی را باید بررسی کنید.",
    s3Links: ["آموزش استودیو ۰۱", "قالب‌ها", "برنامهٔ همراه"],
    next: "گام‌های بعدی",
    settings: "تنظیمات پیشنهادی",
    doctor: "Model Doctor",
    templates: "قالب‌ها",
    signing: "سیاست امضای کد",
    changelog: "CHANGELOG",
    all: "همهٔ فایل‌های این انتشار",
    allLead: "همهٔ فایل‌های انتشار، با اندازه و SHA-256 هر کدام.",
    released: "تاریخ انتشار",
    notes: "یادداشت‌های انتشار",
    full: "مقدار کامل SHA-256",
    tail: [
      ["measures", "مژرها برای OpenStudio (ZIP)"],
      ["windows", "برنامهٔ ویندوز (x64)"],
      ["source", "کد منبع"],
      ["site", "وب‌سایت (نسخهٔ آفلاین)"],
      ["sums", "جمع‌های بررسی (SHA256.txt)"],
    ] as [string, string][],
  },
};

const MEASURE_IDS = [
  "greenhouse_performance_report",
  "greenhouse_window_control",
  "persian_sunspace_retrofit",
  "greenhouse_doctor",
  "greenhouse_geometry",
  "greenhouse_preset",
];

/** The real output of `persian_sunspace/installer.py` on a first install, as a terminal window (always LTR). */
function InstallerMock({ label }: { label: string }) {
  const n = MEASURE_IDS.length;
  return (
    <figure dir="ltr" className="not-prose my-0 min-w-0 overflow-hidden rounded-xl border border-[#0d3d2b] bg-[#0b1f17] text-left shadow-lg" aria-label={label}>
      <div className="flex items-center gap-1.5 border-b border-white/10 bg-white/[0.04] px-3 py-2">
        <span aria-hidden className="size-2.5 rounded-full bg-[#ff6b5e]/80" />
        <span aria-hidden className="size-2.5 rounded-full bg-[#f5bf4f]/80" />
        <span aria-hidden className="size-2.5 rounded-full bg-[#5ac864]/80" />
        <figcaption className="ms-2 truncate font-mono text-xs text-white/55">{label}</figcaption>
      </div>
      <pre className="m-0 overflow-x-auto p-4 font-mono text-[12.5px] leading-6 text-[#d7efe3]">
        <code>
          <span className="text-[#7fd3a9]">$ </span>
          {installCommand()}
          {"\n"}
          <span className="text-white/60">OpenStudio Application: C:\Program Files\OpenStudioApplication-1.12.0\bin\OpenStudioApp.exe{"\n"}</span>
          <span className="text-white/60">My Measures: C:\Users\you\OpenStudio\Measures{"\n"}</span>
          {MEASURE_IDS.map((m) => (
            <span key={m} className="text-white/60">
              {"  "}
              {m}: <span className="text-[#f5bf4f]">missing</span>
              {"\n"}
            </span>
          ))}
          <span className="font-semibold text-[#7fd3a9]">
            Greenhouse Lab {packageVersion} ready. {n}/{n} measures verified.
          </span>
          {"\n"}
          Reopen OpenStudio Application and search My Measures for Greenhouse Lab.
        </code>
      </pre>
    </figure>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 gap-3 sm:gap-4">
      <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-[#13694a] text-sm font-semibold text-white">{n}</span>
      <div className="min-w-0 flex-1 space-y-3">
        <h3 className="m-0 text-lg font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

function Code({ code }: { code: string }) {
  return (
    <div dir="ltr" className="min-w-0 max-w-full [&_figure>div[tabindex]]:me-10">
      <ServerCodeBlock code={code} lang="bash" codeblock={{ className: "my-0" }} />
    </div>
  );
}

function DownloadButton({ asset, label, lang }: { asset: Asset; label: string; lang: Locale }) {
  return (
    <a
      href={`${repoUrl}/releases/latest/download/${asset.name}`}
      className="inline-flex items-center gap-2 rounded-lg bg-[#13694a] px-3.5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#13694a]"
    >
      <Download aria-hidden className="size-4" />
      {label}
      <span className="text-xs font-normal opacity-90">{sizeText(asset.size, lang)}</span>
    </a>
  );
}

/**
 * Our own latest release, first on the Downloads page. Reads `greenhouse_lab`
 * from the snapshot (tools/releases/snapshot.py); links use
 * `releases/latest/download/<name>` so they never go stale. The layout
 * follows the quickstart-first pattern: hero, a real installer transcript,
 * three value cards, numbered quickstart, next steps, then every file.
 */
export function GreenhouseLabDownloads({ lang = "en" }: { lang?: Locale }) {
  const gl = snapshot().greenhouse_lab;
  if (!gl) return null;
  const o = own[lang];
  const q = qs[lang];
  const nf = (n: number) => n.toLocaleString(lang === "fa" ? "fa-IR" : "en-US", { minimumIntegerDigits: 2 });
  const byName = new Map(gl.assets.map((a) => [a.name, a]));
  const cards = CARD_ORDER.flatMap((key) => {
    const name = Object.keys(CARD_OF).find((n) => CARD_OF[n].key === key)!;
    const asset = byName.get(name);
    return asset ? [{ key, asset, Icon: CARD_OF[name].icon }] : [];
  });
  const templates = hasTemplates();
  const signing = existsSync(join(process.cwd(), "content", "docs", "code-signing.mdx"));
  const win = byName.get("OpenStudio-Greenhouse-Lab-Windows-x64.zip");
  const zip = byName.get("Greenhouse-Lab-OpenStudio-Measures.zip");
  const wheelName = gl.assets.find((a) => a.name.endsWith(".whl"))?.name ?? `greenhouse_lab-${packageVersion}-py3-none-any.whl`;
  const wheelUrl = `${repoUrl}/releases/latest/download/${wheelName}`;
  const tabs: { id: keyof typeof q.tabs; body: React.ReactNode }[] = [
    {
      id: "measures",
      body: (
        <>
          <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.measuresBody}</p>
          <Code code={installCommand()} />
          <p className="m-0 text-sm font-medium">{q.update}</p>
          <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.measuresUpdate}</p>
          <Code code={`${installCommand()} --update`} />
        </>
      ),
    },
    {
      id: "windows",
      body: (
        <>
          <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.windowsBody}</p>
          {win ? (
            <div className="flex flex-wrap items-center gap-2">
              <DownloadButton asset={win} label={q.download} lang={lang} />
              {win.sha256 ? <CopyHash hash={win.sha256} label={q.sha} copied={q.copied} /> : null}
            </div>
          ) : null}
          {win?.sha256 ? <code dir="ltr" className="block text-left font-mono text-xs break-all text-fd-muted-foreground select-all">SHA-256 {win.sha256}</code> : null}
          <p className="m-0 text-xs text-pretty text-fd-muted-foreground">{q.windowsNote}</p>
        </>
      ),
    },
    {
      id: "uvx",
      body: (
        <>
          <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.uvxBody}</p>
          <Code code={`uvx --from ${wheelUrl} openstudio-greenhouse-lab`} />
        </>
      ),
    },
    {
      id: "zip",
      body: (
        <>
          <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.zipBody}</p>
          {zip ? (
            <div className="flex flex-wrap items-center gap-2">
              <DownloadButton asset={zip} label={q.download} lang={lang} />
              {zip.sha256 ? <CopyHash hash={zip.sha256} label={q.sha} copied={q.copied} /> : null}
            </div>
          ) : null}
        </>
      ),
    },
    {
      id: "source",
      body: (
        <>
          <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.sourceBody}</p>
          <Code code={`git clone ${repoUrl}.git\ncd openstudio-greenhouse-lab\npython -m pip install .\nopenstudio-greenhouse-lab`} />
        </>
      ),
    },
  ];
  const next: [string, string, boolean][] = [
    [q.settings, localePath(lang, "/docs/recommended-settings"), false],
    [q.doctor, localePath(lang, "/docs/measures/model-doctor"), false],
    ...(templates ? ([[q.templates, localePath(lang, "/docs/templates"), false]] as [string, string, boolean][]) : []),
    ...(signing ? ([[q.signing, localePath(lang, "/docs/code-signing"), false]] as [string, string, boolean][]) : []),
    [q.changelog, `${repoUrl}/blob/main/CHANGELOG.md`, true],
  ];
  const btn = "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#13694a]";

  return (
    <div className="not-prose my-6 space-y-8">
      <section className="grid min-w-0 gap-6 rounded-2xl border border-[#13694a]/30 bg-[#13694a]/[0.04] p-5 sm:p-6 dark:border-[#13694a]/60 dark:bg-[#13694a]/10">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Logo size="lg" title="Greenhouse Lab" className="size-12" />
            <h2 id="greenhouse-lab" className="m-0 scroll-mt-24 text-2xl font-semibold" dir="ltr">{q.hero}</h2>
            <span dir="ltr" className="inline-flex items-center rounded-full bg-[#13694a] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">{gl.tag}</span>
          </div>
          <p className="text-base text-pretty text-fd-muted-foreground">{q.subtitle}</p>
          <div className="flex flex-wrap gap-2">
            <a href="#quickstart" className={cn(btn, "bg-[#13694a] text-white hover:opacity-90")}>{q.install}</a>
            <a href={localePath(lang, "/docs")} className={cn(btn, "border border-fd-border bg-fd-background hover:border-[#13694a]/50")}>{q.reference}</a>
          </div>
          <p className="text-xs text-fd-muted-foreground">
            {q.released} <time dateTime={gl.date}>{dateText(gl.date, lang)}</time>
          </p>
        </div>
        <InstallerMock label={q.mockLabel} />
      </section>

      <ul className="grid gap-3 md:grid-cols-3">
        {q.values.map(([title, body], i) => (
          <li key={title} className="min-w-0 rounded-xl border border-fd-border bg-fd-card p-4">
            <span className="font-mono text-sm font-semibold text-[#13694a] dark:text-[#7fd3a9]">{nf(i + 1)}</span>
            <h3 className="mt-2 mb-1 text-base font-semibold">{title}</h3>
            <p className="m-0 text-sm leading-6 text-pretty text-fd-muted-foreground">{body}</p>
          </li>
        ))}
      </ul>

      <section id="quickstart" className="scroll-mt-24 min-w-0 rounded-2xl border border-[#13694a]/30 bg-fd-card p-5 sm:p-6 dark:border-[#13694a]/60">
        <h3 className="m-0 text-xl font-semibold">{q.quickstart}</h3>
        <p className="mt-1 mb-6 text-sm text-fd-muted-foreground">{q.quickstartLead}</p>
        <ol className="m-0 list-none space-y-8 p-0">
          <Step n={lang === "fa" ? "۱" : "1"} title={q.s1}>
            <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.s1Lead}</p>
            <div dir="ltr" className="min-w-0">
              <CodeBlockTabs defaultValue="measures" className="my-0 overflow-hidden text-start" dir={lang === "fa" ? "rtl" : "ltr"}>
                <CodeBlockTabsList className="overflow-x-auto border-b border-fd-border">
                  {tabs.map((tab) => (
                    <CodeBlockTabsTrigger key={tab.id} value={tab.id} className="whitespace-nowrap">
                      {q.tabs[tab.id]}
                    </CodeBlockTabsTrigger>
                  ))}
                </CodeBlockTabsList>
                {tabs.map((tab) => (
                  <CodeBlockTab key={tab.id} value={tab.id}>
                    <div dir={lang === "fa" ? "rtl" : "ltr"} className="min-w-0 space-y-3 p-4 text-start">{tab.body}</div>
                  </CodeBlockTab>
                ))}
              </CodeBlockTabs>
            </div>
          </Step>
          <Step n={lang === "fa" ? "۲" : "2"} title={q.s2}>
            <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.s2Body}</p>
            <PillLink href={localePath(lang, "/docs/quickstart")}>{q.s2Link}</PillLink>
          </Step>
          <Step n={lang === "fa" ? "۳" : "3"} title={q.s3}>
            <p className="m-0 text-sm text-pretty text-fd-muted-foreground">{q.s3Body}</p>
            <div className="flex flex-wrap gap-2">
              <PillLink href={localePath(lang, "/docs/quickstart")}>{q.s3Links[0]}</PillLink>
              <PillLink href={localePath(lang, "/docs/templates")}>{q.s3Links[1]}</PillLink>
              <PillLink href={localePath(lang, "/docs/tools/companion-app")}>{q.s3Links[2]}</PillLink>
            </div>
          </Step>
        </ol>
        <div className="mt-8 border-t border-fd-border pt-5">
          <h4 className="mb-3 text-sm font-semibold">{q.next}</h4>
          <div className="flex flex-wrap gap-2">
            {next.map(([label, href, external]) => (
              <PillLink key={href} href={href} external={external}>{label}</PillLink>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="m-0 text-lg font-semibold">{q.all}</h3>
        <p className="m-0 text-sm text-fd-muted-foreground">{q.allLead}</p>
        <ul className="grid gap-2 md:grid-cols-2">
          {cards.map(({ key, asset, Icon }) => {
            const title = q.tail.find(([k]) => k === key)?.[1] ?? asset.name;
            return (
              <li key={key} className="min-w-0 space-y-2 rounded-xl border border-fd-border bg-fd-card p-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#13694a]/10 text-[#13694a] dark:text-[#7fd3a9]">
                    <Icon aria-hidden className="size-4" />
                  </span>
                  <h4 className="m-0 min-w-0 text-sm font-semibold">{title}</h4>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <DownloadButton asset={asset} label={o.download} lang={lang} />
                  {asset.sha256 ? <CopyHash hash={asset.sha256} label={o.sha} copied={o.copied} /> : null}
                </div>
                <details className="text-xs text-fd-muted-foreground">
                  <summary className="cursor-pointer select-none hover:text-fd-foreground">{o.full}</summary>
                  <code dir="ltr" className="mt-1 block text-left font-mono break-all select-all">{asset.sha256}</code>
                  <span dir="ltr" className="mt-1 block text-left font-mono break-all opacity-80">{asset.name}</span>
                </details>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2 pt-1">
          <PillLink href={gl.page} external>{q.notes} {gl.tag}</PillLink>
        </div>
      </section>
    </div>
  );
}
