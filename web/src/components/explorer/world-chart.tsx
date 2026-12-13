"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as m from "motion/react-m";
import { useReducedMotion } from "motion/react";
import type { Dictionary } from "@/lib/dictionary";
import type { Locale } from "@/lib/i18n";
import { easeSmooth } from "@/lib/motion";
import type { CityDetail } from "@/lib/world";

export type ChartView = "year" | "hot" | "cold";

const pad = { top: 14, right: 14, bottom: 26, left: 38 };
const monthStarts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

function dayLabel(day: number, months: string[]) {
  let mo = 11;
  while (mo > 0 && monthStarts[mo] > day) mo -= 1;
  return { month: months[mo], day: day - monthStarts[mo] + 1 };
}

/**
 * The selected city's sunspace temperature, without and with Greenhouse Lab,
 * against outdoor air: daily ranges over the year, or hour by hour over the
 * hottest or coldest week. Paths morph between cities; hover, touch-drag or
 * the arrow keys read a value.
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
  const [rawHover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // Draw at the real pixel width so text stays readable on a phone.
  const [W, setW] = useState(720);
  const H = W < 480 ? 200 : 228;
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setW(Math.max(280, Math.round(el.getBoundingClientRect().width)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = W < 520;
  const reduced = useReducedMotion();
  const transition = { duration: reduced ? 0 : 0.7, ease: easeSmooth };
  const locale = lang === "fa" ? "fa-IR" : "en";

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
  const limitW = Math.round(t.limitLabel.length * 5.4 + 16);
  const hover = rawHover !== null && rawHover < data.n ? rawHover : null;

  const at = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const px = ((clientX - box.left) / box.width) * W;
    const i = Math.round(((px - pad.left) / (W - pad.left - pad.right)) * (data.n - 1));
    setHover(Math.max(0, Math.min(data.n - 1, i)));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = (e.shiftKey ? 7 : 1) * (isYear ? 1 : 3);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const dir = e.key === "ArrowRight" ? 1 : -1;
      setHover((h) => Math.max(0, Math.min(data.n - 1, (h ?? (dir > 0 ? -step : data.n - 1 + step)) + dir * step)));
    } else if (e.key === "Escape") setHover(null);
  };

  const num = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const dayText = (i: number) => {
    const d = dayLabel(Math.min(364, i), t.months);
    return `${d.day.toLocaleString(locale)} ${d.month}`;
  };
  const when = (i: number) =>
    isYear ? dayText(i) : `${dayText(data.start + Math.floor(i / 24))} · ${(i % 24).toLocaleString(locale)}:00`;

  const hx = hover === null ? 0 : x(hover);
  const leftPct = (hx / W) * 100;
  const flip = leftPct > 55;

  return (
    <div ref={wrap} className="@container relative" dir="ltr">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="h-[200px] w-full @[480px]:h-[228px] touch-pan-y select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/50"
        role="img"
        tabIndex={0}
        aria-label={`${t.without} / ${t.with}. ${t.chartHint}`}
        onPointerMove={(e) => at(e.clientX)}
        onPointerDown={(e) => at(e.clientX)}
        onPointerLeave={(e) => e.pointerType !== "touch" && setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={onKey}
      >
        {/* The plant band, 10–30 °C, and the 35 °C limit */}
        <rect x={pad.left} width={W - pad.left - pad.right} y={y(30)} height={y(10) - y(30)} className="fill-fd-primary/[0.06]" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="stroke-fd-border" strokeWidth={1} strokeDasharray={v === lo ? undefined : "1 4"} strokeLinecap="round" />
            <text x={pad.left - 8} y={y(v) + 3.5} textAnchor="end" className="fill-fd-muted-foreground text-[10px] tabular-nums">
              {v.toLocaleString(locale)}°
            </text>
          </g>
        ))}
        <line x1={pad.left} x2={W - pad.right} y1={y(35)} y2={y(35)} stroke="var(--heat-color)" strokeDasharray="5 4" strokeOpacity={0.75} />
        {isYear
          ? monthStarts.map((d, i) => (narrow && lang === "fa" && i % 2 ? null : (
              <text key={d} x={x(d) + 3} y={H - 8} className="fill-fd-muted-foreground text-[10px]">
                {lang === "fa" ? t.months[i] : t.months[i].slice(0, 3)}
              </text>
            )))
          : Array.from({ length: 7 }, (_, d) => (
              <g key={d}>
                <line x1={x(d * 24)} x2={x(d * 24)} y1={pad.top} y2={H - pad.bottom} className="stroke-fd-border" strokeDasharray="1 4" strokeLinecap="round" />
                <text x={x(d * 24) + 3} y={H - 8} className="fill-fd-muted-foreground text-[10px]">
                  {dayText(data.start + d)}
                </text>
              </g>
            ))}

        <m.g key={view} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : 0.35 }}>
          {isYear ? (
            <>
              <m.path initial={false} animate={{ d: band(data.out[0], data.out[1]) }} transition={transition} fill="var(--outdoor-color)" fillOpacity={0.14} />
              <m.path initial={false} animate={{ d: band(data.without[0], data.without[1]) }} transition={transition} fill="var(--heat-color)" fillOpacity={0.12} />
              <m.path initial={false} animate={{ d: band(data.with[0], data.with[1]) }} transition={transition} className="fill-fd-primary/20" />
            </>
          ) : null}
          <m.path initial={false} animate={{ d: line(data.out[0]) }} transition={transition} fill="none" stroke="var(--outdoor-color)" strokeWidth={1.25} strokeOpacity={0.9} strokeLinejoin="round" />
          <m.path initial={false} animate={{ d: line(data.without[0]) }} transition={transition} fill="none" stroke="var(--heat-color)" strokeWidth={1.5} strokeLinejoin="round" />
          <m.path initial={false} animate={{ d: line(data.with[0]) }} transition={transition} fill="none" className="stroke-fd-primary" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
        </m.g>

        {/* The limit's name sits in a small pill above the dashed line, over the data. */}
        <g pointerEvents="none">
          <rect
            x={W - pad.right - limitW - 2}
            y={y(35) - 19}
            width={limitW}
            height={15}
            rx={7.5}
            className="fill-fd-card"
            stroke="var(--heat-color)"
            strokeOpacity={0.55}
          />
          <text x={W - pad.right - 2 - limitW / 2} y={y(35) - 8.5} textAnchor="middle" fill="var(--heat-color)" className="text-[9.5px] font-medium">
            {t.limitLabel}
          </text>
        </g>

        {hover !== null ? (
          <g pointerEvents="none">
            <line x1={hx} x2={hx} y1={pad.top} y2={H - pad.bottom} className="stroke-fd-foreground/35" strokeDasharray="3 3" />
            <circle cx={hx} cy={y(data.out[0][hover])} r={3} fill="var(--outdoor-color)" className="stroke-fd-card" strokeWidth={1.5} />
            <circle cx={hx} cy={y(data.without[0][hover])} r={3.75} fill="var(--heat-color)" className="stroke-fd-card" strokeWidth={1.5} />
            <circle cx={hx} cy={y(data.with[0][hover])} r={4} className="fill-fd-primary stroke-fd-card" strokeWidth={1.5} />
          </g>
        ) : null}
      </svg>

      {hover !== null ? (
        <div
          className="pointer-events-none absolute top-1 z-10 w-44 rounded-lg border border-fd-border bg-fd-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur"
          style={flip ? { right: `${100 - leftPct + 2}%` } : { left: `${leftPct + 2}%` }}
          dir={lang === "fa" ? "rtl" : "ltr"}
        >
          <p className="mb-1 font-medium text-fd-foreground">{when(hover)}</p>
          <Row color="var(--heat-color)" label={t.withoutShort} value={isYear ? `${num(data.without[1][hover])} – ${num(data.without[0][hover])}` : num(data.without[0][hover])} />
          <Row color="var(--color-fd-primary)" label={t.withShort} value={isYear ? `${num(data.with[1][hover])} – ${num(data.with[0][hover])}` : num(data.with[0][hover])} />
          <Row color="var(--outdoor-color)" label={t.outdoor} value={isYear ? `${num(data.out[1][hover])} – ${num(data.out[0][hover])}` : num(data.out[0][hover])} />
        </div>
      ) : null}
    </div>
  );
}

function Row({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <p className="flex items-center gap-2 py-0.5">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="text-fd-muted-foreground">{label}</span>
      <span className="ms-auto whitespace-nowrap font-medium tabular-nums text-fd-foreground" dir="ltr">
        {value} °C
      </span>
    </p>
  );
}
