"use client";

import { ArrowDown, ArrowRightLeft, ArrowUp, Blinds, ChevronRight, Droplets, Minus, TriangleAlert, Wind } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "cn";
import {
  biggestEffect,
  COMPACT,
  compareYear,
  fmtNum,
  fmtValue,
  METRICS,
  metricsFor,
  type PartKey,
  PART_ORDER,
  type Row,
  rowFor,
  sizeLines,
  tradeoffs,
  unitOf,
  BASE_KEY,
} from "./model-scenarios";
import type { Metrics, ModelData, PartsState, ProfileId, ScenarioData, ScenarioLabels, Season } from "./model-types";

const ICONS = { barrels: Droplets, shade: Blinds, vent: Wind, exchange: ArrowRightLeft } as const;

/** Which settings the parts use: the tutorial's, or the tuned ones. Switches work within either. */
export function ProfileSwitch({ profile, onChange, labels }: { profile: ProfileId; onChange: (p: ProfileId) => void; labels: ScenarioLabels }) {
  const seg = (active: boolean) =>
    cn(
      "rounded-md px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 focus-visible:outline-2 focus-visible:outline-fd-primary",
      active ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
    );
  return (
    <div className="flex items-center gap-x-2">
      <span className="text-xs font-medium text-fd-muted-foreground">{labels.profile.label}</span>
      <div role="radiogroup" aria-label={labels.profile.label} className="inline-flex max-w-full flex-wrap rounded-lg bg-fd-muted/70 p-0.5">
        {(["tutorial", "optimized"] as const).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={profile === id} className={seg(profile === id)} onClick={() => onChange(id)}>
            {labels.profile[id]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Four on/off switches, one per Greenhouse Lab part. */
export function PartSwitches({ parts, onToggle, labels, exchange }: { parts: PartsState; onToggle: (k: PartKey) => void; labels: ScenarioLabels; exchange: boolean }) {
  const keys = PART_ORDER.filter((k) => k !== "exchange" || exchange);
  return (
    <div role="group" aria-label={labels.switches.label} className={cn("grid grid-cols-2 gap-1.5 px-3 py-2", keys.length > 3 ? "@[560px]:grid-cols-4" : "@[560px]:grid-cols-3")}>
      {keys.map((k) => {
        const on = parts[k];
        const Icon = ICONS[k];
        return (
          <button
            key={k}
            type="button"
            role="switch"
            aria-checked={on}
            onClick={() => onToggle(k)}
            className={cn(
              "group flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-start text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary",
              on
                ? "border-fd-primary/50 bg-fd-primary/10 text-fd-foreground"
                : "border-fd-border bg-fd-background text-fd-muted-foreground hover:border-fd-primary/30 hover:text-fd-foreground",
            )}
          >
            <Icon aria-hidden className={cn("size-4 shrink-0", on ? "text-fd-primary" : "opacity-70")} />
            <span className="min-w-0 flex-1 leading-tight">{labels.switches[k]}</span>
            <span aria-hidden className={cn("relative h-4 w-7 shrink-0 rounded-full transition-colors", on ? "bg-fd-primary" : "bg-fd-border")}>
              <span className="absolute top-0.5 size-3 rounded-full bg-white shadow-xs transition-[inset-inline-start] motion-reduce:transition-none" style={{ insetInlineStart: on ? "calc(100% - 0.875rem)" : "0.125rem" }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A number that counts to its new value over a moment (not with reduced motion). */
function useTween(target: number) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (from.current === target) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = target;
      setV(target);
      return;
    }
    const a = from.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 450);
      const val = a + (target - a) * (1 - (1 - k) ** 3);
      from.current = val;
      setV(val);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

const GOOD = "text-emerald-700 dark:text-emerald-400";
const BAD = "text-red-600 dark:text-red-400";

function Cell({ row, L, drawn }: { row: Row; L: ScenarioLabels; drawn: boolean }) {
  const fa = L.lang === "fa";
  const shown = useTween(row.value);
  const { def } = row;
  const unit = unitOf(def, L);
  // Bar: this value against As drawn (the tick), on one scale that includes zero.
  const lo = Math.min(0, row.value, row.base);
  const hi = Math.max(row.value, row.base, def.unit === "c" ? 1 : 1);
  const pos = (x: number) => `${(((x - lo) / (hi - lo)) * 100).toFixed(1)}%`;
  const fillW = pos(row.value);
  const tone = row.tone === "good" ? "bg-emerald-600/70 dark:bg-emerald-400/70" : row.tone === "bad" ? "bg-red-500/75 dark:bg-red-400/75" : "bg-fd-foreground/30";
  const Arrow = row.delta < 0 ? ArrowDown : ArrowUp;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-2 leading-5">
        <span className="flex items-baseline gap-1">
          <bdi dir="ltr" className="text-[15px] font-semibold tabular-nums">
            {fmtValue(shown, def, fa)}
          </bdi>
          <span dir={def.unit === "h" ? undefined : "ltr"} className="text-[11px] text-fd-muted-foreground">{unit}</span>
        </span>
        <span className={cn("flex items-center gap-0.5 text-[11px] font-medium tabular-nums", row.tone === "good" ? GOOD : row.tone === "bad" ? BAD : "text-fd-muted-foreground")}>
          {row.delta === 0 ? (
            <>
              <Minus aria-hidden className="size-3" />
              <span>{drawn ? L.panel.baseline : L.panel.noChange}</span>
            </>
          ) : (
            <>
              <Arrow aria-hidden className="size-3" />
              <span>
                <bdi dir="ltr">{row.trivial ? "≈ " : ""}{fmtNum(row.delta, def.decimals, fa, true)}</bdi> <bdi dir={def.unit === "h" ? undefined : "ltr"} className="@[960px]:sr-only">{unit}</bdi>
              </span>
              <span className="sr-only">{L.panel.vsDrawn}</span>
            </>
          )}
        </span>
      </div>
      <div aria-hidden className="relative mt-1 h-1 rounded-full bg-fd-muted">
        <div className={cn("absolute inset-y-0 start-0 rounded-full transition-[width] duration-500 motion-reduce:transition-none", tone)} style={{ width: fillW }} />
        <div className="absolute -inset-y-0.5 w-px bg-fd-foreground/70" style={{ insetInlineStart: pos(row.base) }} />
      </div>
    </div>
  );
}

/** The numbers behind the model: this season and the whole year, each against As drawn. */
export function NumbersPanel({
  data,
  tutorial,
  model,
  parts,
  season,
  labels: L,
  exchange,
  ventName,
  compact = false,
}: {
  data: ScenarioData;
  /** Given when `data` is the optimized profile: the tutorial settings to compare with. */
  tutorial?: ScenarioData;
  model: ModelData;
  parts: PartsState;
  season: Season;
  labels: ScenarioLabels;
  exchange: boolean;
  ventName: string;
  compact?: boolean;
}) {
  const fa = L.lang === "fa";
  const uid = useId();
  const [view, setView] = useState<"season" | "year">("season");
  const base = data.scenarios[BASE_KEY];
  const seasonNow = metricsFor(data, parts, season);
  const yearNow = metricsFor(data, parts, "year");
  const drawn = !PART_ORDER.some((k) => parts[k]);
  if (!base || !seasonNow || !yearNow) return null;

  const defs = compact ? METRICS.filter((m) => COMPACT.includes(m.id)) : METRICS;
  const label = (id: string) =>
    ({
      hot: L.panel.rows.hot.replace("{n}", fmtNum(data.limits.high_c, 0, fa)),
      cold: L.panel.rows.cold.replace("{n}", fmtNum(data.limits.low_c, 0, fa)),
      band: L.panel.rows.band.replace("{a}", fmtNum(data.limits.band_c[0], 0, fa)).replace("{b}", fmtNum(data.limits.band_c[1], 0, fa)),
      peak: L.panel.rows.peak,
      min: L.panel.rows.min,
      heat: L.panel.rows.heat,
      cool: L.panel.rows.cool,
    })[id]?.replace(/ °C/g, " °C") ?? id;
  const sentence = biggestEffect(data, parts, season, exchange, L, fa);
  const notes = compact ? [] : tradeoffs(data, parts, L, fa);
  const sizes = compact ? [] : sizeLines(data, model, parts, season, seasonNow as Metrics, ventName, L);
  const cmp = !compact && tutorial ? compareYear(data, tutorial, parts) : [];
  const cmpText = (c: (typeof cmp)[number]) =>
    L.tpl[c.id === "hot" ? "cmpHot" : "cmpEnergy"]!
      .replace("{from}", fmtNum(c.from, 0, fa))
      .replace("{to}", fmtNum(c.to, 0, fa))
      .replace("{arrow}", fa ? "←" : "→")
      .replace("{high}", fmtNum(data.limits.high_c, 0, fa));
  const seasonName = season === "summer" ? L.tpl.seasonSummer : L.tpl.seasonWinter;
  const months = season === "summer" ? L.panel.summerMonths : L.panel.winterMonths;

  const hasDetails = !compact;
  const seg = (on: boolean) =>
    cn(
      "rounded-md px-2.5 py-2 text-xs font-medium transition-colors sm:py-1 focus-visible:outline-2 focus-visible:outline-fd-primary",
      on ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
    );
  const show = (v: "season" | "year") => (view === v ? "" : "hidden @[960px]:block");

  return (
    <section aria-labelledby={`${uid}-h`} dir={L.lang === "fa" ? "rtl" : "ltr"} className="order-3 flex min-w-0 flex-col border-t border-fd-border px-3 py-3 @[960px]:border-s @[960px]:border-t-0 @[960px]:px-3">
      <div className="order-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h3 id={`${uid}-h`} className="text-xs font-semibold">
          {L.panel.title}
        </h3>
        <div role="radiogroup" aria-label={L.panel.title} className="inline-flex rounded-lg bg-fd-muted/70 p-0.5 @[960px]:hidden">
          <button type="button" role="radio" aria-checked={view === "season"} className={seg(view === "season")} onClick={() => setView("season")}>
            {L.panel.thisSeason}
          </button>
          <button type="button" role="radio" aria-checked={view === "year"} className={seg(view === "year")} onClick={() => setView("year")}>
            {L.panel.wholeYear}
          </button>
        </div>
      </div>

      <p
        aria-live="polite"
        className={cn("order-3 mt-2 rounded-lg border border-fd-primary/25 bg-fd-primary/10 px-3 py-2 text-[13px] leading-snug text-fd-foreground @[960px]:order-2", !sentence && "hidden")}
      >
        {sentence}
      </p>

      <div className="order-2 mt-2 @[960px]:order-3">
        <div className="hidden grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 pb-1 @[960px]:grid">
          <span />
          <p className="text-xs font-semibold">
            {L.panel.thisSeason}
            <span className="block text-[11px] font-normal leading-tight text-fd-muted-foreground">
              {seasonName} · {months}
            </span>
          </p>
          <p className="text-xs font-semibold">
            {L.panel.wholeYear}
            <span className="block text-[11px] font-normal leading-tight text-fd-muted-foreground">{L.tpl.yearSub}</span>
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 @[960px]:block">
          {defs.map((def) => (
            <div
              key={def.id}
              className="min-w-0 rounded-lg border border-fd-border bg-fd-background/60 last:odd:col-span-2 @[960px]:last:odd:col-span-1 px-2.5 py-2 @[960px]:grid @[960px]:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)_minmax(0,1fr)] @[960px]:items-center @[960px]:gap-x-3 @[960px]:rounded-none @[960px]:border-0 @[960px]:border-t @[960px]:bg-transparent @[960px]:px-0 @[960px]:py-2"
            >
              <p className="mb-1 text-[11px] font-medium leading-tight text-fd-foreground @[960px]:mb-0 @[960px]:text-xs">{label(def.id)}</p>
              <div className={show("season")}>
                <Cell row={rowFor(def, seasonNow, base[season], season)} L={L} drawn={drawn} />
              </div>
              <div className={show("year")}>
                <Cell row={rowFor(def, yearNow, base.year, "year")} L={L} drawn={drawn} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {cmp.length ? (
        <p className="order-4 mt-2 text-xs leading-relaxed text-fd-muted-foreground">
          <span className="font-medium text-fd-foreground">{L.tpl.vsTutorial} </span>
          {cmp.map((c, i) => (
            <span key={c.id}>
              {i ? " · " : ""}
              <span className={cn("font-medium", c.tone === "good" ? GOOD : BAD)}>{cmpText(c)}</span>
            </span>
          ))}
        </p>
      ) : null}

      {hasDetails ? (
        <details className="group order-5 mt-2 border-t border-fd-border pt-2">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md text-xs font-medium text-fd-foreground outline-none marker:hidden focus-visible:outline-2 focus-visible:outline-fd-primary [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90 rtl:-scale-x-100 motion-reduce:transition-none" />
            {L.panel.details}
            {notes.length ? (
              <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white">
                <span aria-hidden>{fmtNum(notes.length, 0, fa)}</span>
                <span className="sr-only">
                  {L.panel.tradeoffs}: {fmtNum(notes.length, 0, fa)}
                </span>
              </span>
            ) : null}
          </summary>
          {notes.length ? (
            <div className="mt-2 rounded-lg border border-red-500/25 bg-red-500/5 px-3 py-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold">
                <TriangleAlert aria-hidden className={cn("size-3.5", BAD)} />
                {L.panel.tradeoffs}
              </p>
              <ul className="mt-1 space-y-1 text-xs leading-relaxed text-fd-muted-foreground">
                {notes.map((n) => (
                  <li key={n.text}>
                    {n.text}
                    {n.net ? <span className={cn("font-medium", GOOD)}> {n.net}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {sizes.length ? (
            <div className="mt-3">
              <h4 className="text-xs font-semibold">{L.panel.sizes}</h4>
              <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-fd-muted-foreground">
                {sizes.map((s) => {
                  const Icon = ICONS[s.part];
                  return (
                    <li key={s.part} className="flex gap-2">
                      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-fd-primary" />
                      <span>{s.text}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {tutorial ? (
            <p className="mt-3 text-xs">
              <Link href={L.panel.findHref} className="font-medium text-fd-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">
                {L.panel.find}
              </Link>
            </p>
          ) : null}

          <p className="mt-3 text-[11px] leading-relaxed text-fd-muted-foreground">{L.panel.finePrint}</p>
        </details>
      ) : null}

      {compact ? (
        <p className="order-6 mt-auto pt-2 text-xs">
          <Link href={L.panel.allNumbersHref} className="font-medium text-fd-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">
            {L.panel.allNumbers}
          </Link>
        </p>
      ) : null}
    </section>
  );
}
