"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowDown, ArrowRight, ArrowUp, CloudSun, Loader2, MapPin, Minus, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { cn } from "cn";
import type { Dictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import type { CityDetail, CitySummary } from "@/lib/world";
import type { GlobeCity } from "./globe";
import { WorldChart, type ChartView } from "./world-chart";

const GLOBE_FRAME =
  "relative mx-auto aspect-square w-full max-w-[34rem] overflow-hidden rounded-xl border border-fd-border bg-[radial-gradient(circle_at_50%_40%,var(--color-fd-card),var(--color-fd-muted))]";

/** Same box as the globe, so nothing shifts when d3-geo and the land data arrive. */
const GlobeFrame = () => <div aria-hidden className={GLOBE_FRAME} />;

// d3-geo, topojson and the land data stay out of the page's first load; they load when the globe nears the viewport.
const Globe = dynamic(() => import("./globe").then((m) => m.Globe), { ssr: false, loading: GlobeFrame });

/** Mounts the globe only once it is close to the viewport. */
function LazyGlobe(props: { cities: GlobeCity[]; selected: string; onSelect: (key: string) => void; t: Dictionary["explorer"] }) {
  const host = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (en) => {
        if (en.some((e) => e.isIntersecting)) {
          io.disconnect();
          setNear(true);
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={host}>{near ? <Globe {...props} /> : <GlobeFrame />}</div>;
}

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
 * One yearly result, compact: the label, the result with Greenhouse Lab, the
 * same building without, and how much it changed. The word for the change
 * ("12 less") is for screen readers; the badge carries the sign and the colour.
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
  const words = flat ? t.same : (diff < 0 ? t.less : t.more).replace("{n}", absText);
  return (
    <div className={cn("flex min-w-0 flex-col justify-between gap-1 bg-fd-card px-3 py-2.5 @5xl:min-h-[5.5rem]", className)}>
      <dt className="text-xs @5xl:truncate font-medium leading-snug text-fd-muted-foreground" title={label}>{label}</dt>
      <dd className="flex flex-col gap-1">
        <span className="flex items-baseline gap-1 self-start" dir="ltr">
          <span className="me-0.5 text-[0.6875rem] font-medium text-fd-primary">{t.withShort}</span>
          <span className="text-[1.375rem] font-semibold leading-none tracking-tight text-fd-foreground tabular-nums">
            <Num lang={lang} value={after} digits={digits} />
          </span>
          <span className="text-xs text-fd-muted-foreground">{unit}</span>
        </span>
        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-fd-muted-foreground">
          <span>
            {t.withoutShort}: <bdi dir="ltr" className="font-medium tabular-nums text-fd-foreground/80">{fmt(lang, before, digits)}</bdi>
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium tabular-nums",
              flat
                ? "bg-fd-muted text-fd-muted-foreground"
                : good
                  ? "bg-[var(--brand-soft)] text-fd-primary"
                  : "bg-[color-mix(in_oklab,var(--heat-color)_14%,transparent)] text-[var(--heat-color)]",
            )}
            dir="ltr"
          >
            <Arrow aria-hidden className="size-3" strokeWidth={2} />
            <span aria-hidden>{flat ? "0" : `${diff < 0 ? "\u2212" : "+"}${asPercent ? `${fmt(lang, Math.abs(change), 0)}${pctSign(lang)}` : absText}`}</span>
            <span className="sr-only">{words}</span>
          </span>
        </span>
      </dd>
    </div>
  );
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

  // A link such as /?city=tabriz#climate (from the Weather files page) opens that city.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("city");
    if (wanted && wanted !== initial.key && cities.some((c) => c.key === wanted)) choose(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    const retrofit = {
      sunspace_zone: "Sunspace",
      ...s.barrels,
      ...s.shade,
      seasonal_shade: true,
      ...s.exchange,
      winter_exchange: true,
    };
    const files: [string, unknown][] = [
      ["thermal_mass_and_shade.json", retrofit],
      ["summer_window.json", s.vent],
      ["performance_report.json", { minimum_c: 5, maximum_c: 35, focus_zone: "Sunspace", room_zone: "Studio", room_minimum_c: 20, room_maximum_c: 28 }],
    ];
    return files;
  }, [city]);

  // Heating only gets a note when it really rises.
  const heatingRises = b.heating_kwh - a.heating_kwh >= 0.5;

  return (
    <div className="@container relative overflow-hidden rounded-2xl border border-fd-border bg-fd-card text-start shadow-[0_24px_64px_-24px_rgb(0_0_0/0.25)] dark:shadow-[0_32px_96px_-24px_rgb(0_0_0/0.9)]">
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
        <label className="ms-auto flex min-w-[11rem] flex-1 items-center gap-2 text-[0.8125rem] text-fd-muted-foreground sm:flex-none">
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
        <div className="grid gap-px bg-fd-border @3xl:grid-cols-3" dir="ltr">
          {inputs.map(([file, value]) => (
            <figure key={file} className="min-w-0 bg-fd-background">
              <figcaption className="border-b border-fd-border px-4 py-2 font-mono text-xs text-fd-muted-foreground">{file}</figcaption>
              <pre className="overflow-x-auto p-4 font-mono text-[0.8125rem] leading-6 text-fd-foreground">
                {JSON.stringify(value, null, 2)}
              </pre>
            </figure>
          ))}
          <p className="bg-fd-card px-4 py-3 text-xs text-fd-muted-foreground @3xl:col-span-3" dir={lang === "fa" ? "rtl" : "ltr"}>
            {t.settings}: {name(key)}. {t.note}
          </p>
        </div>
      ) : (
        <div className="grid @5xl:grid-cols-[minmax(0,40fr)_minmax(0,60fr)] @5xl:grid-rows-[auto_auto_1fr]">
          {/* One sentence about the selected city */}
          <div className="flex items-start gap-2.5 px-4 pb-2 pt-3 @5xl:col-start-2 @5xl:row-start-1 @5xl:px-5">
            <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[var(--brand-soft)] text-fd-primary">
              <Sparkles className="size-3.5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p aria-live="polite" className={cn("min-h-6 text-pretty text-[0.9375rem] font-medium leading-6 transition-opacity", loading && "opacity-50")}>
                {summary}
              </p>
              <p className="text-xs text-fd-muted-foreground">
                {t.annualMean}: <bdi dir="ltr" className="font-medium tabular-nums text-fd-foreground/80">{fmt(lang, city.outdoor.annual_mean, 1)} °C</bdi>
                <span aria-hidden className="mx-1.5">·</span>
                <Link
                  href={localePath(lang, `/docs/weather-files#${shown}`)}
                  className="inline-flex items-center gap-1 font-medium text-fd-foreground/85 underline decoration-fd-border underline-offset-2 hover:text-fd-primary hover:decoration-fd-primary"
                >
                  <CloudSun aria-hidden className="size-3.5" strokeWidth={1.75} />
                  {t.weatherFile}
                </Link>
              </p>
              {failed ? (
                <p role="status" className="mt-1 text-xs text-fd-muted-foreground">
                  {t.loadError}
                </p>
              ) : null}
            </div>
          </div>

          {/* The globe */}
          <div className="flex min-w-0 flex-col items-center gap-1.5 px-4 pb-3 pt-1 @5xl:col-start-1 @5xl:row-span-3 @5xl:row-start-1 @5xl:justify-center @5xl:border-e @5xl:border-fd-border @5xl:p-3">
            <div className="w-full max-w-[17rem] @xl:max-w-[22rem] @5xl:max-w-[28.75rem]">
              <LazyGlobe cities={globeCities} selected={key} onSelect={choose} t={t} />
            </div>
            <p className="max-w-[28.75rem] text-center text-[0.6875rem] leading-snug text-fd-muted-foreground">{t.mapHint}</p>
          </div>

          {/* The five results, then the chart */}
          <dl
            className={cn(
              "grid grid-cols-2 gap-px border-y border-fd-border bg-fd-border transition-opacity duration-200 @xl:grid-cols-6 @5xl:col-start-2 @5xl:row-start-2",
              loading && "opacity-60",
            )}
            aria-busy={loading}
          >
            <Metric className="@xl:col-span-2" lang={lang} t={t} label={`${t.above35} ${t.perYear}`} before={a.hours_above_35} after={b.hours_above_35} unit={t.hours} />
            <Metric className="@xl:col-span-2" lang={lang} t={t} label={`${t.plantBand} ${t.perYear}`} before={a.hours_10_30} after={b.hours_10_30} unit={t.hours} lowerIsBetter={false} />
            <Metric className="@xl:col-span-2" lang={lang} t={t} label={t.peak} before={a.sun_max} after={b.sun_max} unit="°C" digits={1} absoluteOnly />
            <Metric className="@xl:col-span-3" lang={lang} t={t} label={`${t.cooling} ${t.perYear}`} before={a.cooling_kwh} after={b.cooling_kwh} unit="kWh" />
            <Metric className="col-span-2 @xl:col-span-3" lang={lang} t={t} label={`${t.heating} ${t.perYear}`} before={a.heating_kwh} after={b.heating_kwh} unit="kWh" />
          </dl>

          <div className={cn("flex min-w-0 flex-col transition-opacity duration-200 @5xl:col-start-2 @5xl:row-start-3", loading && "opacity-60")} aria-busy={loading}>
            {heatingRises ? <p className="px-4 pt-2 text-xs leading-snug text-fd-muted-foreground @5xl:px-5">{t.heatingNote}</p> : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pt-3 @5xl:px-5">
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
                      "rounded-md px-2.5 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-fd-primary/50 @5xl:py-1",
                      view === id ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fd-muted-foreground">
                <LegendDot color="var(--heat-color)">{t.without}</LegendDot>
                <LegendDot color="var(--color-fd-primary)">{t.with}</LegendDot>
                <LegendDot color="var(--outdoor-color)">{t.outdoor}</LegendDot>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="inline-block size-3 rounded-sm border border-fd-primary/30 bg-fd-primary/10" />
                  {t.plantLabel}
                </span>
              </div>
            </div>
            <p className="px-4 pt-1 text-xs text-fd-muted-foreground @5xl:px-5">{view === "year" ? t.dailyRange : t.weekRange}</p>
            <div className="px-2 pb-2 pt-0.5 @5xl:px-3">
              <WorldChart city={city} view={view} lang={lang} t={t} />
            </div>
          </div>
        </div>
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