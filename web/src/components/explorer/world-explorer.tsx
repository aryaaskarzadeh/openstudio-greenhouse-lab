"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as m from "motion/react-m";
import { AnimatePresence, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowRight, ArrowUp, Droplets, Loader2, MapPin, Minus, Sparkles, Sun, Wind } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import type { Dictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { easeSmooth } from "@/lib/motion";
import type { CityDetail, CitySummary } from "@/lib/world";
import { Globe, type GlobeCity } from "./globe";
import { WorldChart, type ChartView } from "./world-chart";

type Names = Record<string, { en: string; fa: string }>;

export type ExplorerProps = {
  lang: Locale;
  t: Dictionary["explorer"];
  cities: CitySummary[];
  initial: CityDetail;
  places: Names;
  countries: Names;
};

const fmt = (lang: Locale, v: number, digits = 0) =>
  v.toLocaleString(lang === "fa" ? "fa-IR" : "en", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });

const pctSign = (lang: Locale) => (lang === "fa" ? "٪" : "%");

/** A number that counts to its new value instead of jumping. */
function useTween(value: number, ms = 600) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced) {
      from.current = value;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * eased);
      if (k < 1) frame = requestAnimationFrame(step);
      else from.current = value;
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      from.current = value;
    };
  }, [value, ms, reduced]);
  return reduced ? value : shown;
}

function Num({ lang, value, digits = 0 }: { lang: Locale; value: number; digits?: number }) {
  return <>{fmt(lang, useTween(value), digits)}</>;
}

/**
 * One yearly result. The big number is the result with Greenhouse Lab; under
 * it, the same building without; then how much it changed, in words.
 */
function Metric({
  lang,
  label,
  before,
  after,
  unit,
  digits = 0,
  lowerIsBetter = true,
  absoluteOnly = false,
  note,
  className,
  t,
}: {
  lang: Locale;
  label: string;
  before: number;
  after: number;
  unit: string;
  digits?: number;
  lowerIsBetter?: boolean;
  absoluteOnly?: boolean;
  note?: string;
  className?: string;
  t: Dictionary["explorer"];
}) {
  const diff = after - before;
  const change = before === 0 ? (after === 0 ? 0 : 100) : (diff / Math.abs(before)) * 100;
  const flat = Math.abs(change) < 0.5 && Math.abs(diff) < 0.5;
  const good = lowerIsBetter ? diff <= 0 : diff >= 0;
  const Arrow = diff < 0 ? ArrowDown : diff > 0 ? ArrowUp : Minus;
  // A percentage of a small baseline says little: show the difference instead.
  const asPercent = !absoluteOnly && Math.abs(before) >= 50;
  const absText = `${fmt(lang, Math.abs(diff), digits)} ${unit}`;
  const words = (diff < 0 ? t.less : t.more).replace("{n}", absText);
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 bg-fd-card p-3.5 sm:p-4", className)}>
      <dt className="text-xs font-medium leading-snug text-fd-muted-foreground">{label}</dt>
      <dd className="flex flex-col gap-1.5">
        <span className="flex flex-col gap-0.5">
          <span className="text-[0.6875rem] font-medium text-fd-primary">{t.with}</span>
          <span className="flex items-baseline gap-1.5" dir="ltr">
            <span className="text-2xl font-semibold tracking-tight text-fd-foreground tabular-nums sm:text-[1.75rem]">
              <Num lang={lang} value={after} digits={digits} />
            </span>
            <span className="text-xs text-fd-muted-foreground">{unit}</span>
          </span>
        </span>
        <span className="text-xs text-fd-muted-foreground">
          {t.without}: <bdi dir="ltr" className="font-medium tabular-nums text-fd-foreground/80">{fmt(lang, before, digits)} {unit}</bdi>
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium tabular-nums",
              flat
                ? "bg-fd-muted text-fd-muted-foreground"
                : good
                  ? "bg-[var(--brand-soft)] text-fd-primary"
                  : note
                    ? "bg-fd-muted text-fd-foreground"
                    : "bg-[color-mix(in_oklab,var(--heat-color)_14%,transparent)] text-[var(--heat-color)]",
            )}
            dir="ltr"
          >
            <Arrow aria-hidden className="size-3" strokeWidth={2} />
            {flat ? "0" : `${diff < 0 ? "\u2212" : "+"}${asPercent ? `${fmt(lang, Math.abs(change), 0)}${pctSign(lang)}` : absText}`}
          </span>
          <span className="text-fd-muted-foreground">{flat ? t.same : words}</span>
        </span>
        {note && diff > 0 ? <span className="text-[0.6875rem] leading-snug text-fd-muted-foreground">{note}</span> : null}
      </dd>
    </div>
  );
}

function monthRange(lang: Locale, t: Dictionary["explorer"], s: { start: string; end: string } | null) {
  if (!s) return t.off;
  const a = t.months[Number(s.start.slice(0, 2)) - 1];
  const b = t.months[Number(s.end.slice(0, 2)) - 1];
  if (s.start === "01-01" && s.end === "12-31") return lang === "fa" ? "تمام سال" : "all year";
  return `${a} – ${b}`;
}

export function WorldExplorer({ lang, t, cities, initial, places, countries }: ExplorerProps) {
  const [key, setKey] = useState(initial.key);
  const [shown, setShown] = useState(initial.key);
  const [cache, setCache] = useState<Record<string, CityDetail>>({ [initial.key]: initial });
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<ChartView>("year");
  const [tab, setTab] = useState<"climate" | "inputs">("climate");
  const cacheRef = useRef(cache);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  // While a city loads, the previous one stays on screen: nothing jumps.
  const city = cache[shown] ?? initial;
  const loading = key !== shown;

  const choose = (k: string) => {
    setFailed(false);
    setKey(k);
    if (cacheRef.current[k]) setShown(k);
  };

  useEffect(() => {
    if (cacheRef.current[key]) return;
    let live = true;
    fetch(`/world/${key}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((detail: CityDetail) => {
        cacheRef.current = { ...cacheRef.current, [key]: detail };
        setCache(cacheRef.current);
        if (live) setShown(key);
      })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        setKey(shownRef.current);
      });
    return () => {
      live = false;
    };
  }, [key]);

  const name = (k: string) => places[k]?.[lang] ?? k;
  const country = (code: string) => countries[code]?.[lang] ?? code;
  const iran = cities.filter((c) => c.country === "IRN");
  const world = cities.filter((c) => c.country !== "IRN");
  const a = city.without.annual;
  const b = city.with.annual;
  const max35 = Math.max(1, ...city.without.monthly.above_35);

  const globeCities = useMemo<GlobeCity[]>(
    () =>
      cities.map((c) => ({
        key: c.key,
        name: places[c.key]?.[lang] ?? c.key,
        lon: c.lon,
        lat: c.lat,
        cut: c.without.hours_above_35 > 0 ? Math.max(0, 1 - c.with.hours_above_35 / c.without.hours_above_35) : 0,
        iran: c.country === "IRN",
      })),
    [cities, places, lang],
  );

  // One sentence about this city, from its own numbers.
  const summary = (() => {
    const cut = a.hours_above_35 - b.hours_above_35;
    const text =
      a.hours_above_35 > 0 && cut > 0
        ? t.summaryCut.replace("{pct}", fmt(lang, Math.max(1, Math.round((cut / a.hours_above_35) * 100))))
        : t.summaryCool.replace("{pct}", fmt(lang, Math.round((b.hours_10_30 / 8760) * 100)));
    return text.replace("{city}", name(city.key));
  })();

  const inputs = useMemo(() => {
    const s = city.settings;
    const retrofit: Record<string, unknown> = {
      sunspace_zone: "Sunspace",
      ...s.mass,
      seasonal_shade: Boolean(s.shade),
    };
    if (s.shade) Object.assign(retrofit, { summer_start: s.shade.start, summer_end: s.shade.end, shade_start_hour: 9, shade_end_hour: 17 });
    const files: [string, unknown][] = [["thermal_mass_and_shade.json", retrofit]];
    if (s.vent)
      files.push([
        "summer_window.json",
        { window: "East Vent", clear_area_m2: 1.125, threshold: 26, delta: 1, height: 1, wind_limit: 12, start_date: s.vent.start, end_date: s.vent.end },
      ]);
    files.push(["performance_report.json", { minimum_c: 5, maximum_c: 35, focus_zone: "Sunspace", room_zone: "Studio", room_minimum_c: 20, room_maximum_c: 28 }]);
    return files;
  }, [city]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-fd-border bg-fd-card text-start shadow-[0_24px_64px_-24px_rgb(0_0_0/0.25)] dark:shadow-[0_32px_96px_-24px_rgb(0_0_0/0.9)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-[8%] top-0 z-10 h-px bg-linear-to-r from-transparent via-fd-primary/80 to-transparent"
      />

      {/* Window bar: tabs on one side, the city on the other. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-fd-border px-3 py-2 sm:px-4">
        <div role="tablist" aria-label={t.title} className="inline-flex rounded-lg bg-fd-muted/70 p-0.5 text-[0.8125rem] font-medium">
          {(["climate", "inputs"] as const).map((id) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-fd-primary/50",
                tab === id ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
              )}
            >
              {id === "climate" ? (
                <span aria-hidden className="relative flex size-1.5">
                  <span className="absolute inset-0 rounded-full bg-fd-primary opacity-75 motion-safe:animate-ping" />
                  <span className="relative size-1.5 rounded-full bg-fd-primary" />
                </span>
              ) : null}
              {id === "climate" ? t.title : t.inputsTab}
            </button>
          ))}
        </div>
        <label className="ms-auto flex min-w-0 flex-1 items-center gap-2 text-[0.8125rem] text-fd-muted-foreground sm:flex-none">
          <MapPin aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
          <span className="sr-only">{t.city}</span>
          <select
            value={key}
            onChange={(e) => choose(e.target.value)}
            className="min-h-9 min-w-0 flex-1 rounded-md border border-fd-border bg-fd-background px-2 py-1.5 text-base font-medium text-fd-foreground outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/50 sm:min-h-0 sm:flex-none sm:text-[0.8125rem]"
          >
            <optgroup label={t.iran}>
              {iran.map((c) => (
                <option key={c.key} value={c.key}>
                  {name(c.key)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t.world}>
              {world.map((c) => (
                <option key={c.key} value={c.key}>
                  {name(c.key)} · {country(c.country)}
                </option>
              ))}
            </optgroup>
          </select>
          <Loader2 aria-label={t.loading} className={cn("size-3.5 shrink-0 animate-spin transition-opacity", loading ? "opacity-100" : "opacity-0")} />
        </label>
      </div>

      {tab === "inputs" ? (
        <div className="grid gap-px bg-fd-border md:grid-cols-3" dir="ltr">
          {inputs.map(([file, value]) => (
            <figure key={file} className="min-w-0 bg-fd-background">
              <figcaption className="border-b border-fd-border px-4 py-2 font-mono text-xs text-fd-muted-foreground">{file}</figcaption>
              <pre className="overflow-x-auto p-4 font-mono text-[0.8125rem] leading-6 text-fd-foreground">
                {JSON.stringify(value, null, 2)}
              </pre>
            </figure>
          ))}
          <p className="bg-fd-card px-4 py-3 text-xs text-fd-muted-foreground md:col-span-3" dir={lang === "fa" ? "rtl" : "ltr"}>
            {t.settings}: {name(key)}. {t.note}
          </p>
        </div>
      ) : (
        <>
          {/* One sentence about the selected city */}
          <div className="flex items-start gap-3 border-b border-fd-border px-4 py-3 sm:px-5">
            <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[var(--brand-soft)] text-fd-primary">
              <Sparkles className="size-3.5" strokeWidth={1.75} />
            </span>
            <p aria-live="polite" className={cn("min-h-6 text-pretty text-[0.9375rem] font-medium leading-6 transition-opacity", loading && "opacity-50")}>
              {summary}
            </p>
          </div>
          {failed ? (
            <p role="status" className="border-b border-fd-border bg-fd-muted/60 px-4 py-2 text-xs text-fd-muted-foreground sm:px-5">
              {t.loadError}
            </p>
          ) : null}

          <div className="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
            {/* The globe and the city's climate */}
            <div className="flex min-w-0 flex-col gap-4 border-b border-fd-border p-4 sm:p-5 lg:border-b-0 lg:border-e">
              <div className="flex flex-col gap-2">
                <Globe cities={globeCities} selected={key} onSelect={choose} t={t} />
                <p className="text-center text-[0.6875rem] leading-snug text-fd-muted-foreground">{t.mapHint}</p>
              </div>

              <div className={cn("transition-opacity duration-200", loading && "opacity-60")} aria-busy={loading}>
                <AnimatePresence mode="wait" initial={false}>
                  <m.div
                    key={city.key}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.25, ease: easeSmooth }}
                    className="flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <h3 className="text-2xl font-semibold tracking-tight">{name(city.key)}</h3>
                      <span className="text-sm text-fd-muted-foreground">{country(city.location.country)}</span>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div>
                        <dt className="text-xs text-fd-muted-foreground">{t.annualMean}</dt>
                        <dd className="font-medium tabular-nums" dir="ltr">
                          {fmt(lang, city.outdoor.annual_mean, 1)} °C
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-fd-muted-foreground">{t.latitude}</dt>
                        <dd className="font-medium tabular-nums" dir="ltr">
                          {fmt(lang, Math.abs(city.location.lat), 1)}° {city.location.lat >= 0 ? "N" : "S"}
                        </dd>
                      </div>
                    </dl>
                    <div className="rounded-xl border border-fd-border bg-fd-background/60 p-3">
                      <p className="mb-2 text-xs font-medium text-fd-muted-foreground">{t.settings}</p>
                      <ul className="flex flex-col gap-1.5 text-sm">
                        <li className="flex items-center gap-2">
                          <Wind aria-hidden className="size-4 shrink-0 text-fd-primary" strokeWidth={1.75} />
                          <span className="text-fd-muted-foreground">{t.vent}</span>
                          <span className="ms-auto font-medium">{monthRange(lang, t, city.settings.vent)}</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Sun aria-hidden className="size-4 shrink-0 text-[#e0a43a]" strokeWidth={1.75} />
                          <span className="text-fd-muted-foreground">{t.shade}</span>
                          <span className="ms-auto font-medium">{monthRange(lang, t, city.settings.shade)}</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Droplets aria-hidden className="size-4 shrink-0 text-[var(--cool-color)]" strokeWidth={1.75} />
                          <span className="text-fd-muted-foreground">{t.mass}</span>
                          <span className="ms-auto font-medium tabular-nums">
                            <bdi dir="ltr">{fmt(lang, city.settings.mass.count)} × {fmt(lang, city.settings.mass.liters_each)} L</bdi> {t.barrels}
                          </span>
                        </li>
                      </ul>
                    </div>
                  </m.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Results */}
            <div className={cn("flex min-w-0 flex-col transition-opacity duration-200", loading && "opacity-60")} aria-busy={loading}>
              <p className="border-b border-fd-border px-4 py-2.5 text-xs text-fd-muted-foreground sm:px-5">{t.compareNote}</p>
              <dl className="grid grid-cols-2 gap-px border-b border-fd-border bg-fd-border sm:grid-cols-6">
                <Metric className="sm:col-span-3" lang={lang} t={t} label={`${t.above35} ${t.perYear}`} before={a.hours_above_35} after={b.hours_above_35} unit={t.hours} />
                <Metric className="sm:col-span-3" lang={lang} t={t} label={`${t.plantBand} ${t.perYear}`} before={a.hours_10_30} after={b.hours_10_30} unit={t.hours} lowerIsBetter={false} />
                <Metric className="sm:col-span-2" lang={lang} t={t} label={t.peak} before={a.sun_max} after={b.sun_max} unit="°C" digits={1} absoluteOnly />
                <Metric className="sm:col-span-2" lang={lang} t={t} label={`${t.cooling} ${t.perYear}`} before={a.cooling_kwh} after={b.cooling_kwh} unit="kWh" />
                <Metric
                  className="col-span-2 sm:col-span-2"
                  lang={lang}
                  t={t}
                  label={`${t.heating} ${t.perYear}`}
                  before={a.heating_kwh}
                  after={b.heating_kwh}
                  unit="kWh"
                  note={city.settings.shade ? t.heatingNote : undefined}
                />
              </dl>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 sm:px-5">
                <div role="radiogroup" aria-label={t.dailyRange} className="inline-flex rounded-lg border border-fd-border bg-fd-muted/50 p-0.5 text-xs font-medium">
                  {(
                    [
                      ["year", t.year],
                      ["hot", t.hotWeek],
                      ["cold", t.coldWeek],
                    ] as [ChartView, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={view === id}
                      onClick={() => setView(id)}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-fd-primary/50 sm:py-1",
                        view === id ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="ms-auto text-xs text-fd-muted-foreground">{view === "year" ? t.dailyRange : t.weekRange}</span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 text-xs text-fd-muted-foreground sm:px-5">
                <LegendDot color="var(--heat-color)">{t.without}</LegendDot>
                <LegendDot color="var(--color-fd-primary)">{t.with}</LegendDot>
                <LegendDot color="var(--outdoor-color)">{t.outdoor}</LegendDot>
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="inline-block size-3 rounded-sm border border-fd-primary/30 bg-fd-primary/10" />
                  {t.plantLabel}
                </span>
              </div>
              <div className="px-2 pb-1 pt-1 sm:px-3">
                <WorldChart city={city} view={view} lang={lang} t={t} />
              </div>

              <div className="mt-auto border-t border-fd-border px-4 py-4 sm:px-5">
                <p className="mb-2 flex flex-wrap items-center gap-x-3 text-xs font-medium text-fd-muted-foreground">
                  <span>{t.monthlyHot}</span>
                  <span className="inline-flex items-center gap-3 font-normal">
                    <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px] bg-[var(--heat-color)]/70" />{t.withoutShort}</span>
                    <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2 rounded-[2px] bg-fd-primary" />{t.withShort}</span>
                  </span>
                </p>
                <div className="grid grid-cols-12 items-end gap-1" style={{ height: 64 }} dir="ltr">
                  {city.without.monthly.above_35.map((h, i) => {
                    const w = city.with.monthly.above_35[i];
                    return (
                      <div key={i} className="flex h-full items-end justify-center gap-px" title={`${t.months[i]}: ${fmt(lang, h)} → ${fmt(lang, w)} ${t.hours}`}>
                        <m.span
                          className="w-1/2 rounded-t-sm bg-[var(--heat-color)]/70"
                          initial={false}
                          animate={{ height: `${Math.max(h > 0 ? 3 : 0, (h / max35) * 100)}%` }}
                          transition={{ duration: 0.5, ease: easeSmooth }}
                        />
                        <m.span
                          className="w-1/2 rounded-t-sm bg-fd-primary"
                          initial={false}
                          animate={{ height: `${Math.max(w > 0 ? 3 : 0, (w / max35) * 100)}%` }}
                          transition={{ duration: 0.5, ease: easeSmooth, delay: 0.05 }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1 grid grid-cols-12 gap-1 text-center text-[10px] text-fd-muted-foreground" dir="ltr">
                  {t.months.map((mo) => (
                    <span key={mo} className="truncate">
                      {lang === "fa" ? mo.slice(0, 3) : mo.slice(0, 1)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-fd-border bg-fd-background/50 px-4 py-2.5 text-xs text-fd-muted-foreground sm:px-5">
        <span className="text-pretty">{t.note}</span>
        <Link
          href={localePath(lang, "/docs/world-comparison")}
          className="group ms-auto inline-flex items-center gap-1 font-medium text-fd-foreground hover:text-fd-primary"
        >
          {t.method}
          <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" strokeWidth={1.75} />
        </Link>
      </div>
    </div>
  );
}

function LegendDot({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="inline-block h-0.5 w-4 rounded-full" style={{ background: color }} />
      {children}
    </span>
  );
}