import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { cn } from "cn";
import { Apple, ArrowUpRight, Box, ChevronDown, Download, Lock, Package, Sparkles, Terminal } from "lucide-react";
import { CopyHash } from "@/components/docs/copy-hash";
import type { Locale } from "@/lib/i18n";
import { siteOrigin } from "@/lib/shared";

type File = { platform: string; name: string; size: number; url: string; sha256: string };
type Release = { version: string; prerelease: boolean; date: string; page: string; files: File[] };
type Snapshot = { updated: string; products: Record<string, { repo: string; releases: Release[] }> };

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
