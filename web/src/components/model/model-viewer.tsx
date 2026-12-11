"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";

export type ModelSurface = {
  name: string;
  zone: string;
  kind: string;
  boundary: string;
  points: [number, number, number][];
};

export type ModelData = {
  north_axis_deg: number;
  zones: { name: string; floor_area_m2: number; conditioned: boolean }[];
  surfaces: ModelSurface[];
};

export type ViewerLabels = {
  title: string;
  without: string;
  with: string;
  roof: string;
  drag: string;
  zones: Record<string, string>;
  barrels: string;
  shade: string;
  vent: string;
  north: string;
  area: string;
  conditioned: string;
  free: string;
};

type Vec = [number, number, number];
type Face = { key: string; pts: Vec[]; fill: string; stroke: string; opacity: number; bias: number; title: string; part?: string };

const W = 720;
const H = 420;

/** Water barrels: equivalent units of 200 L, 0.58 m across, by the sunspace's back wall. */
function barrels(sun: ModelSurface[], count: number): Face[] {
  const floor = sun.find((s) => s.kind === "Floor");
  if (!floor) return [];
  const xs = floor.points.map((p) => p[0]);
  const ys = floor.points.map((p) => p[1]);
  const [x0, x1, y1] = [Math.min(...xs), Math.max(...xs), Math.max(...ys)];
  const r = 0.29;
  const h = 0.2 / (Math.PI * r * r);
  const faces: Face[] = [];
  for (let i = 0; i < count; i++) {
    const cx = x0 + ((i + 1) * (x1 - x0)) / (count + 1);
    const cy = y1 - r - 0.08;
    const n = 14;
    const ring = (z: number) =>
      Array.from({ length: n }, (_, k) => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n), z] as Vec);
    const bottom = ring(0);
    const top = ring(h);
    for (let k = 0; k < n; k++) {
      faces.push({
        key: `barrel-${i}-${k}`,
        pts: [bottom[k], bottom[(k + 1) % n], top[(k + 1) % n], top[k]],
        fill: "var(--cool-color)",
        stroke: "color-mix(in oklab, var(--cool-color) 70%, black)",
        opacity: 0.95,
        bias: 0,
        title: "barrels",
        part: "barrels",
      });
    }
    faces.push({ key: `barrel-${i}-top`, pts: top, fill: "color-mix(in oklab, var(--cool-color) 75%, white)", stroke: "color-mix(in oklab, var(--cool-color) 70%, black)", opacity: 0.95, bias: -0.01, title: "barrels", part: "barrels" });
  }
  return faces;
}

/** The outward normal of a planar polygon, from Newell's method. */
function normal(pts: Vec[]): Vec {
  let [x, y, z] = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/**
 * The model drawn in SVG from its OpenStudio surfaces, at build time sizes and
 * in the browser's rotation. Drag to turn it. "With Greenhouse Lab" adds what
 * the measures add: water barrels, a shade outside the fixed glass, and the
 * vent opened.
 */
export function ModelViewer({ model, labels, product = true }: { model: ModelData; labels: ViewerLabels; product?: boolean }) {
  const [yaw, setYaw] = useState(-35);
  const [pitch, setPitch] = useState(28);
  const [withLab, setWithLab] = useState(product);
  const [roof, setRoof] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const touched = useRef(false);

  // A slow turn until the visitor takes over; none under reduced motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (!touched.current) setYaw((y) => y + ((now - last) / 1000) * 6);
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const sunZone = model.zones.find((z) => !z.conditioned)?.name ?? model.zones[0]?.name;

  const faces = useMemo(() => {
    const list: Face[] = [];
    for (const s of model.surfaces) {
      const sub = !["Wall", "Floor", "RoofCeiling"].includes(s.kind);
      if (s.kind === "RoofCeiling" && !roof) continue;
      const glass = sub && s.kind !== "Door";
      const vent = s.kind === "OperableWindow";
      let pts = s.points as Vec[];
      if (vent && withLab) {
        // Hinged at the top, opened outward by 35°.
        const top = Math.max(...pts.map((p) => p[2]));
        const n = normal(pts);
        const a = (35 * Math.PI) / 180;
        pts = pts.map(([x, y, z]) => {
          const d = top - z;
          return [x + n[0] * d * Math.sin(a), y + n[1] * d * Math.sin(a), top - d * Math.cos(a)] as Vec;
        });
      }
      const sun = s.zone === sunZone;
      list.push({
        key: s.name,
        pts,
        fill: glass
          ? vent
            ? "color-mix(in oklab, var(--color-fd-primary) 45%, #bfe6ff)"
            : "#bfe6ff"
          : s.kind === "Floor"
            ? sun
              ? "color-mix(in oklab, var(--color-fd-primary) 18%, #d9d4cc)"
              : "#d9d4cc"
            : "#f4f1ec",
        stroke: vent ? "var(--color-fd-primary)" : glass ? "#6aa9d8" : "#8f8a82",
        opacity: glass ? 0.45 : s.kind === "Floor" ? 1 : 0.92,
        bias: sub ? -0.02 : 0,
        title: `${s.name} · ${labels.zones[s.zone] ?? s.zone}`,
        part: vent ? "vent" : undefined,
      });
      if (withLab && s.kind === "FixedWindow" && sun) {
        // The seasonal exterior shade, 0.15 m outside the glass.
        const n = normal(s.points as Vec[]);
        list.push({
          key: `${s.name}-shade`,
          pts: (s.points as Vec[]).map(([x, y, z]) => [x + n[0] * 0.15, y + n[1] * 0.15, z] as Vec),
          fill: "url(#shade-slats)",
          stroke: "#5d564c",
          opacity: 0.9,
          bias: -0.05,
          title: "shade",
          part: "shade",
        });
      }
    }
    if (withLab) list.push(...barrels(model.surfaces.filter((s) => s.zone === sunZone), 4));
    return list;
  }, [model, withLab, roof, sunZone, labels.zones]);

  // Projection: rotate about the model's centre, then fit to the frame.
  const all = model.surfaces.flatMap((s) => s.points);
  const c: Vec = [0, 1, 2].map((i) => (Math.min(...all.map((p) => p[i])) + Math.max(...all.map((p) => p[i]))) / 2) as Vec;
  const span = Math.max(...[0, 1, 2].map((i) => Math.max(...all.map((p) => p[i])) - Math.min(...all.map((p) => p[i]))));
  const scale = Math.min(W, H) / (span * 1.2);
  const cy = Math.cos((yaw * Math.PI) / 180);
  const sy = Math.sin((yaw * Math.PI) / 180);
  const cp = Math.cos((pitch * Math.PI) / 180);
  const sp = Math.sin((pitch * Math.PI) / 180);
  const project = ([x, y, z]: Vec) => {
    const dx = x - c[0];
    const dy = y - c[1];
    const dz = z - c[2];
    const rx = dx * cy - dy * sy;
    const ry = dx * sy + dy * cy;
    // Looking down at `pitch`: farther and higher points move up the screen;
    // depth grows away from the viewer (farther, lower).
    const sx = rx;
    const sz = dz * cp + ry * sp;
    const depth = ry * cp - dz * sp;
    return { x: W / 2 + sx * scale, y: H / 2 + 10 - sz * scale, depth };
  };
  const drawn = faces
    .map((f) => {
      const p = f.pts.map(project);
      return { f, p, depth: p.reduce((a, q) => a + q.depth, 0) / p.length + f.bias };
    })
    .sort((a, b) => b.depth - a.depth);

  const label = (pt: Vec, text: string, key: string) => {
    const q = project(pt);
    return (
      <g key={key} pointerEvents="none">
        <text x={q.x} y={q.y} textAnchor="middle" className="fill-fd-background stroke-fd-background text-[13px] font-semibold" strokeWidth={4} strokeLinejoin="round">
          {text}
        </text>
        <text x={q.x} y={q.y} textAnchor="middle" className="fill-fd-foreground text-[13px] font-semibold">
          {text}
        </text>
      </g>
    );
  };
  const centroid = (pts: Vec[]): Vec => [0, 1, 2].map((i) => pts.reduce((a, p) => a + p[i], 0) / pts.length) as Vec;
  const floors = model.surfaces.filter((s) => s.kind === "Floor");
  const vent = model.surfaces.find((s) => s.kind === "OperableWindow");
  const sunFloor = floors.find((s) => s.zone === sunZone);
  const north = project([c[0], Math.max(...all.map((p) => p[1])) + 1.2, 0]);
  const south = project([c[0], Math.max(...all.map((p) => p[1])) + 0.2, 0]);

  const onDown = (e: React.PointerEvent) => {
    touched.current = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, yaw, pitch };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setYaw(drag.current.yaw - (e.clientX - drag.current.x) * 0.5);
    setPitch(Math.max(8, Math.min(70, drag.current.pitch + (e.clientY - drag.current.y) * 0.3)));
  };

  const button = (active: boolean) =>
    cn(
      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
      active ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
    );

  return (
    <figure className="not-prose overflow-hidden rounded-2xl border border-fd-border bg-fd-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-fd-border px-3 py-2">
        <span className="text-sm font-medium">{labels.title}</span>
        <div role="radiogroup" className="ms-auto inline-flex rounded-lg bg-fd-muted/70 p-0.5">
          <button type="button" role="radio" aria-checked={!withLab} className={button(!withLab)} onClick={() => setWithLab(false)}>
            {labels.without}
          </button>
          <button type="button" role="radio" aria-checked={withLab} className={button(withLab)} onClick={() => setWithLab(true)}>
            {labels.with}
          </button>
        </div>
        <button type="button" aria-pressed={roof} className={cn(button(roof), "border border-fd-border")} onClick={() => setRoof((r) => !r)}>
          {labels.roof}
        </button>
      </div>
      <div className="relative" dir="ltr">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full cursor-grab touch-none select-none active:cursor-grabbing"
          role="img"
          aria-label={labels.title}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <pattern id="shade-slats" width="6" height="6" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="#6f675c" fillOpacity="0.35" />
              <rect width="6" height="2" fill="#4d473f" fillOpacity="0.85" />
            </pattern>
          </defs>
          <line x1={south.x} y1={south.y} x2={north.x} y2={north.y} className="stroke-fd-muted-foreground" strokeWidth={1.5} markerEnd="" />
          <circle cx={north.x} cy={north.y} r={10} className="fill-fd-background stroke-fd-muted-foreground" />
          <text x={north.x} y={north.y + 4} textAnchor="middle" className="fill-fd-foreground text-[11px] font-semibold">
            {labels.north}
          </text>
          {drawn.map(({ f, p }) => (
            <polygon
              key={f.key}
              points={p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ")}
              fill={f.fill}
              fillOpacity={f.opacity}
              stroke={hover && f.part === hover ? "var(--color-fd-primary)" : f.stroke}
              strokeWidth={hover && f.part === hover ? 2 : 0.8}
              strokeLinejoin="round"
              onPointerEnter={() => setHover(f.part ?? null)}
            >
              <title>{f.part ? labels[f.part as "barrels" | "shade" | "vent"] : f.title}</title>
            </polygon>
          ))}
          {floors.map((f) => label([...centroid(f.points as Vec[]).slice(0, 2), 0.05] as Vec, labels.zones[f.zone] ?? f.zone, `zone-${f.zone}`))}
          {vent ? label(centroid(vent.points as Vec[]), labels.vent, "vent") : null}
          {withLab && sunFloor ? label([centroid(sunFloor.points as Vec[])[0], Math.max(...sunFloor.points.map((p) => p[1])) - 0.4, 1.05], labels.barrels, "barrels") : null}
        </svg>
        <p className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-fd-muted-foreground">{labels.drag}</p>
      </div>
      <figcaption className="grid grid-cols-2 gap-px border-t border-fd-border bg-fd-border text-xs sm:grid-cols-4">
        {model.zones.map((z) => (
          <div key={z.name} className="bg-fd-card px-3 py-2">
            <span className="font-medium text-fd-foreground">{labels.zones[z.name] ?? z.name}</span>
            <span className="block text-fd-muted-foreground" dir="ltr">
              {z.floor_area_m2} m² · {z.conditioned ? labels.conditioned : labels.free}
            </span>
          </div>
        ))}
        <div className="bg-fd-card px-3 py-2 sm:col-span-2">
          <span className="text-fd-muted-foreground">{withLab ? `${labels.barrels} · ${labels.shade} · ${labels.vent}` : labels.area}</span>
        </div>
      </figcaption>
    </figure>
  );
}
