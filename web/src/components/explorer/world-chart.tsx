"use client";

import { useMemo, useRef, useState } from "react";
import * as m from "motion/react-m";
import type { Dictionary } from "@/lib/dictionary";
import type { Locale } from "@/lib/i18n";
import { easeSmooth } from "@/lib/motion";
import type { CityDetail } from "@/lib/world";

export type ChartView = "year" | "hot" | "cold";

const W = 720;
const H = 260;
const pad = { top: 12, right: 12, bottom: 24, left: 36 };
const monthStarts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function dayLabel(day: number, months: string[]) {
  let mo = 11;
  while (mo > 0 && monthStarts[mo] > day) mo -= 1;
  return { month: months[mo], day: day - monthStarts[mo] + 1 };
}

const transition = { duration: 0.7, ease: easeSmooth };

/**
 * The selected city's sunspace temperature, without and with Greenhouse Lab,
 * against outdoor air: daily ranges over the year, or hour by hour over the
 * hottest or coldest week. Paths morph between cities.
 */
export function WorldChart({
  city,
  view,
  lang,
  t,
}: {
  city: CityDetail;
  view: ChartView;
  lang: Locale;
  t: Dictionary["explorer"];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const data = useMemo(() => {
    if (view === "year") {
      return {
        n: 365,
        out: [city.outdoor.daily_max, city.outdoor.daily_min] as const,
        without: [city.without.daily_max, city.without.daily_min] as const,
        with: [city.with.daily_max, city.with.daily_min] as const,
        start: 0,
      };
    }
    const w = city.weeks[view];
    return { n: 168, out: [w.out, w.out] as const, without: [w.without, w.without] as const, with: [w.with, w.with] as const, start: w.start };
  }, [city, view]);

  const all = [...data.out[0], ...data.out[1], ...data.without[0], ...data.without[1], ...data.with[0], ...data.with[1]];
  const lo = Math.min(0, Math.floor(Math.min(...all) / 10) * 10);
  const hi = Math.max(40, Math.ceil(Math.max(...all) / 10) * 10);
  const x = (i: number) => pad.left + (i / (data.n - 1)) * (W - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - (v - lo) / (hi - lo)) * (H - pad.top - pad.bottom);
  const line = (vals: readonly number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const band = (top: readonly number[], bottom: readonly number[]) =>
    `${line(top)}${bottom
      .map((v, i) => [i, v] as const)
      .reverse()
      .map(([i, v]) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      .join("")}Z`;
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 10) ticks.push(v);
  const isYear = view === "year";
  const key = `${view}`;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - pad.left) / (W - pad.left - pad.right)) * (data.n - 1));
    setHover(i >= 0 && i < data.n ? i : null);
  };

  const fmt = (v: number) => v.toLocaleString(lang === "fa" ? "fa-IR" : "en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const when = (i: number) => {
    if (isYear) {
      const d = dayLabel(i, t.months);
      return `${d.day.toLocaleString(lang === "fa" ? "fa-IR" : "en")} ${d.month}`;
    }
    const day = data.start + Math.floor(i / 24);
    const d = dayLabel(Math.min(364, day), t.months);
    return `${d.day.toLocaleString(lang === "fa" ? "fa-IR" : "en")} ${d.month} · ${(i % 24).toLocaleString(lang === "fa" ? "fa-IR" : "en")}:00`;
  };

  return (
    <div className="relative" dir="ltr">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-pan-y select-none"
        role="img"
        aria-label={`${t.without} / ${t.with}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {/* The plant band, 10–30 °C, and the 35 °C limit */}
        <rect x={pad.left} width={W - pad.left - pad.right} y={y(30)} height={y(10) - y(30)} className="fill-fd-primary/[0.05]" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="stroke-fd-border" strokeWidth={1} />
            <text x={pad.left - 6} y={y(v) + 4} textAnchor="end" className="fill-fd-muted-foreground font-mono text-[10px]">
              {v}
            </text>
          </g>
        ))}
        <line x1={pad.left} x2={W - pad.right} y1={y(35)} y2={y(35)} stroke="var(--heat-color)" strokeDasharray="4 4" strokeOpacity={0.7} />
        {isYear
          ? monthStarts.map((d, i) => (
              <text key={d} x={x(d) + 3} y={H - 6} className="fill-fd-muted-foreground text-[10px]">
                {lang === "fa" ? t.months[i] : t.months[i].slice(0, 3)}
              </text>
            ))
          : Array.from({ length: 7 }, (_, d) => (
              <g key={d}>
                <line x1={x(d * 24)} x2={x(d * 24)} y1={pad.top} y2={H - pad.bottom} className="stroke-fd-border" strokeDasharray="2 4" />
                <text x={x(d * 24) + 3} y={H - 6} className="fill-fd-muted-foreground text-[10px]">
                  {when(d * 24).split(" · ")[0]}
                </text>
              </g>
            ))}

        <g key={key}>
          {isYear ? (
            <>
              <m.path initial={false} animate={{ d: band(data.out[0], data.out[1]) }} transition={transition} fill="var(--outdoor-color)" fillOpacity={0.14} />
              <m.path initial={false} animate={{ d: band(data.without[0], data.without[1]) }} transition={transition} fill="var(--heat-color)" fillOpacity={0.12} />
              <m.path initial={false} animate={{ d: band(data.with[0], data.with[1]) }} transition={transition} className="fill-fd-primary/20" />
            </>
          ) : null}
          <m.path initial={false} animate={{ d: line(data.out[0]) }} transition={transition} fill="none" stroke="var(--outdoor-color)" strokeWidth={1.25} strokeOpacity={0.9} />
          <m.path initial={false} animate={{ d: line(data.without[0]) }} transition={transition} fill="none" stroke="var(--heat-color)" strokeWidth={1.5} />
          <m.path initial={false} animate={{ d: line(data.with[0]) }} transition={transition} fill="none" className="stroke-fd-primary" strokeWidth={2} strokeLinejoin="round" />
        </g>

        {hover !== null ? (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={H - pad.bottom} className="stroke-fd-foreground/40" />
            <circle cx={x(hover)} cy={y(data.without[0][hover])} r={3.5} fill="var(--heat-color)" />
            <circle cx={x(hover)} cy={y(data.with[0][hover])} r={3.5} className="fill-fd-primary" />
            <circle cx={x(hover)} cy={y(data.out[0][hover])} r={3} fill="var(--outdoor-color)" />
          </g>
        ) : null}
      </svg>

      {hover !== null ? (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-40 rounded-lg border border-fd-border bg-fd-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur"
          style={hover > data.n / 2 ? { left: 40 } : { right: 12 }}
          dir={lang === "fa" ? "rtl" : "ltr"}
        >
          <p className="mb-1 font-medium text-fd-foreground">{when(hover)}</p>
          <Row color="var(--heat-color)" label={t.withoutShort} value={isYear ? `${fmt(data.without[1][hover])} – ${fmt(data.without[0][hover])}` : fmt(data.without[0][hover])} />
          <Row color="var(--color-fd-primary)" label={t.withShort} value={isYear ? `${fmt(data.with[1][hover])} – ${fmt(data.with[0][hover])}` : fmt(data.with[0][hover])} />
          <Row color="var(--outdoor-color)" label={t.outdoor} value={isYear ? `${fmt(data.out[1][hover])} – ${fmt(data.out[0][hover])}` : fmt(data.out[0][hover])} />
        </div>
      ) : null}
    </div>
  );
}

function Row({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <p className="flex items-center gap-2 py-0.5">
      <span aria-hidden className="size-2 rounded-full" style={{ background: color }} />
      <span className="text-fd-muted-foreground">{label}</span>
      <span className="ms-auto font-medium tabular-nums text-fd-foreground" dir="ltr">
        {value} °C
      </span>
    </p>
  );
}
