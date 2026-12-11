"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as m from "motion/react-m";
import { AnimatePresence } from "motion/react";
import { ArrowDown, ArrowRight, ArrowUp, Droplets, Loader2, MapPin, Sun, Wind } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";
import type { Dictionary } from "@/lib/dictionary";
import { type Locale, localePath } from "@/lib/i18n";
import { easeSmooth } from "@/lib/motion";
import type { CityDetail, CitySummary } from "@/lib/world";
import { WorldChart, type ChartView } from "./world-chart";

type Names = Record<string, { en: string; fa: string }>;

export type ExplorerProps = {
  lang: Locale;
  t: Dictionary["explorer"];
  cities: CitySummary[];
  initial: CityDetail;
  map: {
    sphere: string;
    land: string;
    points: Record<string, [number, number]>;
    width: number;
    height: number;
    inset: { land: string; points: Record<string, [number, number]>; width: number; height: number };
  };
  places: Names;
  countries: Names;
};

const fmt = (lang: Locale, v: number, digits = 0) =>
  v.toLocaleString(lang === "fa" ? "fa-IR" : "en", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });

/** A number that counts to its new value instead of jumping. */
function useTween(value: number, ms = 600) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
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
  }, [value, ms]);
  return shown;
}

function Num({ lang, value, digits = 0 }: { lang: Locale; value: number; digits?: number }) {
  return <>{fmt(lang, useTween(value), digits)}</>;
}

/** One annual metric: the result with Greenhouse Lab, the baseline and the change. */
function Metric({
  lang,
  label,
  before,
  after,
  unit,
  digits = 0,
  lowerIsBetter = true,
  t,
}: {
  lang: Locale;
  label: string;
  before: number;
  after: number;
  unit: string;
  digits?: number;
  lowerIsBetter?: boolean;
  t: Dictionary["explorer"];
}) {
  const change = before === 0 ? (after === 0 ? 0 : 100) : ((after - before) / Math.abs(before)) * 100;
  const good = lowerIsBetter ? after <= before : after >= before;
  const Arrow = after < before ? ArrowDown : ArrowUp;
  return (
    <div className="flex flex-col gap-1 bg-fd-card p-3.5 sm:p-4">
      <span className="text-xs text-fd-muted-foreground">{label}</span>
      <span className="flex items-baseline gap-1.5" dir="ltr">
        <span className="text-xl font-semibold tracking-tight text-fd-foreground tabular-nums sm:text-2xl">
          <Num lang={lang} value={after} digits={digits} />
        </span>
        <span className="text-xs text-fd-muted-foreground">{unit}</span>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        <span className="text-fd-muted-foreground tabular-nums" dir="ltr">
          {t.withoutShort} {fmt(lang, before, digits)}
        </span>
        {Math.abs(change) >= 0.5 ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-medium tabular-nums",
              good
                ? "bg-[var(--brand-soft)] text-fd-primary"
                : "bg-[color-mix(in_oklab,var(--heat-color)_14%,transparent)] text-[var(--heat-color)]",
            )}
            dir="ltr"
          >
            <Arrow aria-hidden className="size-3" strokeWidth={2} />
            {/* A percentage of a near-zero baseline says little: show the difference. */}
            {Math.abs(before) < 50 ? `${fmt(lang, Math.abs(after - before), digits)} ${unit}` : `${fmt(lang, Math.abs(change), 0)}%`}
          </span>
        ) : null}
      </span>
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

export function WorldExplorer({ lang, t, cities, initial, map, places, countries }: ExplorerProps) {
  const [key, setKey] = useState(initial.key);
  const [cache, setCache] = useState<Record<string, CityDetail>>({ [initial.key]: initial });
  const [view, setView] = useState<ChartView>("year");
  const [tab, setTab] = useState<"climate" | "inputs">("climate");
  const [hover, setHover] = useState<string | null>(null);
  const city = cache[key] ?? initial;
  const loading = !cache[key];

  useEffect(() => {
    if (cache[key]) return;
    let live = true;
    fetch(`/world/${key}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((detail: CityDetail) => live && setCache((c) => ({ ...c, [key]: detail })))
      .catch(() => live && setKey(initial.key));
    return () => {
      live = false;
    };
  }, [key, cache, initial.key]);

  const name = (k: string) => places[k]?.[lang] ?? k;
  const country = (code: string) => countries[code]?.[lang] ?? code;
  const iran = cities.filter((c) => c.country === "IRN");
  const world = cities.filter((c) => c.country !== "IRN");
  const a = city.without.annual;
  const b = city.with.annual;
  const max35 = Math.max(1, ...city.without.monthly.above_35);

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
      <div className="flex flex-wrap items-center gap-2 border-b border-fd-border px-3 py-2 sm:px-4">
        <div role="tablist" aria-label={t.title} className="inline-flex rounded-lg bg-fd-muted/70 p-0.5 text-[0.8125rem] font-medium">
          {(["climate", "inputs"] as const).map((id) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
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
        <label className="ms-auto flex items-center gap-2 text-[0.8125rem] text-fd-muted-foreground">
          <MapPin aria-hidden className="size-3.5" strokeWidth={1.75} />
          <span className="sr-only">{t.city}</span>
          <select
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="rounded-md border border-fd-border bg-fd-background px-2 py-1.5 font-medium text-fd-foreground outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/50"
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
          {loading ? <Loader2 aria-label={t.loading} className="size-3.5 animate-spin" /> : null}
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
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          {/* Map and the city's climate */}
          <div className="flex min-w-0 flex-col gap-4 border-b border-fd-border p-4 sm:p-5 lg:border-b-0 lg:border-e">
            <div className="relative" dir="ltr">
              <svg viewBox={`0 0 ${map.width} ${map.height}`} className="h-auto w-full" role="group" aria-label={t.pick}>
                <path d={map.sphere} className="fill-fd-muted/40 stroke-fd-border" strokeWidth={1} />
                <path d={map.land} className="fill-fd-muted-foreground/20 stroke-fd-muted-foreground/30" strokeWidth={0.5} />
                {cities.map((c) => {
                  const [x, y] = map.points[c.key];
                  const active = c.key === key;
                  const cut = c.without.hours_above_35 - c.with.hours_above_35;
                  const r = 3 + Math.min(5, Math.sqrt(Math.max(0, cut)) / 9);
                  return (
                    <g
                      key={c.key}
                      role="button"
                      tabIndex={0}
                      aria-label={name(c.key)}
                      aria-pressed={active}
                      onClick={() => setKey(c.key)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setKey(c.key))}
                      onPointerEnter={() => setHover(c.key)}
                      onPointerLeave={() => setHover(null)}
                      className="cursor-pointer outline-none"
                    >
                      <circle cx={x} cy={y} r={r + 7} fill="transparent" />
                      {active ? (
                        <circle cx={x} cy={y} r={r + 5} className="fill-fd-primary/20 motion-safe:animate-ping [transform-box:fill-box] [transform-origin:center]" />
                      ) : null}
                      <circle
                        cx={x}
                        cy={y}
                        r={active ? r + 1.5 : r}
                        className={cn(
                          "transition-all",
                          active ? "fill-fd-primary stroke-fd-background" : "fill-fd-primary/60 stroke-fd-card hover:fill-fd-primary",
                        )}
                        strokeWidth={1.5}
                      />
                    </g>
                  );
                })}
              </svg>
              {/* Iran, enlarged: eight cities in one country. */}
              <svg
                viewBox={`0 0 ${map.inset.width} ${map.inset.height}`}
                className="absolute bottom-0 left-0 w-[34%] overflow-hidden rounded-lg border border-fd-border bg-fd-card/90 shadow-sm backdrop-blur"
                role="group"
                aria-label={t.iran}
              >
                <path d={map.inset.land} className="fill-fd-muted-foreground/20 stroke-fd-muted-foreground/30" strokeWidth={0.6} />
                <text x={6} y={13} className="fill-fd-muted-foreground text-[9px] font-medium">
                  {t.iran}
                </text>
                {iran.map((c) => {
                  const [x, y] = map.inset.points[c.key];
                  const active = c.key === key;
                  return (
                    <g
                      key={c.key}
                      role="button"
                      tabIndex={0}
                      aria-label={name(c.key)}
                      aria-pressed={active}
                      onClick={() => setKey(c.key)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setKey(c.key))}
                      className="cursor-pointer outline-none"
                    >
                      <circle cx={x} cy={y} r={9} fill="transparent" />
                      <circle
                        cx={x}
                        cy={y}
                        r={active ? 4.5 : 3.2}
                        className={cn("transition-all", active ? "fill-fd-primary stroke-fd-background" : "fill-fd-primary/60 hover:fill-fd-primary")}
                        strokeWidth={1.2}
                      />
                      <text
                        x={x + 6}
                        y={y + 3}
                        className={cn("text-[8.5px]", active ? "fill-fd-foreground font-semibold" : "fill-fd-muted-foreground")}
                      >
                        {name(c.key)}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <AnimatePresence>
                {hover && hover !== key ? (
                  <m.div
                    key={hover}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="pointer-events-none absolute rounded-md border border-fd-border bg-fd-popover px-2 py-1 text-xs shadow-md"
                    style={{
                      left: `${(map.points[hover][0] / map.width) * 100}%`,
                      top: `${(map.points[hover][1] / map.height) * 100}%`,
                      transform: "translate(-50%, -140%)",
                    }}
                  >
                    {name(hover)}
                  </m.div>
                ) : null}
              </AnimatePresence>
            </div>

            <AnimatePresence mode="wait">
              <m.div
                key={city.key}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3, ease: easeSmooth }}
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
                      <Wind aria-hidden className="size-4 text-fd-primary" strokeWidth={1.75} />
                      <span className="text-fd-muted-foreground">{t.vent}</span>
                      <span className="ms-auto font-medium">{monthRange(lang, t, city.settings.vent)}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Sun aria-hidden className="size-4 text-[#e0a43a]" strokeWidth={1.75} />
                      <span className="text-fd-muted-foreground">{t.shade}</span>
                      <span className="ms-auto font-medium">{monthRange(lang, t, city.settings.shade)}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Droplets aria-hidden className="size-4 text-[var(--cool-color)]" strokeWidth={1.75} />
                      <span className="text-fd-muted-foreground">{t.mass}</span>
                      <span className="ms-auto font-medium tabular-nums" dir={lang === "fa" ? "rtl" : "ltr"}>
                        {fmt(lang, city.settings.mass.count)} × {fmt(lang, city.settings.mass.liters_each)} L {t.barrels}
                      </span>
                    </li>
                  </ul>
                </div>
              </m.div>
            </AnimatePresence>
          </div>

          {/* Results */}
          <div className="flex min-w-0 flex-col">
            <dl className="grid grid-cols-2 gap-px border-b border-fd-border bg-fd-border sm:grid-cols-3">
              <Metric lang={lang} t={t} label={t.above35} before={a.hours_above_35} after={b.hours_above_35} unit={t.hours} />
              <Metric lang={lang} t={t} label={t.plantBand} before={a.hours_10_30} after={b.hours_10_30} unit={t.hours} lowerIsBetter={false} />
              <Metric lang={lang} t={t} label={t.peak} before={a.sun_max} after={b.sun_max} unit="°C" digits={1} />
              <Metric lang={lang} t={t} label={t.cooling} before={a.cooling_kwh} after={b.cooling_kwh} unit="kWh" />
              <Metric lang={lang} t={t} label={t.heating} before={a.heating_kwh} after={b.heating_kwh} unit="kWh" />
              <div className="flex flex-col justify-center gap-1.5 bg-fd-card p-3.5 text-xs text-fd-muted-foreground sm:p-4">
                <LegendDot color="var(--heat-color)">{t.without}</LegendDot>
                <LegendDot color="var(--color-fd-primary)">{t.with}</LegendDot>
                <LegendDot color="var(--outdoor-color)">{t.outdoor}</LegendDot>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-5">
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
                      "rounded-md px-2.5 py-1 transition-colors",
                      view === id ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="ms-auto text-xs text-fd-muted-foreground">{view === "year" ? t.dailyRange : t.weekRange}</span>
            </div>
            <div className="px-2 pb-1 sm:px-3">
              <WorldChart city={city} view={view} lang={lang} t={t} />
            </div>

            <div className="mt-auto border-t border-fd-border px-4 py-4 sm:px-5">
              <p className="mb-2 text-xs font-medium text-fd-muted-foreground">{t.monthlyHot}</p>
              <div className="grid grid-cols-12 items-end gap-1" style={{ height: 64 }} dir="ltr">
                {city.without.monthly.above_35.map((h, i) => {
                  const w = city.with.monthly.above_35[i];
                  return (
                    <div key={i} className="flex h-full items-end justify-center gap-px" title={`${t.months[i]}: ${h} → ${w} ${t.hours}`}>
                      <m.span
                        className="w-1/2 rounded-t-sm bg-[var(--heat-color)]/70"
                        animate={{ height: `${(h / max35) * 100}%` }}
                        transition={{ duration: 0.5, ease: easeSmooth }}
                      />
                      <m.span
                        className="w-1/2 rounded-t-sm bg-fd-primary"
                        animate={{ height: `${(w / max35) * 100}%` }}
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
