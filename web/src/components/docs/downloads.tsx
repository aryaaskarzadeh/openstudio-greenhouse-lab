import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { cn } from "cn";
import { Apple, AppWindow, ArrowUpRight, Box, ChevronDown, Download, FileArchive, FileCheck2, FileCode2, Globe, LayoutTemplate, Lock, Package, Sparkles, Terminal } from "lucide-react";
import { CopyHash } from "@/components/docs/copy-hash";
import { InstallCommand } from "@/components/docs/install-command";
import { Logo } from "@/components/logo";
import { localePath, type Locale } from "@/lib/i18n";
import { repoUrl, siteOrigin } from "@/lib/shared";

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
              {x.recommended}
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

/**
 * Our own latest release, first on the Downloads page. Reads `greenhouse_lab`
 * from the snapshot (tools/releases/snapshot.py); links use
 * `releases/latest/download/<name>` so they never go stale.
 */
export function GreenhouseLabDownloads({ lang = "en" }: { lang?: Locale }) {
  const gl = snapshot().greenhouse_lab;
  if (!gl) return null;
  const o = own[lang];
  const byName = new Map(gl.assets.map((a) => [a.name, a]));
  const cards = CARD_ORDER.flatMap((key) => {
    const name = Object.keys(CARD_OF).find((n) => CARD_OF[n].key === key)!;
    const asset = byName.get(name);
    return asset ? [{ key, asset, Icon: CARD_OF[name].icon }] : [];
  });
  const templates = hasTemplates();

  return (
    <div className="not-prose my-6 overflow-hidden rounded-2xl border border-[#13694a]/30 bg-[#13694a]/[0.04] dark:border-[#13694a]/60 dark:bg-[#13694a]/10">
      <div className="flex flex-wrap items-center gap-4 border-b border-[#13694a]/20 p-5 sm:p-6">
        <Logo size="lg" title="Greenhouse Lab" className="size-14 sm:size-16" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xl font-semibold" dir="ltr">Greenhouse Lab</span>
            <span dir="ltr" className="inline-flex items-center rounded-full bg-[#13694a] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
              {gl.tag}
            </span>
          </div>
          <p className="mt-1 text-sm text-pretty text-fd-muted-foreground">{o.tagline}</p>
          <p className="mt-1 text-xs text-fd-muted-foreground">
            {o.released} <time dateTime={gl.date}>{dateText(gl.date, lang)}</time>
          </p>
        </div>
      </div>

      <div className="space-y-3 border-b border-[#13694a]/20 p-5 sm:p-6">
        <h3 className="text-base font-semibold">{o.cmdTitle}</h3>
        <p className="text-sm text-pretty text-fd-muted-foreground">{o.cmdBody}</p>
        <InstallCommand />
        <a href="/install.py.sha256" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#13694a] underline-offset-4 hover:underline dark:text-[#7fd3a9]">
          <FileCheck2 aria-hidden className="size-4" />
          <span>{o.sums}</span>
        </a>
      </div>

      <ul className="grid gap-3 p-5 sm:p-6 md:grid-cols-2">
        {cards.map(({ key, asset, Icon }) => {
          const [title, who] = o.cards[key];
          return (
            <li key={key} className="flex flex-col gap-3 rounded-xl border border-fd-border bg-fd-card p-4">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#13694a]/10 text-[#13694a] dark:text-[#7fd3a9]">
                  <Icon aria-hidden className="size-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-pretty text-fd-muted-foreground">{who}</p>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <a
                  href={`${repoUrl}/releases/latest/download/${asset.name}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#13694a] px-3.5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#13694a]"
                >
                  <Download aria-hidden className="size-4" />
                  {o.download}
                  <span className="text-xs font-normal opacity-90">{sizeText(asset.size, lang)}</span>
                </a>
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
        {templates ? (
          <li className="flex flex-col gap-3 rounded-xl border border-fd-border bg-fd-card p-4">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#13694a]/10 text-[#13694a] dark:text-[#7fd3a9]">
                <LayoutTemplate aria-hidden className="size-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold">{o.templatesTitle}</h3>
                <p className="mt-1 text-sm leading-6 text-pretty text-fd-muted-foreground">{o.templatesBody}</p>
              </div>
            </div>
            <div className="mt-auto">
              <PillLink href={localePath(lang, "/docs/templates")}>{o.templatesLink}</PillLink>
            </div>
          </li>
        ) : null}
      </ul>

      <div className="flex flex-wrap gap-2 border-t border-[#13694a]/20 p-5 sm:p-6">
        <PillLink href={gl.page} external>{o.notes} {gl.tag}</PillLink>
        <PillLink href={`${repoUrl}/blob/main/CHANGELOG.md`} external>{o.changelog}</PillLink>
        <PillLink href={localePath(lang, "/docs/installation")}>{o.install}</PillLink>
        <PillLink href={localePath(lang, "/docs/recommended-settings")}>{o.settings}</PillLink>
        <PillLink href={localePath(lang, "/docs/quickstart")}>{o.tutorial}</PillLink>
      </div>
    </div>
  );
}
