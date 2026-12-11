import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { ArrowUpRight, Download, Lock } from "lucide-react";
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

/** Official releases from GitHub, as saved by tools/releases/snapshot.py. */
export function ReleaseTable({ product, lang = "en" }: { product: "app" | "sdk" | "sketchup" | "energyplus"; lang?: Locale }) {
  const data = snapshot();
  const { releases } = data.products[product];
  const l = t[lang];
  return (
    <div className="not-prose my-6">
      <div className="overflow-x-auto rounded-xl border border-fd-border">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-fd-muted/60 text-xs text-fd-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-start font-medium">{l.version}</th>
              <th className="px-3 py-2 text-start font-medium">{l.date}</th>
              <th className="px-3 py-2 text-start font-medium">{l.files}</th>
            </tr>
          </thead>
          <tbody>
            {releases.map((r) => {
              const minor = r.version.split(".").slice(0, 2).join(".");
              const tag = r.version.includes("alpha") ? l.alpha : r.prerelease ? l.rc : null;
              return (
                <tr key={r.version} className="border-t border-fd-border align-top">
                  <td className="px-3 py-2.5" dir="ltr">
                    <a href={r.page} target="_blank" rel="noreferrer" className="font-mono font-medium text-fd-foreground hover:underline">
                      {r.version}
                    </a>
                    {tag ? <span className="ms-2 rounded-full bg-fd-muted px-1.5 py-0.5 font-sans text-[11px] text-fd-muted-foreground">{tag}</span> : null}
                    {product === "app" && APP_SDK[minor] ? (
                      <span className="block font-sans text-xs text-fd-muted-foreground">
                        {l.sdk} {APP_SDK[minor]}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-fd-muted-foreground tabular-nums" dir="ltr">
                    {r.date}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.files.length ? (
                      <ul className="flex flex-wrap gap-1.5">
                        {r.files.map((f) => (
                          <li key={f.name}>
                            <a
                              href={f.url}
                              title={f.sha256 ? `SHA-256 ${f.sha256}` : f.name}
                              className="inline-flex items-center gap-1 rounded-md border border-fd-border bg-fd-background px-2 py-1 text-xs font-medium transition-colors hover:border-fd-primary/50 hover:text-fd-primary"
                            >
                              <Download aria-hidden className="size-3" strokeWidth={2} />
                              {l.platforms[f.platform] ?? f.platform}
                              <span className="text-fd-muted-foreground tabular-nums">
                                {Math.round(f.size / 1e6)} {l.mb}
                              </span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : product === "app" && !r.prerelease ? (
                      <a href={MEMBERS} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-fd-muted-foreground hover:text-fd-foreground">
                        <Lock aria-hidden className="size-3" strokeWidth={2} />
                        {l.members}
                      </a>
                    ) : (
                      <a href={r.page} target="_blank" rel="noreferrer" className="text-xs text-fd-muted-foreground hover:underline">
                        GitHub
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-fd-muted-foreground">
        {l.updated} {data.updated} · <span dir="ltr">github.com/{data.products[product].repo}</span>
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
