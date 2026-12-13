"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { geoDistance, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { Crosshair, Minus, Plus } from "lucide-react";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import { cn } from "cn";
import type { Dictionary } from "@/lib/dictionary";

/*
 * An interactive globe: d3-geo's orthographic projection drawn in SVG. Drag or
 * swipe to rotate (the surface follows the pointer), wheel / pinch / buttons
 * to zoom, arrow keys and +/- from the keyboard. It starts centred on the
 * selected city, holds still, and flies to a city when one is chosen. The
 * 110 m coastline is
 * always present; the sharper 50 m one loads on the first zoom-in and is drawn
 * once the globe holds still.
 */

export type GlobeCity = {
  key: string;
  name: string;
  lon: number;
  lat: number;
  /** Share of the hours above 35 °C that Greenhouse Lab removes, 0 to 1. */
  cut: number;
  iran: boolean;
};

type View = { lon: number; lat: number; zoom: number };
type Flight = { from: View; to: View; t0: number; dur: number };

const S = 480;
const R0 = 218;
const MIN_ZOOM = 1;
const MAX_ZOOM = 9;
const HOME: View = { lon: 52, lat: 28, zoom: 1 };
const IRAN: View = { lon: 54, lat: 32, zoom: 3.2 };

const toFeature = (topology: unknown, name = "land") => {
  const t = topology as Topology<Record<string, GeometryCollection>>;
  return feature(t, t.objects[name]) as unknown as GeoPermissibleObjects;
};
const LAND_110 = toFeature(land110);
const GRATICULE = geoGraticule10();
const SPHERE: GeoPermissibleObjects = { type: "Sphere" };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

export function Globe({
  cities,
  selected,
  onSelect,
  t,
}: {
  cities: GlobeCity[];
  selected: string;
  onSelect: (key: string) => void;
  t: Dictionary["explorer"];
}) {
  const reduced = useReducedMotion() ?? false;
  const [view, setView] = useState<View>(() => {
    const c = cities.find((x) => x.key === selected);
    return c ? { lon: c.lon, lat: c.lat, zoom: MIN_ZOOM } : HOME;
  });
  const [settled, setSettled] = useState(true);
  const [hover, setHover] = useState<string | null>(null);
  const [land50, setLand50] = useState<GeoPermissibleObjects | null>(null);
  const [grabbing, setGrabbing] = useState(false);

  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const viewRef = useRef<View>(view);
  const raf = useRef(0);
  const last = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const motion = useRef({
    flight: null as Flight | null,
    dragging: false,
    vx: 0,
    vy: 0,
  });
  // The wheel zooms only once the globe was clicked or focused, or with Ctrl/Cmd held; otherwise the page scrolls.
  const wheelOn = useRef(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: false, startX: 0, startY: 0, pinch: 0, zoom0: 1 });

  const commit = useCallback((v: View) => {
    viewRef.current = v;
    setView(v);
    setSettled(false);
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => setSettled(true), 160);
  }, []);

  const loop = useCallback(
    (now: number) => {
      const m = motion.current;
      const dt = Math.min(50, now - last.current);
      last.current = now;
      let v = viewRef.current;
      let active = false;
      if (m.flight) {
        const f = m.flight;
        const k = clamp((now - f.t0) / f.dur, 0, 1);
        const e = ease(k);
        let dl = wrap(f.to.lon - f.from.lon);
        if (dl > 180) dl -= 360;
        const far = clamp(Math.hypot(dl, f.to.lat - f.from.lat) / 80, 0, 1);
        const dip = far * (Math.min(f.from.zoom, f.to.zoom) - MIN_ZOOM + 0.15) * 0.55 * Math.sin(Math.PI * e);
        v = {
          lon: wrap(f.from.lon + dl * e),
          lat: f.from.lat + (f.to.lat - f.from.lat) * e,
          zoom: Math.max(MIN_ZOOM, f.from.zoom + (f.to.zoom - f.from.zoom) * e - dip),
        };
        if (k >= 1) m.flight = null;
        active = true;
      } else if (!m.dragging) {
        if (Math.hypot(m.vx, m.vy) > 0.0005) {
          v = { ...v, lon: wrap(v.lon + m.vx * dt), lat: clamp(v.lat + m.vy * dt, -85, 85) };
          const decay = Math.exp(-dt / 320);
          m.vx *= decay;
          m.vy *= decay;
          active = true;
        }
      }
      commit(v);
      raf.current = active ? requestAnimationFrame(loop) : 0;
    },
    [commit],
  );

  const kick = useCallback(() => {
    if (raf.current) return;
    last.current = performance.now();
    raf.current = requestAnimationFrame(loop);
  }, [loop]);

  const flyTo = useCallback(
    (to: View) => {
      const m = motion.current;
      m.vx = m.vy = 0;
      const from = viewRef.current;
      if (reduced) {
        m.flight = null;
        commit(to);
        return;
      }
      const dist = Math.hypot(wrap(to.lon - from.lon), to.lat - from.lat);
      m.flight = { from, to, t0: performance.now(), dur: clamp(600 + dist * 9, 700, 1700) };
      kick();
    },
    [commit, kick, reduced],
  );

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      clearTimeout(settleTimer.current);
    },
    [],
  );

  // Fly to a city when one is chosen, from the globe or the select.
  const prev = useRef(selected);
  useEffect(() => {
    if (prev.current === selected) return;
    prev.current = selected;
    const c = cities.find((x) => x.key === selected);
    if (c) flyTo({ lon: c.lon, lat: c.lat, zoom: c.iran ? 3.2 : 2.2 });
  }, [selected, cities, flyTo]);

  // The sharper coastline, fetched once the first zoom-in asks for it.
  useEffect(() => {
    if (view.zoom < 1.6 || land50) return;
    let live = true;
    import("world-atlas/land-50m.json").then((mod) => live && setLand50(toFeature(mod.default ?? mod)));
    return () => {
      live = false;
    };
  }, [view.zoom, land50]);

  const zoomBy = useCallback(
    (factor: number) => {
      const v = viewRef.current;
      const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (reduced) commit({ ...v, zoom });
      else flyTo({ ...v, zoom });
    },
    [commit, flyTo, reduced],
  );

  // Wheel zoom. It only takes the wheel while there is zoom left to give.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!wheelOn.current && !e.ctrlKey && !e.metaKey) return;
      const v = viewRef.current;
      const zoom = clamp(v.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), MIN_ZOOM, MAX_ZOOM);
      if (zoom === v.zoom) return;
      e.preventDefault();
      motion.current.flight = null;
      commit({ ...v, zoom });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [commit]);

  const unitsPerPx = () => S / (svg.current?.getBoundingClientRect().width || S);

  const onPointerDown = (e: React.PointerEvent) => {
    wheelOn.current = true;
    const m = motion.current;
    m.flight = null;
    m.vx = m.vy = 0;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pointers.current.size === 1) {
      g.moved = false;
      g.startX = e.clientX;
      g.startY = e.clientY;
      m.dragging = true;
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      g.pinch = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      g.zoom0 = viewRef.current.zoom;
      svg.current?.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const m = motion.current;
    const g = gesture.current;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      commit({ ...viewRef.current, zoom: clamp(g.zoom0 * (d / g.pinch), MIN_ZOOM, MAX_ZOOM) });
      return;
    }
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 5) return;
      g.moved = true;
      svg.current?.setPointerCapture(e.pointerId);
      setGrabbing(true);
    }
    // One pixel of drag moves the surface by one pixel at the centre.
    const v = viewRef.current;
    const perPx = ((180 / Math.PI) / (R0 * v.zoom)) * unitsPerPx();
    const next = { ...v, lon: wrap(v.lon - dx * perPx), lat: clamp(v.lat + dy * perPx, -85, 85) };
    m.vx = m.vx * 0.5 + ((-dx * perPx) / 16) * 0.5;
    m.vy = m.vy * 0.5 + ((dy * perPx) / 16) * 0.5;
    commit(next);
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const m = motion.current;
    if (pointers.current.size === 0) {
      m.dragging = false;
      setGrabbing(false);
      if (reduced || !gesture.current.moved) m.vx = m.vy = 0;
      kick();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const v = viewRef.current;
    const step = 14 / v.zoom;
    let next: View | null = null;
    switch (e.key) {
      case "ArrowLeft": next = { ...v, lon: wrap(v.lon - step) }; break;
      case "ArrowRight": next = { ...v, lon: wrap(v.lon + step) }; break;
      case "ArrowUp": next = { ...v, lat: clamp(v.lat + step, -85, 85) }; break;
      case "ArrowDown": next = { ...v, lat: clamp(v.lat - step, -85, 85) }; break;
      case "+": case "=": zoomBy(1.4); e.preventDefault(); return;
      case "-": case "_": zoomBy(1 / 1.4); e.preventDefault(); return;
      case "Home": flyTo(HOME); e.preventDefault(); return;
      default: return;
    }
    e.preventDefault();
    motion.current.flight = null;
    commit(next);
  };

  const proj = useMemo(
    () => geoOrthographic().translate([S / 2, S / 2]).scale(R0 * view.zoom).rotate([-view.lon, -view.lat]).clipAngle(90).precision(0.5),
    [view.lon, view.lat, view.zoom],
  );
  const path = useMemo(() => geoPath(proj), [proj]);
  const landD = useMemo(
    () => path(settled && view.zoom >= 1.6 && land50 ? land50 : LAND_110) ?? "",
    [path, settled, view.zoom, land50],
  );
  const sphereD = useMemo(() => path(SPHERE) ?? "", [path]);
  const gratD = useMemo(() => path(GRATICULE) ?? "", [path]);

  const r = R0 * view.zoom;
  const showAll = view.zoom >= 2.6;
  const dots = cities
    .map((c) => {
      const dist = geoDistance([c.lon, c.lat], [view.lon, view.lat]);
      const p = proj([c.lon, c.lat]);
      if (!p || dist > Math.PI / 2 - 0.03 || p[0] < -20 || p[0] > S + 20 || p[1] < -20 || p[1] > S + 20) return null;
      // Rounded so the server and the browser print identical coordinates.
      return { c, x: Math.round(p[0] * 100) / 100, y: Math.round(p[1] * 100) / 100, fade: clamp((Math.PI / 2 - dist) / 0.3, 0.25, 1) };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .sort((a, b) => Number(a.c.key === selected) - Number(b.c.key === selected));

  // Labels: the selected city always wins, then the hovered one, then the rest
  // in alphabetical order. A label that would overlap one already placed is hidden.
  const shownLabels = new Set<string>();
  {
    const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
    const order = dots
      .filter(({ c }) => c.key === selected || hover === c.key || showAll)
      .sort(
        (a, b) =>
          Number(b.c.key === selected) - Number(a.c.key === selected) ||
          Number(hover === b.c.key) - Number(hover === a.c.key) ||
          a.c.name.localeCompare(b.c.name),
      );
    for (const { c, x, y } of order) {
      const rad = c.key === selected ? 6 : 4.5;
      const w = c.name.length * 6.6 + 4;
      const left = x > S * 0.62;
      const x0 = left ? x - (rad + 8) - w : x + rad + 8;
      const bb = { x0: x0 - 2, x1: x0 + w + 2, y0: y - 9, y1: y + 9 };
      if (placed.some((o) => bb.x0 < o.x1 && bb.x1 > o.x0 && bb.y0 < o.y1 && bb.y1 > o.y0)) continue;
      placed.push(bb);
      shownLabels.add(c.key);
    }
  }

  const cutColor = (cut: number) =>
    `color-mix(in oklab, var(--color-fd-primary) ${Math.round(28 + cut * 72)}%, var(--outdoor-color))`;

  const chip = (active: boolean) =>
    cn(
      "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors outline-none sm:py-1 focus-visible:ring-2 focus-visible:ring-fd-primary/50",
      active ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
    );
  const ctl =
    "grid size-9 place-items-center bg-fd-card/85 text-fd-foreground backdrop-blur transition-colors outline-none hover:bg-fd-accent focus-visible:ring-2 focus-visible:ring-fd-primary/50 disabled:opacity-40 disabled:hover:bg-fd-card/85 sm:size-8";
  const isHome = view.zoom < 1.15;

  return (
    <div
      ref={box}
      dir="ltr"
      role="group"
      tabIndex={0}
      aria-label={`${t.pick}. ${t.mapHint}`}
      onKeyDown={onKeyDown}
      onFocus={() => (wheelOn.current = true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) wheelOn.current = false;
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") wheelOn.current = false;
      }}
      className="relative mx-auto aspect-square w-full max-w-[34rem] overflow-hidden rounded-xl border border-fd-border bg-[radial-gradient(circle_at_50%_40%,var(--color-fd-card),var(--color-fd-muted))] outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/50"
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${S} ${S}`}
        className={cn("absolute inset-0 size-full touch-pan-y select-none", grabbing ? "cursor-grabbing" : "cursor-grab")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <defs>
          <radialGradient id="gl-ocean" cx="38%" cy="32%" r="85%">
            <stop offset="0%" style={{ stopColor: "color-mix(in oklab, var(--color-fd-primary) 9%, var(--color-fd-card))" }} />
            <stop offset="100%" style={{ stopColor: "color-mix(in oklab, var(--color-fd-primary) 16%, var(--color-fd-muted))" }} />
          </radialGradient>
          <radialGradient id="gl-glow" cx="50%" cy="50%" r="50%">
            <stop offset="86%" style={{ stopColor: "var(--color-fd-primary)", stopOpacity: 0.28 }} />
            <stop offset="93%" style={{ stopColor: "var(--color-fd-primary)", stopOpacity: 0.1 }} />
            <stop offset="100%" style={{ stopColor: "var(--color-fd-primary)", stopOpacity: 0 }} />
          </radialGradient>
          <radialGradient id="gl-shade" cx="50%" cy="50%" r="50%">
            <stop offset="70%" style={{ stopColor: "var(--color-fd-foreground)", stopOpacity: 0 }} />
            <stop offset="100%" style={{ stopColor: "var(--color-fd-foreground)", stopOpacity: 0.16 }} />
          </radialGradient>
        </defs>

        <circle cx={S / 2} cy={S / 2} r={r * 1.16} fill="url(#gl-glow)" pointerEvents="none" />
        <path d={sphereD} fill="url(#gl-ocean)" className="stroke-fd-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <path d={gratD} fill="none" className="stroke-fd-foreground/10" strokeWidth={0.6} vectorEffect="non-scaling-stroke" pointerEvents="none" />
        <path
          d={landD}
          className="fill-fd-muted-foreground/25 stroke-fd-muted-foreground/45"
          strokeWidth={0.6}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
        <circle cx={S / 2} cy={S / 2} r={r} fill="url(#gl-shade)" pointerEvents="none" />

        {dots.map(({ c, x, y, fade }) => {
          const active = c.key === selected;
          const labelled = shownLabels.has(c.key);
          const left = x > S * 0.62;
          const rad = active ? 6 : 4.5;
          return (
            <g
              key={c.key}
              role="button"
              tabIndex={0}
              aria-label={c.name}
              aria-pressed={active}
              onClick={() => onSelect(c.key)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelect(c.key);
                }
              }}
              onPointerEnter={() => setHover(c.key)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(c.key)}
              onBlur={() => setHover(null)}
              opacity={fade}
              className="group cursor-pointer outline-none"
            >
              <circle cx={x} cy={y} r={15} fill="transparent" />
              {active ? (
                <circle cx={x} cy={y} r={rad + 7} className="fill-fd-primary/25 motion-safe:animate-ping [transform-box:fill-box] [transform-origin:center]" pointerEvents="none" />
              ) : null}
              <circle cx={x} cy={y} r={rad + 5} fill="none" className="stroke-fd-foreground opacity-0 group-focus-visible:opacity-100" strokeWidth={1.5} strokeDasharray="3 2" pointerEvents="none" />
              {active ? <circle cx={x} cy={y} r={rad + 3.5} fill="none" className="stroke-fd-primary" strokeWidth={1.5} pointerEvents="none" /> : null}
              <circle cx={x} cy={y} r={rad} style={{ fill: cutColor(c.cut) }} className="stroke-fd-card" strokeWidth={1.5} />
              {labelled ? (
                <text
                  x={x + (left ? -(rad + 8) : rad + 8)}
                  y={y + 4}
                  textAnchor={left ? "end" : "start"}
                  className={cn(
                    "pointer-events-none stroke-fd-card text-[11.5px] [paint-order:stroke]",
                    active ? "fill-fd-foreground font-semibold" : "fill-fd-muted-foreground font-medium",
                  )}
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                >
                  {c.name}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      {/* Region shortcuts */}
      <div role="group" aria-label={t.region} className="absolute start-2 top-2 inline-flex rounded-lg border border-fd-border bg-fd-card/85 p-0.5 backdrop-blur">
        <button type="button" onClick={() => flyTo(HOME)} aria-pressed={isHome} className={chip(isHome)}>
          {t.world}
        </button>
        <button type="button" onClick={() => flyTo(IRAN)} aria-pressed={!isHome && view.zoom >= 2.4 && Math.abs(wrap(view.lon - IRAN.lon)) < 14} className={chip(!isHome && view.zoom >= 2.4 && Math.abs(wrap(view.lon - IRAN.lon)) < 14)}>
          {t.iran}
        </button>
      </div>

      {/* Zoom and recentre */}
      <div className="absolute end-2 top-2 flex flex-col overflow-hidden rounded-lg border border-fd-border divide-y divide-fd-border">
        <button type="button" className={ctl} onClick={() => zoomBy(1.5)} disabled={view.zoom >= MAX_ZOOM - 0.01} aria-label={t.zoomIn}>
          <Plus aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
        <button type="button" className={ctl} onClick={() => zoomBy(1 / 1.5)} disabled={view.zoom <= MIN_ZOOM + 0.01} aria-label={t.zoomOut}>
          <Minus aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className={ctl}
          aria-label={t.recenter}
          onClick={() => {
            const c = cities.find((x) => x.key === selected);
            if (c) flyTo({ lon: c.lon, lat: c.lat, zoom: Math.max(viewRef.current.zoom, c.iran ? 3.2 : 2.2) });
          }}
        >
          <Crosshair aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Dot colour key */}
      <div className="pointer-events-none absolute bottom-2 start-2 flex items-center gap-2 rounded-md border border-fd-border bg-fd-card/85 px-2 py-1 text-[10.5px] text-fd-muted-foreground backdrop-blur">
        <span className="hidden sm:inline">{t.legendCut}</span>
        <span>{t.legendLow}</span>
        <span
          aria-hidden
          className="h-1.5 w-12 rounded-full"
          style={{ background: `linear-gradient(to right, ${cutColor(0)}, ${cutColor(1)})` }}
        />
        <span>{t.legendHigh}</span>
      </div>
    </div>
  );
}
