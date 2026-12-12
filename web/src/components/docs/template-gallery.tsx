import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cn } from "cn";
import { ArrowUpRight, Download } from "lucide-react";
import type { Locale } from "@/lib/i18n";

type L10n = { en: string; fa: string };
type Results = {
  peak_c?: number;
  min_c?: number;
  hours_above_35?: number;
  hours_below_5?: number;
  heating_kwh?: number;
  heating_kwh_m2?: number;
  cooling_kwh?: number;
  infiltration_ach?: number;
  vent_ach_mean?: number;
  vent_ach_max?: number;
  vent_ach_open_median?: number;
  floor_area_m2?: number;
};
type Template = {
  id: string;
  slug: string;
  name: L10n;
  summary: L10n;
  users: string[];
  form: string;
  cover: L10n | null;
  crop: L10n | null;
  climate: L10n;
  results: Results | null;
};

function catalog(): Template[] {
  const file = join(process.cwd(), "..", "templates", "catalog.json");
  return (JSON.parse(readFileSync(file, "utf8")) as { templates: Template[] }).templates;
}

const REPO = "https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/tree/main/templates/";

const t = {
  en: {
    users: "For",
    form: "Form",
    cover: "Cover",
    crop: "Crop",
    climate: "Climate",
    peak: "Peak °C",
    min: "Lowest °C",
    heating: "Heating kWh/m²",
    hot: "Hours above 35 °C",
    vent: "Vent ACH, median open hour",
    ventShort: "Vent ACH (median open)",
    none: "Not simulated yet",
    download: "Download ZIP",
    source: "Source",
    id: "ID",
    name: "Template",
    userNames: { architects: "Architects", growers: "Commercial growers", researchers: "Researchers and students" } as Record<string, string>,
    forms: {
      studio: "Lean-to sunspace on a studio",
      lean_to: "Lean-to",
      gable: "Gable",
      quonset: "Quonset",
      gothic: "Gothic arch",
      venlo: "Venlo",
    } as Record<string, string>,
  },
  fa: {
    users: "مخاطب",
    form: "شکل",
    cover: "پوشش",
    crop: "محصول",
    climate: "اقلیم",
    peak: "بیشینه (°C)",
    min: "کمینه (°C)",
    heating: "گرمایش kWh/m²",
    hot: "ساعات بالای ۳۵ درجه",
    vent: "تهویهٔ پنجره، میانهٔ ساعت باز (ACH)",
    ventShort: "تهویه، میانهٔ ساعت باز (ACH)",
    none: "هنوز شبیه‌سازی نشده",
    download: "دانلود ZIP",
    source: "منبع",
    id: "شناسه",
    name: "قالب",
    userNames: { architects: "معماران", growers: "گلخانه‌داران تجاری", researchers: "پژوهشگران و دانشجویان" } as Record<string, string>,
    forms: {
      studio: "گلخانهٔ یک‌طرفه چسبیده به استودیو",
      lean_to: "یک‌طرفه",
      gable: "شیروانی",
      quonset: "کوانست",
      gothic: "قوس گوتیک",
      venlo: "ونلو",
    } as Record<string, string>,
  },
};

function fmt(lang: Locale, n: number | undefined | null) {
  if (n == null) return "–";
  return n.toLocaleString(lang === "fa" ? "fa-IR" : "en", { maximumFractionDigits: 1 });
}

function Num({ lang, value }: { lang: Locale; value: number | undefined | null }) {
  return <bdi className="tabular-nums">{fmt(lang, value)}</bdi>;
}

function Card({ tpl, lang }: { tpl: Template; lang: Locale }) {
  const l = t[lang];
  const r = tpl.results;
  const rows: [string, React.ReactNode][] = [
    [l.users, tpl.users.map((u) => l.userNames[u] ?? u).join(lang === "fa" ? "، " : ", ")],
    [l.form, l.forms[tpl.form] ?? tpl.form],
  ];
  if (tpl.cover) rows.push([l.cover, tpl.cover[lang]]);
  if (tpl.crop) rows.push([l.crop, tpl.crop[lang]]);
  rows.push([l.climate, tpl.climate[lang]]);

  const stats: [string, number | undefined][] = r
    ? [
        [l.peak, r.peak_c],
        [l.min, r.min_c],
        [l.heating, r.heating_kwh_m2],
        [l.hot, r.hours_above_35],
        [l.vent, r.vent_ach_open_median],
      ]
    : [];

  return (
    <li id={tpl.id} className="scroll-mt-20 flex flex-col overflow-hidden rounded-xl border border-fd-border bg-fd-card">
      <div className="border-b border-fd-border bg-white p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/templates/${tpl.slug}.svg`} alt={tpl.name[lang]} width={480} height={300} loading="lazy" className="mx-auto h-auto w-full max-w-120" />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-center gap-2">
          <bdi className="rounded-md bg-fd-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-fd-muted-foreground">{tpl.id}</bdi>
          <h3 className="text-base font-semibold leading-6 text-fd-foreground">{tpl.name[lang]}</h3>
        </div>
        <p className="text-sm leading-6 text-pretty text-fd-muted-foreground">{tpl.summary[lang]}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-fd-muted-foreground">{k}</dt>
              <dd className="text-fd-foreground">{v}</dd>
            </div>
          ))}
        </dl>
        {r ? (
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {stats.map(([k, v]) => (
              <div key={k} className="rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5">
                <dt className="text-[11px] leading-4 text-fd-muted-foreground">{k}</dt>
                <dd className="text-sm font-semibold text-fd-foreground">
                  <Num lang={lang} value={v} />
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="rounded-lg border border-dashed border-fd-border px-3 py-2 text-sm text-fd-muted-foreground">{l.none}</p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <a
            href={`/templates/${tpl.slug}.zip`}
            className="group inline-flex items-center gap-1.5 rounded-md bg-fd-primary px-3 py-1.5 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-fd-primary"
          >
            <Download aria-hidden className="size-4 transition-transform group-hover:translate-y-0.5 motion-reduce:transition-none" />
            {l.download}
          </a>
          <a
            href={`${REPO}${tpl.slug}`}
            target="_blank"
            rel="noreferrer"
            className={cn("inline-flex items-center gap-1 rounded-md border border-fd-border bg-fd-background px-3 py-1.5 text-sm font-medium transition-colors hover:border-fd-primary/40 hover:text-fd-primary")}
          >
            {l.source}
            <ArrowUpRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </a>
        </div>
      </div>
    </li>
  );
}

/** Gallery of greenhouse model templates, from templates/catalog.json. */
export function TemplateGallery({ lang = "en" }: { lang?: Locale }) {
  return (
    <ul className="not-prose my-6 grid gap-4 md:grid-cols-2">
      {catalog().map((tpl) => (
        <Card key={tpl.id} tpl={tpl} lang={lang} />
      ))}
    </ul>
  );
}

/** Compact results table for all templates. */
export function TemplateResultsTable({ lang = "en" }: { lang?: Locale }) {
  const l = t[lang];
  const head = [l.id, l.name, l.climate, l.peak, l.min, l.heating, l.hot, l.ventShort];
  return (
    <div className="not-prose my-6 overflow-x-auto rounded-xl border border-fd-border">
      <table className="w-full text-sm">
        <thead className="bg-fd-muted/50 text-start text-xs text-fd-muted-foreground">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={cn("px-3 py-2 font-medium", i < 3 ? "text-start" : "text-end")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {catalog().map((tpl) => {
            const r = tpl.results;
            const nums = [r?.peak_c, r?.min_c, r?.heating_kwh_m2, r?.hours_above_35, r?.vent_ach_open_median];
            return (
              <tr key={tpl.id} className="border-t border-fd-border">
                <td className="px-3 py-2 font-mono text-xs">
                  <bdi>{tpl.id}</bdi>
                </td>
                <td className="px-3 py-2 font-medium">{tpl.name[lang]}</td>
                <td className="px-3 py-2 text-fd-muted-foreground">{tpl.climate[lang]}</td>
                {nums.map((n, i) => (
                  <td key={i} className="px-3 py-2 text-end">
                    <Num lang={lang} value={n} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
