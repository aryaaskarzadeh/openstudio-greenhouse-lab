"use client";

import { Minus, Plus, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { NumbersPanel, PartSwitches, ProfileSwitch } from "./model-panel";
import { allOn, fmtNum, LAB, NONE, same, sceneProfile, type PartKey } from "./model-scenarios";
import type { HoverInfo, ModelData, PartId, PartsState, ProfileId, SceneHandle, ScenarioData, Season, ViewerLabels } from "./model-types";
import { barrelSlots, transferPlan } from "./model-xfer";

export type { ModelData, ModelSurface, ViewerLabels, PartId, ScenarioData, ScenarioLabels } from "./model-types";

type Vec = [number, number, number];
type Face = { key: string; pts: Vec[]; style: React.CSSProperties; opacity: number; bias: number };

const W = 720;
const H = 420;
const mix = (pct: number, a: string, b: string) => `color-mix(in oklab, ${a} ${pct}%, ${b})`;
const FG = "var(--color-fd-foreground)";
const CARD = "var(--color-fd-card)";
const PRIMARY = "var(--color-fd-primary)";
const COOL = "var(--cool-color)";

/** The outward normal of a planar polygon, from Newell's method. */
function normal(pts: Vec[]): Vec {
  let [x, y, z] = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i] as Vec, pts[(i + 1) % pts.length] as Vec];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/**
 * A static, lightweight drawing of the model (SVG, painter's algorithm) from the
 * south-east. It fills the frame until the 3D chunk has loaded, and stays as the
 * fallback when WebGL is not available.
 */
function Placeholder({ model, parts, roof, season, barrels }: { model: ModelData; parts: PartsState; roof: boolean; season: Season; barrels: { count: number; diameterM: number; liters: number } }) {
  const sunZone = model.zones.find((z) => !z.conditioned)?.name ?? model.zones[0]?.name;
  const faces = useMemo(() => {
    const list: Face[] = [];
    for (const s of model.surfaces) {
      const sub = !["Wall", "Floor", "RoofCeiling"].includes(s.kind);
      if (s.kind === "RoofCeiling" && !roof) continue;
      const glass = sub && !s.kind.includes("Door");
      const vent = s.kind === "OperableWindow";
      const sun = s.zone === sunZone;
      list.push({
        key: s.name,
        pts: s.points,
        style: {
          fill: glass
            ? mix(vent ? 35 : 14, PRIMARY, "#9fd3ea")
            : s.kind === "Floor"
              ? sun
                ? mix(18, PRIMARY, mix(10, FG, CARD))
                : mix(10, FG, CARD)
              : mix(5, FG, CARD),
          stroke: mix(vent ? 90 : 32, vent ? PRIMARY : FG, "transparent"),
        },
        opacity: glass ? 0.55 : 1,
        bias: sub ? -0.02 : 0,
      });
      if (parts.shade && s.kind === "FixedWindow" && sun) {
        const n = normal(s.points);
        // The fabric is down in summer only; in winter just the cassette at the head shows.
        if (season === "summer")
          list.push({
            key: `${s.name}-shade`,
            pts: s.points.map(([x, y, z]) => [x + n[0] * 0.2, y + n[1] * 0.2, z] as Vec),
            style: { fill: "url(#ph-screen)", stroke: mix(40, FG, "transparent") },
            opacity: 0.95,
            bias: -0.05,
          });
        const zTop = Math.max(...s.points.map((p) => p[2]));
        const head = s.points.filter((p) => Math.abs(p[2] - zTop) < 1e-6);
        if (head.length >= 2) {
          const [h0, h1] = head as [Vec, Vec];
          const up = (p: Vec, dz: number) => [p[0] + n[0] * 0.2, p[1] + n[1] * 0.2, p[2] + dz] as Vec;
          list.push({
            key: `${s.name}-cassette`,
            pts: [up(h0, 0), up(h1, 0), up(h1, 0.13), up(h0, 0.13)],
            style: { fill: mix(70, FG, "transparent"), stroke: mix(50, FG, "transparent") },
            opacity: 1,
            bias: -0.06,
          });
        }
      }
    }
    const plan = parts.exchange ? transferPlan(model) : null;
    if (plan) {
      for (const [i, q] of plan.openings.entries()) {
        const [a0, a1] = [q.a - plan.ow / 2, q.a + plan.ow / 2];
        const [z0, z1] = [q.zc - plan.oh / 2, q.zc + plan.oh / 2];
        list.push({
          key: `xfer-${i}`,
          pts: [plan.at(a0, z0, 0.02), plan.at(a0, z1, 0.02), plan.at(a1, z1, 0.02), plan.at(a1, z0, 0.02)],
          style: { fill: mix(78, FG, "transparent"), stroke: mix(50, FG, "transparent") },
          opacity: 0.9,
          bias: -0.08,
        });
      }
    }
    if (parts.barrels) {
      const floor = model.surfaces.find((s) => s.kind === "Floor" && s.zone === sunZone);
      if (floor) {
        const xs = floor.points.map((p) => p[0]);
        const ys = floor.points.map((p) => p[1]);
        const [x0, x1, y1] = [Math.min(...xs), Math.max(...xs), Math.max(...ys)];
        const r = barrels.diameterM / 2;
        const h = barrels.liters / 1000 / (Math.PI * r * r);
        const slots = barrelSlots(x0, x1, y1, barrels.count, barrels.diameterM, transferPlan(model));
        for (const [i, [cx, cy]] of slots.entries()) {
          const n = 12;
          const ring = (z: number) => Array.from({ length: n }, (_, k) => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n), z] as Vec);
          const [bot, top] = [ring(0), ring(h)];
          for (let k = 0; k < n; k++)
            list.push({ key: `b${i}-${k}`, pts: [bot[k] as Vec, bot[(k + 1) % n] as Vec, top[(k + 1) % n] as Vec, top[k] as Vec], style: { fill: mix(80, COOL, "white"), stroke: "none" }, opacity: 0.95, bias: 0 });
          list.push({ key: `b${i}-t`, pts: top, style: { fill: mix(55, COOL, "white"), stroke: mix(60, COOL, "black") }, opacity: 1, bias: -0.01 });
        }
      }
    }
    return list;
  }, [model, parts, roof, sunZone, season, barrels]);

  const all = model.surfaces.flatMap((s) => s.points);
  const range = (i: number) => [Math.min(...all.map((p) => p[i] as number)), Math.max(...all.map((p) => p[i] as number))] as const;
  const c = [0, 1, 2].map((i) => (range(i)[0] + range(i)[1]) / 2) as Vec;
  const span = Math.max(...[0, 1, 2].map((i) => range(i)[1] - range(i)[0]));
  const scale = Math.min(W, H) / (span * 1.25);
  const [yaw, pitch] = [(-42 * Math.PI) / 180, (25 * Math.PI) / 180];
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const project = ([x, y, z]: Vec) => {
    const [dx, dy, dz] = [x - c[0], y - c[1], z - c[2]];
    const [rx, ry] = [dx * cy - dy * sy, dx * sy + dy * cy];
    return { x: W / 2 + rx * scale, y: H / 2 + 10 - (dz * cp + ry * sp) * scale, depth: ry * cp - dz * sp };
  };
  const drawn = faces
    .map((f) => {
      const p = f.pts.map(project);
      return { f, p, depth: p.reduce((a, q) => a + q.depth, 0) / p.length + f.bias };
    })
    .sort((a, b) => b.depth - a.depth);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <defs>
        <pattern id="ph-screen" width="3" height="3" patternUnits="userSpaceOnUse">
          <rect width="3" height="3" style={{ fill: mix(78, "#4a4743", "transparent") }} />
          <rect width="1.5" height="1.5" style={{ fill: mix(40, "#000", "transparent") }} />
          <rect x="1.5" y="1.5" width="1.5" height="1.5" style={{ fill: mix(40, "#000", "transparent") }} />
        </pattern>
      </defs>
      <ellipse cx={W / 2} cy={H / 2 + 70} rx={W * 0.4} ry={H * 0.2} style={{ fill: mix(7, FG, "transparent") }} />
      {drawn.map(({ f, p }) => (
        <polygon key={f.key} points={p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ")} style={f.style} fillOpacity={f.opacity} strokeWidth={0.9} strokeLinejoin="round" />
      ))}
    </svg>
  );
}

type Tip = { part: PartId };

/**
 * The model as an interactive 3D figure. A static SVG fills the frame at once;
 * the three.js scene (a separate chunk) loads when the figure nears the
 * viewport, and takes over if WebGL is available. "With Greenhouse Lab" adds
 * what the measures add: barrels rise, an exterior roller screen unrolls over the
 * fixed glass and the vent swings open.
 */
export function ModelViewer({
  model,
  labels,
  product = true,
  exchange = false,
  scenarios,
  optimized,
  compact = false,
}: {
  model: ModelData;
  labels: ViewerLabels;
  product?: boolean;
  exchange?: boolean;
  scenarios?: ScenarioData;
  /** The same combinations at the tuned settings; adds the Optimized preset and the settings switch. */
  optimized?: ScenarioData;
  compact?: boolean;
}) {
  const sc = scenarios && labels.sc ? labels.sc : null;
  const [profile, setProfile] = useState<ProfileId>("tutorial");
  const opt = sc && optimized ? optimized : undefined;
  const active = opt && profile === "optimized" ? opt : scenarios;
  const isOpt = active === opt && !!opt;
  const [withLab, setWithLab] = useState(product);
  const [switches, setSwitches] = useState<PartsState>(product ? LAB : NONE);
  // With scenario data every part has its own switch; without it, one button turns them all on.
  const parts = useMemo<PartsState>(() => (sc ? switches : { barrels: withLab, shade: withLab, vent: withLab, exchange: withLab && exchange }), [sc, switches, withLab, exchange]);
  // The scene builds as many barrels as any profile shows; the profile decides how many stand.
  const barrelMax = useMemo(() => {
    const b = scenarios?.parts.barrels;
    const most = Math.max(b?.count ?? 4, opt?.parts.barrels.count ?? 0);
    return b ? { count: most, diameterM: b.diameter_m, liters: b.liters_each } : { count: 4, diameterM: 0.58, liters: 200 };
  }, [scenarios, opt]);
  const scene = useMemo(() => (active ? sceneProfile(active) : undefined), [active]);
  const barrelSpec = useMemo(() => (scene ? { ...barrelMax, count: scene.barrels } : barrelMax), [barrelMax, scene]);
  const barrelsText = isOpt ? (labels.barrelsOptimized?.label ?? labels.barrels) : labels.barrels;
  const [roof, setRoof] = useState(false);
  const [season, setSeason] = useState<Season>("winter");
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const tipEl = useRef<HTMLDivElement>(null);
  const tipPos = useRef({ x: 0, y: 0 });
  const handle = useRef<SceneHandle | null>(null);
  const latest = useRef({ parts, roof, season, scene, barrelsText });
  latest.current = { parts, roof, season, scene, barrelsText };

  const placeTip = useCallback(() => {
    const el = tipEl.current;
    const host = stage.current;
    if (!el || !host) return;
    const { x, y } = tipPos.current;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const px = Math.min(Math.max(8, x - w / 2), host.clientWidth - w - 8);
    const py = y - h - 14 < 6 ? y + 18 : y - h - 14;
    el.style.transform = `translate3d(${px.toFixed(0)}px, ${py.toFixed(0)}px, 0)`;
  }, []);

  useEffect(() => {
    const host = stage.current;
    const lay = layer.current;
    if (!host || !lay) return;
    let cancelled = false;
    let started = false;
    const start = async () => {
      if (started) return;
      started = true;
      try {
        const probe = document.createElement("canvas");
        const gl = probe.getContext("webgl2") || probe.getContext("webgl");
        if (!gl) throw new Error("no webgl");
        gl.getExtension("WEBGL_lose_context")?.loseContext();
        const { createScene } = await import("./model-scene");
        if (cancelled) return;
        handle.current = createScene({
          host,
          labelLayer: lay,
          model,
          labels,
          parts: latest.current.parts,
          barrels: barrelMax,
          profile: latest.current.scene,
          barrelsLabel: latest.current.barrelsText,
          roof: latest.current.roof,
          season: latest.current.season,
          exchange,
          onContextLost: () => {
            handle.current?.dispose();
            handle.current = null;
            setTip(null);
            setReady(false);
            setFailed(true);
          },
          onHover: (h: HoverInfo | null) => {
            if (!h) {
              setTip(null);
              return;
            }
            tipPos.current = { x: h.x, y: h.y };
            placeTip();
            setTip((t) => (t?.part === h.part ? t : { part: h.part }));
          },
        });
        setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    const io = new IntersectionObserver(
      (en) => {
        if (en.some((e) => e.isIntersecting)) {
          io.disconnect();
          void start();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(host);
    return () => {
      cancelled = true;
      io.disconnect();
      handle.current?.dispose();
      handle.current = null;
      setReady(false);
    };
  }, [model, labels, placeTip, exchange, barrelMax]);

  useEffect(() => handle.current?.setParts(parts), [parts, ready]);
  useEffect(() => {
    if (scene) handle.current?.setProfile(scene, barrelsText);
  }, [scene, barrelsText, ready]);
  useEffect(() => handle.current?.setRoof(roof), [roof, ready]);
  useEffect(() => handle.current?.setSeason(season), [season, ready]);
  useLayoutEffect(() => {
    if (tip) placeTip();
  }, [tip, placeTip]);

  const sunZone = model.zones.find((z) => !z.conditioned)?.name;
  const hasVent = model.surfaces.some((s) => s.kind === "OperableWindow");
  const hasGlass = model.surfaces.some((s) => s.kind.includes("Window") && s.kind !== "OperableWindow");
  const hasShade = model.surfaces.some((s) => s.kind === "FixedWindow" && s.zone === sunZone);
  const hasTransfer = useMemo(() => exchange && transferPlan(model) !== null, [model, exchange]);
  const chips = ([hasGlass ? "glass" : null, hasVent ? "vent" : null, parts.barrels ? "barrels" : null, parts.shade && hasShade ? "shade" : null, parts.exchange && hasTransfer ? "transfer" : null, "sun"] as (PartId | null)[]).filter(Boolean) as PartId[];

  // Chips and zone cells drive the same highlight and tooltip as hovering the 3D parts.
  const show = (part: PartId) => {
    const a = handle.current?.anchorOf(part);
    handle.current?.setHighlight(part);
    if (a) {
      tipPos.current = a;
      setTip({ part });
      requestAnimationFrame(placeTip);
    }
  };
  const hide = () => {
    handle.current?.setHighlight(null);
    setTip(null);
  };
  const hoverProps = (part: PartId) => ({
    onPointerEnter: () => show(part),
    onPointerLeave: hide,
    onFocus: () => show(part),
    onBlur: hide,
  });

  const tipText = (() => {
    if (!tip) return null;
    if (tip.part.startsWith("zone:")) {
      const name = tip.part.slice(5);
      const z = model.zones.find((q) => q.name === name);
      return { name: labels.zones[name] ?? name, desc: z ? `${fmtNum(z.floor_area_m2, 0, labels.dir === "rtl")} m² · ${z.conditioned ? labels.conditioned : labels.free}` : "" };
    }
    if (tip.part === "sun") return season === "summer" ? labels.parts.sunSummer : labels.parts.sun;
    if (tip.part === "barrels" && isOpt && labels.barrelsOptimized) return { name: labels.parts.barrels.name, desc: labels.barrelsOptimized.desc };
    if (tip.part === "shade" && isOpt && labels.shadeOptimized) return { name: labels.parts.shade.name, desc: labels.shadeOptimized.desc };
    if (tip.part === "vent" && isOpt && labels.ventOptimized) return { name: labels.parts.vent.name, desc: labels.ventOptimized.desc };
    return labels.parts[tip.part as keyof ViewerLabels["parts"]] ?? null;
  })();

  const caption = !withLab ? labels.captions.drawn : season === "summer" ? labels.captions.summer : hasTransfer ? labels.captions.winterExchange : labels.captions.winter;
  const isDrawn = same(parts, NONE);
  const isLab = same(parts, LAB) && !isOpt;
  const isBest = isOpt && same(parts, allOn(exchange));
  const toggle = (k: PartKey) => setSwitches((p) => ({ ...p, [k]: !p[k] }));
  const ventName = labels.parts.vent.name;

  const seg = (active: boolean) =>
    cn(
      "rounded-md px-2.5 py-2 text-xs font-medium transition-colors sm:py-1",
      active ? "bg-fd-background text-fd-foreground shadow-xs" : "text-fd-muted-foreground hover:text-fd-foreground",
    );
  const iconBtn =
    "grid size-10 place-items-center rounded-lg border border-fd-border bg-fd-card/85 text-fd-muted-foreground shadow-xs backdrop-blur-sm transition-colors hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-primary sm:size-8";

  const stageEl = (
    <div
      ref={stage}
      dir="ltr"
      tabIndex={ready ? 0 : -1}
      role="group"
      aria-roledescription="3D model"
      aria-label={`${labels.title}. ${labels.hint}`}
      className={cn(
        "relative w-full touch-pan-y overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-fd-primary/60 focus-visible:ring-inset",
        sc ? "h-[clamp(300px,50cqw,360px)] @[960px]:h-[clamp(300px,54vh,520px)]" : "h-[clamp(320px,56vw,540px)]",
      )}
    >
      <div className={cn("absolute inset-0 transition-opacity duration-500", ready ? "opacity-0" : "opacity-100")}>
        <Placeholder model={model} parts={parts} roof={roof} season={season} barrels={barrelSpec} />
      </div>
      <div ref={layer} dir={labels.dir} className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />
      {tip && tipText ? (
        <div
          ref={tipEl}
          dir={labels.dir}
          role="status"
          className="pointer-events-none absolute left-0 top-0 z-20 max-w-[15rem] rounded-xl border border-fd-border bg-fd-popover/95 px-3 py-2 text-fd-popover-foreground shadow-lg backdrop-blur"
        >
          <span className="block text-xs font-semibold">{tipText.name}</span>
          {tipText.desc ? <span className="mt-0.5 block text-[11px] leading-snug text-fd-muted-foreground">{tipText.desc}</span> : null}
        </div>
      ) : null}
      <p className="pointer-events-none absolute bottom-2 left-3 z-10 max-w-[calc(100%-9rem)] text-[11px] leading-snug text-fd-muted-foreground" dir={labels.dir}>
        {failed ? labels.unavailable : labels.hint}
      </p>
      {ready ? (
        <div className="absolute bottom-2 end-2 z-20 flex gap-1.5" dir="ltr">
          <button type="button" className={iconBtn} aria-label={labels.zoomOut} onClick={() => handle.current?.zoomBy(1.25)}>
            <Minus className="size-4" />
          </button>
          <button type="button" className={iconBtn} aria-label={labels.zoomIn} onClick={() => handle.current?.zoomBy(0.8)}>
            <Plus className="size-4" />
          </button>
          <button type="button" className={iconBtn} aria-label={labels.reset} onClick={() => handle.current?.reset()}>
            <RotateCcw className="size-4" />
          </button>
        </div>
      ) : null}
    </div>
  );

  const chipCls =
    "rounded-full border border-fd-border bg-fd-background px-2.5 py-1 text-[11px] font-medium text-fd-muted-foreground transition-colors hover:border-fd-primary/50 hover:text-fd-foreground focus-visible:border-fd-primary focus-visible:text-fd-foreground focus-visible:outline-none sm:px-2 sm:py-0.5";
  const chipEls = chips.map((p) => (
    <button key={p} type="button" className={chipCls} {...hoverProps(p)}>
      {(p === "sun" && season === "summer" ? labels.parts.sunSummer : labels.parts[p as keyof ViewerLabels["parts"]]).name}
    </button>
  ));

  const header = (
    <div className={cn("flex flex-wrap items-center border-b border-fd-border px-3 py-2", sc ? "gap-x-3 gap-y-1.5" : "gap-2")}>
      <span className="text-sm font-medium">{labels.title}</span>
      <div role="radiogroup" aria-label={labels.title} className={cn("inline-flex max-w-full flex-wrap rounded-lg bg-fd-muted/70 p-0.5", !sc && "ms-auto")}>
        <button type="button" role="radio" aria-checked={sc ? isDrawn : !withLab} className={seg(sc ? isDrawn : !withLab)} onClick={() => (sc ? setSwitches(NONE) : setWithLab(false))}>
          {labels.without}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={sc ? isLab : withLab}
          className={seg(sc ? isLab : withLab)}
          onClick={() => {
            if (!sc) return setWithLab(true);
            setProfile("tutorial");
            setSwitches(LAB);
          }}
        >
          {labels.with}
        </button>
        {opt && sc ? (
          <button
            type="button"
            role="radio"
            aria-checked={isBest}
            className={seg(isBest)}
            onClick={() => {
              setProfile("optimized");
              setSwitches(allOn(exchange));
            }}
          >
            {sc.presets.optimized}
          </button>
        ) : null}
      </div>
      {sc && !isDrawn && !isLab && !isBest ? <span className="text-xs text-fd-muted-foreground">{sc.presets.custom}</span> : null}
      {sc && opt && !compact ? <ProfileSwitch profile={profile} onChange={setProfile} labels={sc} /> : null}
      <div className={cn("flex flex-wrap items-center gap-2", sc && "ms-auto")}>
        <div role="radiogroup" aria-label={labels.season.label} className="inline-flex rounded-lg bg-fd-muted/70 p-0.5">
          <button type="button" role="radio" aria-checked={season === "winter"} className={seg(season === "winter")} onClick={() => setSeason("winter")}>
            {labels.season.winter}
          </button>
          <button type="button" role="radio" aria-checked={season === "summer"} className={seg(season === "summer")} onClick={() => setSeason("summer")}>
            {labels.season.summer}
          </button>
        </div>
        <button type="button" aria-pressed={roof} className={cn(seg(roof), "border border-fd-border")} onClick={() => setRoof((r) => !r)}>
          {labels.roof}
        </button>
      </div>
    </div>
  );

  if (sc && scenarios) {
    return (
      <figure className="not-prose @container overflow-hidden rounded-2xl border border-fd-border bg-fd-card" aria-label={labels.figure} dir={labels.dir}>
        {header}
        <div className="flex flex-col @[960px]:grid @[960px]:grid-cols-[58fr_42fr]">
          <div className="contents @[960px]:flex @[960px]:min-w-0 @[960px]:flex-col">
            <div className="order-1">
              <PartSwitches parts={parts} onToggle={toggle} labels={sc} exchange={exchange} />
            </div>
            <div className="order-2 border-t border-fd-border">{stageEl}</div>
            <div className="order-4 flex flex-wrap items-center gap-1 border-t border-fd-border px-3 py-2 text-[11px] @[960px]:order-3 @[960px]:mt-auto">
              {ready ? chipEls : null}
              {model.zones.map((z) => (
                <span
                  key={z.name}
                  tabIndex={ready ? 0 : undefined}
                  className="rounded-md px-1.5 py-0.5 text-fd-muted-foreground outline-none focus-visible:bg-fd-muted/60"
                  {...(ready ? hoverProps(`zone:${z.name}`) : {})}
                >
                  <span className="font-medium text-fd-foreground">{labels.zones[z.name] ?? z.name}</span> <bdi dir="ltr">{fmtNum(z.floor_area_m2, 0, labels.dir === "rtl")} m²</bdi>
                </span>
              ))}
            </div>
          </div>
          <NumbersPanel data={active ?? scenarios} tutorial={isOpt ? scenarios : undefined} model={model} parts={parts} season={season} labels={sc} exchange={exchange} ventName={ventName} compact={compact} />
        </div>
      </figure>
    );
  }

  return (
    <figure className="not-prose overflow-hidden rounded-2xl border border-fd-border bg-fd-card" aria-label={labels.figure} dir={labels.dir}>
      {header}
      {stageEl}
      <figcaption className="border-t border-fd-border text-xs">
        {ready ? <div className="flex flex-wrap gap-1.5 border-b border-fd-border px-3 py-2">{chipEls}</div> : null}
        <div className="grid grid-cols-2 gap-px bg-fd-border sm:grid-cols-4">
          {model.zones.map((z) => (
            <div key={z.name} tabIndex={ready ? 0 : undefined} className="bg-fd-card px-3 py-2 outline-none focus-visible:bg-fd-muted/60" {...(ready ? hoverProps(`zone:${z.name}`) : {})}>
              <span className="font-medium text-fd-foreground">{labels.zones[z.name] ?? z.name}</span>
              <span className="block text-fd-muted-foreground" dir="ltr">
                {fmtNum(z.floor_area_m2, 0, labels.dir === "rtl")} m² · {z.conditioned ? labels.conditioned : labels.free}
              </span>
            </div>
          ))}
        </div>
        {caption ? (
          <p className="border-t border-fd-border px-3 py-2 leading-relaxed text-fd-muted-foreground" aria-live="polite">
            {caption}
          </p>
        ) : null}
      </figcaption>
    </figure>
  );
}
