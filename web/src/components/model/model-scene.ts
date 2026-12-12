/**
 * The WebGL scene of the model viewer. Loaded lazily (dynamic import) the first
 * time the figure scrolls into view. Model coordinates are metres, z up and +y
 * north; three.js is y up, so a model point (x, y, z) is drawn at (x, z, -y):
 * north is -Z, east is +X and south (the glazed side) is +Z. That mapping is a
 * proper rotation, so polygon winding and outward normals carry over unchanged.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { HoverInfo, ModelData, ModelSurface, PartId, PartsState, SceneHandle, SceneProfile, Season, ViewerLabels } from "./model-types";
import { barrelSlots, surfaceKey, transferPlan } from "./model-xfer";

type V = THREE.Vector3;
const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

const to3 = (p: [number, number, number]): V => new V3(p[0], p[2], -p[1]);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const fmt = (n: number) => (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1));

/** Outward normal of a planar polygon (Newell's method). */
function newell(p: V[]): V {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i] as V;
    const b = p[(i + 1) % p.length] as V;
    x += (a.y - b.y) * (a.z + b.z);
    y += (a.z - b.z) * (a.x + b.x);
    z += (a.x - b.x) * (a.y + b.y);
  }
  return new V3(x, y, z).normalize();
}

function centroid(p: V[]): V {
  return p.reduce((a, q) => a.add(q), new V3()).multiplyScalar(1 / p.length);
}

/**
 * A right-handed frame (u, v, n) for a planar part with outward normal n: v is "up" in the part's
 * plane (the world up direction projected onto it; for a nearly horizontal part a fixed fallback axis,
 * pointing north), and u = v x n runs along the part. Unlike cross(UP, n), it never degenerates.
 */
const FALLBACK_V = new V3(0, 0, -1);
function frameOf(n: V) {
  const v = UP.clone().addScaledVector(n, -UP.dot(n));
  if (v.lengthSq() < 1e-4) v.copy(FALLBACK_V).addScaledVector(n, -FALLBACK_V.dot(n));
  v.normalize();
  const u = new V3().crossVectors(v, n).normalize();
  return { u, v, b: new THREE.Matrix4().makeBasis(u, v, n) };
}

/** A planar polygon, optionally with holes, as a flat-shaded geometry in 3D. */
function planar(pts: V[], holes: V[][] = []) {
  const n = newell(pts);
  const p0 = pts[0] as V;
  const u = (pts[1] as V).clone().sub(p0).normalize();
  const v = new V3().crossVectors(n, u);
  const to2 = (p: V) => {
    const d = p.clone().sub(p0);
    return new THREE.Vector2(d.dot(u), d.dot(v));
  };
  const shape = new THREE.Shape(pts.map(to2));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(to2)));
  const geo = new THREE.ShapeGeometry(shape);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    pos.setXYZ(i, p0.x + u.x * x + v.x * y, p0.y + u.y * x + v.y * y, p0.z + u.z * x + v.z * y);
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
  return { geo, n, to2 };
}

function inPoly(pt: THREE.Vector2, poly: THREE.Vector2[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as THREE.Vector2;
    const b = poly[j] as THREE.Vector2;
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

let probeCtx: CanvasRenderingContext2D | null = null;
/** Resolves any CSS colour expression (var(), color-mix(), oklch()) to a three.js colour. */
function cssColor(host: HTMLElement, expr: string, fallback: string): THREE.Color {
  const out = new THREE.Color(fallback);
  try {
    const probe = document.createElement("span");
    probe.style.display = "none";
    probe.style.color = expr;
    if (!probe.style.color) return out;
    host.appendChild(probe);
    const computed = getComputedStyle(probe).color;
    host.removeChild(probe);
    if (!probeCtx) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      probeCtx = c.getContext("2d", { willReadFrequently: true });
    }
    if (!probeCtx) return out;
    probeCtx.clearRect(0, 0, 1, 1);
    probeCtx.fillStyle = "#000";
    probeCtx.fillStyle = computed;
    probeCtx.fillRect(0, 0, 1, 1);
    const d = probeCtx.getImageData(0, 0, 1, 1).data;
    return out.setRGB((d[0] ?? 0) / 255, (d[1] ?? 0) / 255, (d[2] ?? 0) / 255, THREE.SRGBColorSpace);
  } catch {
    return out;
  }
}

type Palette = ReturnType<typeof makePalette>;
function makePalette(host: HTMLElement, dark: boolean) {
  const c = (hex: string) => new THREE.Color(hex);
  const primary = cssColor(host, "var(--color-fd-primary)", "#2f8f5b");
  const cool = cssColor(host, "var(--cool-color)", "#3b82c4");
  const fg = cssColor(host, "var(--color-fd-foreground)", dark ? "#eeeeee" : "#222222");
  const plinth = cssColor(host, "color-mix(in oklab, var(--color-fd-foreground) 6%, var(--color-fd-card))", dark ? "#1f2123" : "#efeeea");
  return {
    dark,
    primary,
    cool,
    fg,
    plinth,
    wall: c(dark ? "#bcc0c6" : "#f3f0ea"),
    floor: c(dark ? "#6c7077" : "#d7d2c7"),
    floorSun: c(dark ? "#6c7077" : "#d7d2c7").lerp(primary, dark ? 0.3 : 0.2),
    roof: c(dark ? "#a2a6ad" : "#e6e2d9"),
    line: c(dark ? "#101215" : "#2c2b28"),
    lineAlpha: dark ? 0.75 : 0.5,
    glass: c(dark ? "#8cc7e0" : "#a8d8ec").lerp(primary, 0.08),
    glassAlpha: dark ? 0.34 : 0.3,
    frame: c(dark ? "#14161a" : "#3a3e43"),
    alum: c(dark ? "#9ea4ac" : "#7d838a"),
    xferFrame: c(dark ? "#4a4f56" : "#5a5f66"),
    louvre: c(dark ? "#a8adb4" : "#8d9298"),
    warm: c("#ff8a3d"),
    door: c(dark ? "#8b9097" : "#b9a98f"),
    screen: c(dark ? "#6b6760" : "#4a4743"),
    cassette: c(dark ? "#8a867e" : "#57534d"),
    rail: c(dark ? "#86827b" : "#4f4c48"),
    hem: c(dark ? "#d2d2d0" : "#b4b6b8"),
    wood: c(dark ? "#9a7b57" : "#a98660"),
    soil: c(dark ? "#4a3a2c" : "#4d3b2b"),
    barrel: cool.clone().lerp(c("#ffffff"), 0.35),
    water: cool.clone(),
    sun: c("#ffb938"),
    sunLight: c(dark ? "#ffeed2" : "#fff1d8"),
    sky: c(dark ? "#c9d6ea" : "#ffffff"),
    ground: c(dark ? "#2a2c30" : "#c9c6bf"),
    shadowOpacity: dark ? 0.42 : 0.24,
    sunI: dark ? 2.0 : 2.3,
    hemiI: dark ? 0.85 : 1.15,
    envI: dark ? 0.28 : 0.38,
  };
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const halo = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    halo.addColorStop(0, "rgba(255,200,90,0.85)");
    halo.addColorStop(0.35, "rgba(255,190,70,0.28)");
    halo.addColorStop(1, "rgba(255,190,70,0)");
    g.fillStyle = halo;
    g.fillRect(0, 0, 128, 128);
    const core = g.createRadialGradient(64, 64, 0, 64, 64, 17);
    core.addColorStop(0, "#fffbe8");
    core.addColorStop(0.7, "#ffd25e");
    core.addColorStop(1, "#ffb938");
    g.fillStyle = core;
    g.beginPath();
    g.arc(64, 64, 17, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Seeded pseudo-random numbers, so the plants look the same on every load. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A plain-weave solar-screen fabric: 8 x 8 threads per tile, tinted by the material colour. */
const WEAVE_TILE_M = 0.04;
function weaveTexture(maxAniso: number) {
  const N = 64;
  const P = 8;
  const c = document.createElement("canvas");
  c.width = N;
  c.height = N;
  const g = c.getContext("2d");
  if (g) {
    const rnd = rng(7);
    g.fillStyle = "#9c9c9c";
    g.fillRect(0, 0, N, N);
    for (let iy = 0; iy < N / P; iy++) {
      for (let ix = 0; ix < N / P; ix++) {
        const horizontalOver = (ix + iy) % 2 === 0;
        const x = ix * P;
        const y = iy * P;
        const grad = horizontalOver ? g.createLinearGradient(x, y, x, y + P) : g.createLinearGradient(x, y, x + P, y);
        const lo = 196 + Math.floor(rnd() * 14);
        const hi = 244 + Math.floor(rnd() * 11);
        grad.addColorStop(0, `rgb(${lo},${lo},${lo})`);
        grad.addColorStop(0.5, `rgb(${hi},${hi},${hi})`);
        grad.addColorStop(1, `rgb(${lo},${lo},${lo})`);
        g.fillStyle = grad;
        if (horizontalOver) g.fillRect(x, y + 1, P, P - 2);
        else g.fillRect(x + 1, y, P - 2, P);
      }
    }
    const img = g.getImageData(0, 0, N, N);
    for (let i = 0; i < img.data.length; i += 4) {
      const d = (rnd() - 0.5) * 14;
      img.data[i] = Math.min(255, Math.max(0, (img.data[i] ?? 0) + d));
      img.data[i + 1] = Math.min(255, Math.max(0, (img.data[i + 1] ?? 0) + d));
      img.data[i + 2] = Math.min(255, Math.max(0, (img.data[i + 2] ?? 0) + d));
    }
    g.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = maxAniso;
  return t;
}

function tileTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "rgba(0,0,0,0.13)";
    g.lineWidth = 2;
    g.strokeRect(1, 1, 126, 126);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function plinthTexture(color: THREE.Color) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    const hex = color.getHex();
    const [r, gg, b] = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, `rgba(${r},${gg},${b},1)`);
    grad.addColorStop(0.72, `rgba(${r},${gg},${b},0.92)`);
    grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Lbl = {
  el: HTMLElement;
  anchor: () => V;
  normal?: V;
  /** Shown only while this part is switched on. */
  part?: keyof PartsState;
  /** Shown only in this season. */
  season?: Season;
  occlude: boolean;
  alpha: number;
  /** Keep the label this many pixels inside the top edge of the canvas. */
  keepTop?: number;
  /** Collision priority: 0 (zone names) beats 1 (part tags) beats 2 (dimensions, sun, compass). */
  prio: number;
  /** Cached size in px, measured once (and again on resize or when the text changes). */
  w: number;
  h: number;
  /** Per-frame scratch: wanted opacity, screen position, and the vertical nudge (target and shown). */
  want: number;
  sx: number;
  sy: number;
  dyT: number;
  dy: number;
};

type Opts = {
  host: HTMLElement;
  labelLayer: HTMLElement;
  model: ModelData;
  labels: ViewerLabels;
  parts: PartsState;
  /** The water barrels to draw: `count` is the most any profile shows (default 4 x 200 L, 0.58 m across). */
  barrels?: { count: number; diameterM: number; liters: number };
  /** The settings profile to start with (default: the tutorial's). */
  profile?: SceneProfile;
  /** The barrels' label text for that profile (default: labels.barrels). */
  barrelsLabel?: string;
  roof: boolean;
  season: Season;
  /** Draw the optional winter exchange (transfer openings and air loops). */
  exchange?: boolean;
  onHover: (h: HoverInfo | null) => void;
  /** The GPU dropped the WebGL context; the caller should fall back to the drawing. */
  onContextLost?: () => void;
};

const LABEL_BASE =
  "absolute left-0 top-0 whitespace-nowrap will-change-transform transition-none select-none pointer-events-none";
const LABEL_ZONE = `${LABEL_BASE} rounded-full border border-fd-border bg-fd-card/85 px-2.5 py-0.5 text-[11px] font-medium text-fd-foreground shadow-sm backdrop-blur-sm`;
const LABEL_TAG = `${LABEL_BASE} rounded-full border border-fd-primary/40 bg-fd-card/90 px-2.5 py-0.5 text-[11px] font-medium text-fd-foreground shadow-sm backdrop-blur-sm`;
const LABEL_DIM = `${LABEL_BASE} rounded px-1 text-[10px] tabular-nums text-fd-muted-foreground bg-fd-card/60`;

export function createScene(o: Opts): SceneHandle {
  const { host, labelLayer, model, labels } = o;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const rtl = labels.dir === "rtl";

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab;outline:none";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envTarget = pmrem.fromScene(envScene, 0.04);
  scene.environment = envTarget.texture;
  envScene.traverse((ob) => {
    const m = ob as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) for (const x of mat) x.dispose();
    else mat?.dispose();
  });
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
  const raycaster = new THREE.Raycaster();

  // ---- palette and shared materials -------------------------------------------------------
  const dark = () => document.documentElement.classList.contains("dark");
  let pal: Palette = makePalette(host, dark());

  const lineMat = new THREE.LineBasicMaterial({ transparent: true, toneMapped: false });
  const roofLineMat = new THREE.LineBasicMaterial({ transparent: true, toneMapped: false });
  const tile = tileTexture();
  const poly = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 } as const;
  const glassMat = new THREE.MeshPhysicalMaterial({ transparent: true, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const ventMat = new THREE.MeshPhysicalMaterial({ transparent: true, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const frameMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 });
  // Roof glazing: its own glass and aluminium, so that they fade with the Roof toggle like the roof itself.
  const skyGlassMat = new THREE.MeshPhysicalMaterial({ transparent: true, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const alumMat = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.45, transparent: true });
  const gutterMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide, transparent: true });
  const ventFrameMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 });
  const xferFrameMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
  const louvreMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide });
  const doorMat = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, ...poly });
  const weave = weaveTexture(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const screenMat = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.9, metalness: 0, transparent: true, opacity: 0.86, depthWrite: false, side: THREE.DoubleSide });
  const cassetteMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35 });
  const railMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3 });
  const hemMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.7 });
  const woodMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const soilMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const plantMat = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
  const shellMat = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.38, roughness: 0.15, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2 });
  const ribMat = new THREE.MeshStandardMaterial({ roughness: 0.35 });
  const waterMat = new THREE.MeshPhysicalMaterial({ roughness: 0.12, transparent: true, opacity: 0.92, envMapIntensity: 1 });
  const zoneMats = new Map<string, { wall: THREE.MeshStandardMaterial; floor: THREE.MeshStandardMaterial; roof: THREE.MeshStandardMaterial; sun: boolean }>();
  const mk = (extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide, ...poly, ...extra });

  const sunZone = model.zones.find((z) => !z.conditioned)?.name ?? model.zones[0]?.name ?? "";
  for (const z of model.zones) {
    zoneMats.set(z.name, { wall: mk(), floor: mk({ map: tile, roughness: 0.85 }), roof: mk(), sun: z.name === sunZone });
  }
  const zm = (zone: string) => {
    let m = zoneMats.get(zone);
    if (!m) {
      m = { wall: mk(), floor: mk({ map: tile }), roof: mk(), sun: false };
      zoneMats.set(zone, m);
    }
    return m;
  };

  // ---- building -----------------------------------------------------------------------------
  const world = new THREE.Group();
  scene.add(world);
  const roofGroup = new THREE.Group();
  const labGroup = new THREE.Group();
  world.add(roofGroup, labGroup);
  const pickables: THREE.Object3D[] = [];
  const occluders: THREE.Object3D[] = [];
  const tag = (ob: THREE.Object3D, part: PartId, occlude = false) => {
    ob.userData.part = part;
    pickables.push(ob);
    if (occlude) {
      ob.userData.occlude = true;
      occluders.push(ob);
    }
  };

  const all = model.surfaces.flatMap((s) => s.points);
  const mm = (i: number) => [Math.min(...all.map((p) => p[i] as number)), Math.max(...all.map((p) => p[i] as number))] as const;
  const [xmin, xmax] = mm(0);
  const [ymin, ymax] = mm(1);
  const [, zmax] = mm(2);
  const bw = xmax - xmin;
  const bd = ymax - ymin;
  const cx = (xmin + xmax) / 2;
  const cy = (ymin + ymax) / 2;
  const target = new V3(cx, zmax * 0.38, -cy);
  const SLAB = 0.14;

  let wallSolid: THREE.Mesh | null = null;
  let wallHoled: THREE.Mesh | null = null;
  const base: ModelSurface[] = [];
  const subs: ModelSurface[] = [];
  const seen = new Set<string>();
  // The wall the sunspace shares with a conditioned room: it can carry transfer openings.
  const plan = o.exchange ? transferPlan(model) : null;
  for (const s of model.surfaces) {
    if (["Wall", "Floor", "RoofCeiling"].includes(s.kind)) {
      // The same interior wall is exported once per side; draw it once.
      const key = surfaceKey(s);
      if (seen.has(key)) continue;
      seen.add(key);
      base.push(s);
    } else subs.push(s);
  }

  type Win = { s: ModelSurface; pts: V[]; n: V };
  const wins: Win[] = subs.map((s) => {
    const pts = s.points.map(to3);
    return { s, pts, n: newell(pts) };
  });

  const edgeOf = (geo: THREE.BufferGeometry, mat: THREE.LineBasicMaterial, parent: THREE.Object3D) => {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), mat);
    parent.add(l);
    return l;
  };

  // Roof glass (skylights) and their frames live in roofGroup, so they lift and fade with the roof.
  const holesFor = (s: ModelSurface, pts: V[], n: V, to2: (p: V) => THREE.Vector2) => {
    if (s.kind !== "Wall" && s.kind !== "RoofCeiling") return [] as V[][];
    const outline = pts.map(to2);
    return wins
      .filter((w) => w.n.dot(n) > 0.98 && Math.abs(w.pts[0]!.clone().sub(pts[0] as V).dot(n)) < 0.08 && inPoly(to2(centroid(w.pts)), outline))
      .map((w) => w.pts);
  };
  type Eave = { pts: V[]; n: V };
  const slopedRoofs: Eave[] = [];
  for (const s of base) {
    const pts = s.points.map(to3);
    const m = zm(s.zone);
    const roofy = s.kind === "RoofCeiling";
    const flat = pts.every((p) => Math.abs(p.y - (pts[0] as V).y) < 1e-3);
    const first = planar(pts);
    const holes = holesFor(s, pts, first.n, first.to2);
    if (roofy && flat && !holes.length) {
      first.geo.dispose();
      const xs = pts.map((p) => p.x);
      const zs = pts.map((p) => p.z);
      const w = Math.max(...xs) - Math.min(...xs);
      const d = Math.max(...zs) - Math.min(...zs);
      const geo = new THREE.BoxGeometry(w, SLAB, d);
      const mesh = new THREE.Mesh(geo, m.roof);
      mesh.position.set((Math.max(...xs) + Math.min(...xs)) / 2, (pts[0] as V).y + SLAB / 2, (Math.max(...zs) + Math.min(...zs)) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.roof = true;
      tag(mesh, `zone:${s.zone}`, true);
      roofGroup.add(mesh);
      edgeOf(geo, roofLineMat, mesh);
      continue;
    }
    const built = holes.length ? planar(pts, holes) : first;
    if (holes.length) first.geo.dispose();
    const mat = s.kind === "Floor" ? m.floor : roofy ? m.roof : m.wall;
    const mesh = new THREE.Mesh(built.geo, mat);
    mesh.castShadow = s.kind !== "Floor";
    mesh.receiveShadow = true;
    if (roofy) {
      mesh.userData.roof = true;
      roofGroup.add(mesh);
      if (!flat) slopedRoofs.push({ pts, n: built.n });
    } else world.add(mesh);
    tag(mesh, `zone:${s.zone}`, true);
    edgeOf(built.geo, roofy ? roofLineMat : lineMat, mesh);
    if (plan && surfaceKey(s) === surfaceKey(plan.wall)) {
      // The same wall with the transfer openings cut out: swapped in with Greenhouse Lab, so the
      // shared wall is drawn once at any time.
      const cut = plan.openings.map((q) => {
        const [a0, a1] = [q.a - plan.ow / 2, q.a + plan.ow / 2];
        const [z0, z1] = [q.zc - plan.oh / 2, q.zc + plan.oh / 2];
        return [plan.at(a0, z0, 0), plan.at(a0, z1, 0), plan.at(a1, z1, 0), plan.at(a1, z0, 0)].map(to3);
      });
      const holed = planar(pts, [...holes, ...cut]);
      const hm = new THREE.Mesh(holed.geo, mat);
      hm.castShadow = true;
      hm.receiveShadow = true;
      hm.visible = false;
      world.add(hm);
      tag(hm, `zone:${s.zone}`, true);
      edgeOf(holed.geo, lineMat, hm);
      wallSolid = mesh;
      wallHoled = hm;
    }
  }

  // Windows, doors and the operable vent. Each sits in a frame at the top-centre of its opening.
  // Roof glass (skylights) uses the same code with "up" along the slope, and glazing bars.
  const basis = (n: V) => frameOf(n).b;
  type Hinged = { hinge: THREE.Group; n: V; centre: V };
  const vents: Hinged[] = [];
  const anchors = new Map<PartId, V>();
  let firstGlass: Win | null = null;
  const isRoofGlass = (w: Win) => w.n.y > 0.5;
  for (const w of wins) {
    const { u, v, b } = frameOf(w.n);
    const roofPart = isRoofGlass(w);
    const c = centroid(w.pts);
    const topV = Math.max(...w.pts.map((p) => p.clone().sub(c).dot(v)));
    const pivotPos = c.clone().addScaledVector(v, topV);
    const loc = w.pts.map((p) => {
      const d = p.clone().sub(pivotPos);
      return new THREE.Vector2(d.dot(u), d.dot(v));
    });
    const [lx0, lx1] = [Math.min(...loc.map((p) => p.x)), Math.max(...loc.map((p) => p.x))];
    const [ly0, ly1] = [Math.min(...loc.map((p) => p.y)), Math.max(...loc.map((p) => p.y))];
    const isDoor = w.s.kind.includes("Door") && !w.s.kind.includes("Glass");
    const isVent = w.s.kind === "OperableWindow";
    const pivot = new THREE.Group();
    pivot.position.copy(pivotPos);
    pivot.quaternion.setFromRotationMatrix(b);
    const hinge = new THREE.Group();
    pivot.add(hinge);
    (roofPart ? roofGroup : world).add(pivot);

    const shape = new THREE.Shape(loc);
    const paneGeo = new THREE.ShapeGeometry(shape);
    const pane = new THREE.Mesh(paneGeo, isDoor ? doorMat : isVent ? ventMat : roofPart ? skyGlassMat : glassMat);
    pane.renderOrder = 3;
    if (isDoor) {
      pane.castShadow = true;
      pane.receiveShadow = true;
    }
    tag(pane, isVent ? "vent" : "glass", isDoor);
    if (roofPart) pane.userData.roof = true;
    hinge.add(pane);
    // Frame: four slim bars around the opening.
    const t = roofPart ? 0.06 : 0.05;
    const depth = roofPart ? 0.07 : 0.05;
    const fm = isVent ? ventFrameMat : roofPart ? alumMat : frameMat;
    const bar = (x: number, y: number, bw2: number, bh: number, bd = depth, z = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw2, bh, bd), fm);
      m.position.set(x, y, z);
      m.castShadow = true;
      tag(m, isVent ? "vent" : "glass");
      if (roofPart) m.userData.roof = true;
      hinge.add(m);
    };
    const [fw, fh] = [lx1 - lx0, ly1 - ly0];
    bar((lx0 + lx1) / 2, ly1 - t / 2, fw, t);
    bar((lx0 + lx1) / 2, ly0 + t / 2, fw, t);
    bar(lx0 + t / 2, (ly0 + ly1) / 2, t, fh);
    bar(lx1 - t / 2, (ly0 + ly1) / 2, t, fh);
    if (roofPart) {
      // Slim glazing bars run down the slope, a pane about 0.7 m wide between each pair.
      const nBars = Math.max(0, Math.round(fw / 0.7) - 1);
      for (let k = 1; k <= nBars; k++) bar(lx0 + (fw * k) / (nBars + 1), (ly0 + ly1) / 2, 0.035, fh - 2 * t, 0.06, 0.008);
    } else if (!isDoor && !isVent) {
      // Mullions so that no pane is wider than about 1.35 m.
      const nMul = Math.max(0, Math.ceil(fw / 1.35) - 1);
      for (let k = 1; k <= nMul; k++) bar(lx0 + (fw * k) / (nMul + 1), (ly0 + ly1) / 2, 0.04, fh - 2 * t);
      if (!w.s.kind.includes("Door")) {
        // A slim sill ledge that sticks out about 6 cm.
        const sill = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.1, 0.03, 0.085), frameMat);
        sill.position.set((lx0 + lx1) / 2, ly0 - 0.015, 0.0175);
        sill.castShadow = true;
        sill.receiveShadow = true;
        tag(sill, "glass");
        hinge.add(sill);
      }
    }
    if (isVent) {
      vents.push({ hinge, n: w.n, centre: c });
      anchors.set("vent", c.clone().addScaledVector(w.n, 0.1));
    } else if (!isDoor && !roofPart && (!firstGlass || (w.s.zone === sunZone && firstGlass.s.zone !== sunZone))) {
      firstGlass = w;
    }
  }
  if (firstGlass) anchors.set("glass", centroid((firstGlass as Win).pts).addScaledVector((firstGlass as Win).n, 0.1));

  // A sloped roof reads as a greenhouse with a ridge cap along its high edge and a gutter at the eaves.
  for (const r of slopedRoofs) {
    const { u, v, b } = frameOf(r.n);
    const ys = r.pts.map((p) => p.y);
    const [yLo, yHi] = [Math.min(...ys), Math.max(...ys)];
    const edge = (y: number) => r.pts.filter((p) => Math.abs(p.y - y) < 1e-3);
    const hiE = edge(yHi);
    const loE = edge(yLo);
    if (hiE.length >= 2 && loE.length >= 2) {
      const [h0, h1] = [hiE[0] as V, hiE[1] as V];
      const len = h0.distanceTo(h1);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.035, 0.22), alumMat);
      cap.position.copy(h0.clone().add(h1).multiplyScalar(0.5)).addScaledVector(v, -0.08).addScaledVector(r.n, 0.02);
      cap.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, r.n, v.clone().negate()));
      cap.castShadow = true;
      tag(cap, "glass");
      cap.userData.roof = true;
      roofGroup.add(cap);
      // Gutter: a shallow U channel along the low edge, just outside it, open to the sky.
      const [l0, l1] = [loE[0] as V, loE[1] as V];
      const llen = l0.distanceTo(l1);
      const along = l1.clone().sub(l0).normalize();
      const down = new V3(-v.x, 0, -v.z).normalize();
      if (new V3().crossVectors(along, UP).dot(down) < 0) along.negate();
      const g = new THREE.Group();
      g.position.copy(l0.clone().add(l1).multiplyScalar(0.5)).addScaledVector(down, 0.02);
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, UP, down));
      const gb = (w2: number, h2: number, d2: number, x: number, y: number, z: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w2, h2, d2), gutterMat);
        m.position.set(x, y, z);
        m.castShadow = true;
        tag(m, "glass");
        m.userData.roof = true;
        g.add(m);
      };
      gb(llen + 0.1, 0.02, 0.15, 0, -0.1, 0.075);
      gb(llen + 0.1, 0.075, 0.02, 0, -0.0675, 0.15);
      gb(llen + 0.1, 0.055, 0.02, 0, -0.0775, 0.0);
      for (const sx of [-1, 1]) gb(0.02, 0.075, 0.15, (sx * (llen + 0.08)) / 2, -0.0675, 0.075);
      roofGroup.add(g);
    }
  }

  // Exterior roller solar screen over each of the sunspace's fixed windows: a head cassette, two
  // side guide rails, a woven fabric that unrolls from the cassette and a weighted hem bar.
  type Shade = {
    group: THREE.Group;
    cassette: THREE.Group;
    rails: THREE.Mesh[];
    fabric: THREE.Mesh;
    hem: THREE.Mesh;
    uv: THREE.BufferAttribute;
    w: number;
    top: number;
    len: number;
    n: V;
    c: V;
    /** A screen on a wall (not on the roof glass): only these carry the label. */
    vertical: boolean;
  };
  const shades: Shade[] = [];
  const FAB_Z = 0.09;
  // The roof glass gets one too (summer only, like the wall screens): it runs down the slope from a
  // cassette at the ridge.
  for (const w of wins.filter((q) => (q.s.kind === "FixedWindow" || q.s.kind === "Skylight") && q.s.zone === sunZone)) {
    const { u, v, b } = frameOf(w.n);
    const roofPart = isRoofGlass(w);
    const c = centroid(w.pts);
    const ws = w.pts.map((p) => p.clone().sub(c).dot(u));
    const W = Math.max(...ws) - Math.min(...ws);
    const hs = w.pts.map((p) => p.clone().sub(c).dot(v));
    const H = Math.max(...hs) - Math.min(...hs);
    const group = new THREE.Group();
    group.position.copy(c);
    group.quaternion.setFromRotationMatrix(b);
    group.visible = false;
    const top = Math.max(...hs);
    const len = H + 0.03;
    const mkPart = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      tag(m, "shade");
      if (roofPart) m.userData.roof = true;
      return m;
    };
    // Head cassette with a lighter end cap on each side.
    const cassette = new THREE.Group();
    cassette.position.set(0, top + 0.06, 0.085);
    const capT = 0.012;
    const box = mkPart(new RoundedBoxGeometry(W + 0.18 - 2 * capT, 0.12, 0.13, 3, 0.03), cassetteMat);
    cassette.add(box);
    for (const sx of [-1, 1]) {
      const cap = mkPart(new RoundedBoxGeometry(capT, 0.124, 0.134, 2, 0.005), hemMat, false);
      cap.position.x = (sx * (W + 0.18 - capT)) / 2;
      cassette.add(cap);
    }
    group.add(cassette);
    // Zip guide rails, from the cassette to just below the sill.
    const railLen = len + 0.04;
    const rails: THREE.Mesh[] = [];
    for (const sx of [-1, 1]) {
      const geo = new THREE.BoxGeometry(0.035, railLen, 0.045);
      geo.translate(0, -railLen / 2, 0);
      const r = mkPart(geo, railMat);
      r.position.set(sx * (W / 2 + 0.02), top, FAB_Z - 0.005);
      group.add(r);
      rails.push(r);
    }
    // Fabric: a unit plane scaled to its unrolled length; its UVs keep the weave undistorted.
    const fabGeo = new THREE.PlaneGeometry(1, 1);
    const fabric = mkPart(fabGeo, screenMat);
    fabric.renderOrder = 5;
    fabric.castShadow = true;
    fabric.position.z = FAB_Z;
    group.add(fabric);
    const hem = mkPart(new THREE.BoxGeometry(W + 0.04, 0.035, 0.03), hemMat);
    hem.position.z = FAB_Z;
    group.add(hem);
    (roofPart ? roofGroup : labGroup).add(group);
    shades.push({ group, cassette, rails, fabric, hem, uv: fabGeo.attributes.uv as THREE.BufferAttribute, w: W + 0.04, top, len, n: w.n, c, vertical: !roofPart });
  }
  // The label sits on the widest wall screen, which is the one facing the camera by default.
  const widest = shades.reduce<Shade | null>((a, q) => (q.vertical && (!a || q.w > a.w) ? q : a), null);
  if (widest) anchors.set("shade", widest.c.clone().addScaledVector(widest.n, FAB_Z + 0.02));

  // Water barrels along the sunspace's back wall (count, size and volume come from the data).
  const barrelSpec = o.barrels ?? { count: 4, diameterM: 0.58, liters: 200 };
  type Barrel = { group: THREE.Group; h: number; present: number };
  const barrels: Barrel[] = [];
  let barrelFloor: { x0: number; x1: number; y1: number; d: number } | null = null;
  const sunFloors = base.filter((s) => s.kind === "Floor" && s.zone === sunZone);
  if (sunFloors.length) {
    const fp = sunFloors.flatMap((s) => s.points);
    const bx0 = Math.min(...fp.map((p) => p[0]));
    const bx1 = Math.max(...fp.map((p) => p[0]));
    const by1 = Math.max(...fp.map((p) => p[1]));
    const r = barrelSpec.diameterM / 2;
    const h = barrelSpec.liters / 1000 / (Math.PI * r * r);
    const nBarrels = Math.max(1, Math.round(barrelSpec.count));
    barrelFloor = { x0: bx0, x1: bx1, y1: by1, d: barrelSpec.diameterM };
    for (let i = 0; i < nBarrels; i++) {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.98, h, 40, 1, true), shellMat);
      shell.position.y = h / 2;
      shell.renderOrder = 4;
      tag(shell, "barrels");
      const water = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, h * 0.88, 40), waterMat);
      water.position.y = (h * 0.88) / 2 + 0.01;
      water.castShadow = true;
      water.receiveShadow = true;
      tag(water, "barrels", true);
      const base2 = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.02, 40), ribMat);
      base2.position.y = 0.01;
      base2.castShadow = true;
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.97, r * 0.97, 0.025, 40), ribMat);
      lid.position.y = h - 0.0125;
      lid.castShadow = true;
      tag(lid, "barrels");
      const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16), ribMat);
      bung.position.set(r * 0.5, h + 0.015, 0);
      tag(bung, "barrels");
      g.add(shell, water, base2, lid, bung);
      for (const f of [0, 0.5, 1]) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(r * 1.004, 0.011, 8, 56), ribMat);
        rib.rotation.x = Math.PI / 2;
        rib.position.y = 0.02 + f * (h - 0.04);
        tag(rib, "barrels");
        g.add(rib);
      }
      g.visible = false;
      labGroup.add(g);
      barrels.push({ group: g, h, present: 0 });
    }
    anchors.set("barrels", new V3((bx0 + bx1) / 2, h + 0.3, -(by1 - r - 0.1)));
  }

  // The settings profile: how many barrels stand, how far the vent swings and how strong the exchange is.
  const profile: SceneProfile = { ...(o.profile ?? { barrels: barrelSpec.count, ventFraction: 0.25, ventWinter: 0, flow: 0.15 }) };
  /** Stand the first n barrels where the layout puts them (two rows from five up). */
  const layoutBarrels = () => {
    if (!barrelFloor) return;
    const slots = barrelSlots(barrelFloor.x0, barrelFloor.x1, barrelFloor.y1, Math.min(profile.barrels, barrels.length), barrelFloor.d, plan);
    for (let i = 0; i < slots.length && i < barrels.length; i++) {
      const sl = slots[i] as [number, number];
      (barrels[i] as Barrel).group.position.x = sl[0];
      (barrels[i] as Barrel).group.position.z = -sl[1];
    }
  };
  layoutBarrels();
  for (const [i, b] of barrels.entries()) b.present = i < profile.barrels ? 1 : 0;
  let barrelsLabel: { el: HTMLElement } | null = null;

  // Low raised planters along the inside of the south glass, so the sunspace reads as a greenhouse.
  const instanced: THREE.InstancedMesh[] = [];
  if (sunFloors.length) {
    const fp = sunFloors.flatMap((s) => s.points);
    const px0 = Math.min(...fp.map((p) => p[0]));
    const px1 = Math.max(...fp.map((p) => p[0]));
    const py0 = Math.min(...fp.map((p) => p[1]));
    const py1 = Math.max(...fp.map((p) => p[1]));
    if (py1 - py0 >= 1.2 && px1 - px0 >= 2) {
      const rand = rng(20240611);
      const D = 0.35;
      const Hh = 0.38;
      const count = px1 - px0 >= 5 ? 3 : 2;
      const slot = (px1 - px0) / count;
      const L = Math.min(2.2, slot - 0.5);
      const leafGeo = new THREE.IcosahedronGeometry(0.1, 0);
      const shootGeo = new THREE.ConeGeometry(0.05, 0.3, 5);
      shootGeo.translate(0, 0.15, 0);
      const greens = [new THREE.Color("#4f9a4b"), new THREE.Color("#6fb35a"), new THREE.Color("#3c7f45")];
      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const pcx = px0 + slot * (i + 0.5);
        const pcz = -(py0 + 0.1 + D / 2);
        const body = new THREE.Mesh(new THREE.BoxGeometry(L, Hh, D), woodMat);
        body.position.set(pcx, Hh / 2, pcz);
        body.castShadow = true;
        body.receiveShadow = true;
        const soil = new THREE.Mesh(new THREE.BoxGeometry(L - 0.06, 0.02, D - 0.06), soilMat);
        soil.position.set(pcx, Hh - 0.01, pcz);
        soil.receiveShadow = true;
        const nLeaf = Math.round(L * 9);
        const nShoot = Math.round(L * 7);
        const leaves = new THREE.InstancedMesh(leafGeo, plantMat, nLeaf);
        const shoots = new THREE.InstancedMesh(shootGeo, plantMat, nShoot);
        for (let k = 0; k < nLeaf; k++) {
          const sc = 0.65 + rand() * 0.75;
          dummy.position.set(pcx + (rand() - 0.5) * (L - 0.2), Hh + 0.07 + rand() * 0.2, pcz + (rand() - 0.5) * (D - 0.14));
          dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
          dummy.scale.set(sc, sc * (0.8 + rand() * 0.4), sc);
          dummy.updateMatrix();
          leaves.setMatrixAt(k, dummy.matrix);
          leaves.setColorAt(k, greens[Math.floor(rand() * greens.length)] as THREE.Color);
        }
        for (let k = 0; k < nShoot; k++) {
          const sc = 0.55 + rand() * 0.95;
          dummy.position.set(pcx + (rand() - 0.5) * (L - 0.2), Hh, pcz + (rand() - 0.5) * (D - 0.14));
          dummy.rotation.set((rand() - 0.5) * 0.35, rand() * 6, (rand() - 0.5) * 0.35);
          dummy.scale.set(sc, sc * 1.1, sc);
          dummy.updateMatrix();
          shoots.setMatrixAt(k, dummy.matrix);
          shoots.setColorAt(k, greens[Math.floor(rand() * greens.length)] as THREE.Color);
        }
        for (const im of [leaves, shoots]) {
          im.castShadow = true;
          im.receiveShadow = true;
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          instanced.push(im);
        }
        world.add(body, soil, leaves, shoots);
      }
    }
  }

  // Transfer openings in the shared wall (With mode): a slim frame and louvre flaps in each hole.
  type Louvre = { pivot: THREE.Group; sign: number };
  const louvres: Louvre[] = [];
  const xfer = new THREE.Group();
  xfer.visible = false;
  labGroup.add(xfer);
  if (plan) {
    const toSunV = new V3(plan.toSun[0], 0, -plan.toSun[1]);
    const q = new THREE.Quaternion().setFromRotationMatrix(basis(toSunV));
    const FT = 0.03;
    const FD = 0.1;
    const nSlat = 4;
    const band = plan.oh / nSlat;
    for (const op of plan.openings) {
      const g = new THREE.Group();
      g.position.copy(to3(plan.at(op.a, op.zc, 0)));
      g.quaternion.copy(q);
      const bar = (x: number, y: number, w: number, h: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, FD), xferFrameMat);
        m.position.set(x, y, 0);
        tag(m, "transfer");
        g.add(m);
      };
      bar(0, plan.oh / 2 + FT / 2, plan.ow + 2 * FT, FT);
      bar(0, -plan.oh / 2 - FT / 2, plan.ow + 2 * FT, FT);
      bar(-plan.ow / 2 - FT / 2, 0, FT, plan.oh);
      bar(plan.ow / 2 + FT / 2, 0, FT, plan.oh);
      for (let k = 0; k < nSlat; k++) {
        const pivot = new THREE.Group();
        pivot.position.y = -plan.oh / 2 + band * (k + 0.5);
        const slat = new THREE.Mesh(new THREE.BoxGeometry(plan.ow - 0.004, band * 1.14, 0.01), louvreMat);
        tag(slat, "transfer");
        pivot.add(slat);
        g.add(pivot);
        // High openings tilt their flaps one way, low openings the other.
        louvres.push({ pivot, sign: op.kind === "high" ? 1 : -1 });
      }
      xfer.add(g);
    }
    const hi = plan.openings.find((o2) => o2.kind === "high" && o2.a > 0) ?? plan.openings[0];
    if (hi) anchors.set("transfer", to3(plan.at(hi.a, hi.zc, 0.12)));
  }

  // Airflow arrows (With mode): each path is a curve with a few chevrons running along it.
  type Flow = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial };
  /** `calm` is how many chevrons show at the tutorial's flow; the rest (winter paths only) join at the stronger one. */
  type FlowPath = { curve: THREE.CatmullRomCurve3; flows: Flow[]; kind: Season; cool: boolean; speed: number; calm: number };
  const DENSE_FLOW = 0.3;
  const paths: FlowPath[] = [];
  const flowGroup = new THREE.Group();
  flowGroup.visible = false;
  labGroup.add(flowGroup);
  // One flat chevron per arrow; each frame it turns about its path tangent to face the camera.
  const chevGeo = new THREE.ShapeGeometry(
    new THREE.Shape([
      new THREE.Vector2(0.1, 0),
      new THREE.Vector2(-0.04, 0.12),
      new THREE.Vector2(-0.11, 0.12),
      new THREE.Vector2(0.03, 0),
      new THREE.Vector2(-0.11, -0.12),
      new THREE.Vector2(-0.04, -0.12),
    ]),
  );
  const addPath = (pts: V[], kind: Season, cool: boolean, n: number, scale: number, speed = 0.2) => {
    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const fl: Flow[] = [];
    const total = kind === "winter" ? Math.round(n * 1.5) : n;
    for (let i = 0; i < total; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: cool ? pal.cool : 0xff8a3d, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(chevGeo, mat);
      mesh.scale.setScalar(scale);
      mesh.renderOrder = 7;
      flowGroup.add(mesh);
      fl.push({ mesh, mat });
    }
    paths.push({ curve, flows: fl, kind, cool, speed, calm: n });
  };
  if (plan) {
    // Winter loop through each pair: warm air up the glass and through the high opening, along the
    // ceiling, then cooler air down the room and back through the low opening to the floor.
    const P = (a: number, z: number, d: number) => to3(plan.at(a, z, d));
    const hiZ = plan.openings.find((o2) => o2.kind === "high")?.zc ?? plan.zHi - 0.4;
    const loZ = plan.openings.find((o2) => o2.kind === "low")?.zc ?? plan.zLo + 0.25;
    const dS = plan.depthSun;
    const dR = Math.min(plan.depthRoom, 3);
    const mid = (plan.zLo + plan.zHi) / 2;
    for (const a of [...new Set(plan.openings.map((o2) => o2.a))]) {
      const aw = a - 0.2;
      const ac = a + 0.2;
      addPath(
        [P(aw, plan.zLo + 0.9, dS * 0.85), P(aw, mid + 0.2, dS * 0.62), P(aw, hiZ - 0.1, 0.55), P(aw, hiZ, 0), P(aw, hiZ + 0.02, -0.7), P(aw, hiZ + 0.05, -1.5), P(aw, hiZ, -dR * 0.8)],
        "winter",
        false,
        7,
        1.25,
        0.11,
      );
      addPath(
        [P(ac, hiZ - 0.1, -dR * 0.8), P(ac, mid, -dR * 0.7), P(ac, loZ + 0.5, -1.2), P(ac, loZ, -0.45), P(ac, loZ, 0), P(ac, loZ, 0.5), P(ac, loZ, Math.min(dS * 0.5, 1.4))],
        "winter",
        true,
        7,
        1.25,
        0.11,
      );
    }
  }
  // Summer: single-sided ventilation at the vent. Warm air leaves at the top, cooler air comes in at the bottom.
  const vent0 = vents[0];
  if (vent0) {
    const ventPts = wins.filter((q) => q.s.kind === "OperableWindow").flatMap((q) => q.pts);
    const vTop = Math.max(...ventPts.map((p) => p.y));
    const vBot = Math.min(...ventPts.map((p) => p.y));
    const vu = new V3().setFromMatrixColumn(basis(vent0.n), 0);
    const vn = vent0.n;
    const at = (lat: number, y: number, out: number) => vent0.centre.clone().addScaledVector(vn, out).addScaledVector(vu, lat).setY(y);
    for (const lat of [-0.5, 0.5]) {
      addPath([at(lat, vTop - 0.45, -0.9), at(lat, vTop - 0.3, -0.2), at(lat, vTop - 0.15, 0.5), at(lat, vTop + 0.05, 1.2), at(lat, vTop + 0.35, 1.9)], "summer", false, 4, 1.5);
      addPath([at(lat * 0.8, vBot + 0.9, 1.9), at(lat * 0.8, vBot + 0.5, 1.1), at(lat * 0.8, vBot + 0.28, 0.4), at(lat * 0.8, vBot + 0.28, -0.4), at(lat * 0.8, vBot + 0.35, -1.0)], "summer", true, 3, 1.5);
    }
  }

  for (const z of model.zones) {
    const f = base.find((s) => s.kind === "Floor" && s.zone === z.name);
    if (f) anchors.set(`zone:${z.name}` as PartId, centroid(f.points.map(to3)));
  }

  // ---- ground, grid, compass, dimensions, sun --------------------------------------------------
  const G = Math.max(bw, bd) / 2 + 3.2;
  const plinthMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  const plinth = new THREE.Mesh(new THREE.CircleGeometry(G + 2.2, 96), plinthMat);
  plinth.rotation.x = -Math.PI / 2;
  plinth.position.set(cx, -0.006, -cy);
  plinth.renderOrder = 0;
  scene.add(plinth);

  const shadowMat = new THREE.ShadowMaterial({ transparent: true, depthWrite: false });
  const shadowPlane = new THREE.Mesh(new THREE.CircleGeometry(G + 2.2, 64), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(cx, -0.002, -cy);
  shadowPlane.receiveShadow = true;
  shadowPlane.renderOrder = 1;
  scene.add(shadowPlane);

  const gridMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false });
  const gridPts: number[] = [];
  const gx0 = Math.round(cx);
  const gy0 = Math.round(cy);
  for (let k = -Math.ceil(G); k <= Math.ceil(G); k++) {
    const half = Math.sqrt(Math.max(0, G * G - k * k));
    if (half <= 0.2) continue;
    gridPts.push(gx0 + k, 0, -(cy - half), gx0 + k, 0, -(cy + half));
    gridPts.push(cx - half, 0, -(gy0 + k), cx + half, 0, -(gy0 + k));
  }
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute("position", new THREE.Float32BufferAttribute(gridPts, 3));
  const grid = new THREE.LineSegments(gridGeo, gridMat);
  grid.position.y = 0.002;
  grid.renderOrder = 2;
  scene.add(grid);

  // Dimension lines on the ground, south and west of the building.
  const dimMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.7, toneMapped: false, depthWrite: false });
  const dimPts: number[] = [];
  const seg = (a: [number, number], b: [number, number]) => dimPts.push(a[0], 0.01, -a[1], b[0], 0.01, -b[1]);
  const off = 1.0;
  seg([xmin, ymin - off], [xmax, ymin - off]);
  seg([xmin, ymin - off - 0.18], [xmin, ymin - off + 0.18]);
  seg([xmax, ymin - off - 0.18], [xmax, ymin - off + 0.18]);
  seg([xmin - off, ymin], [xmin - off, ymax]);
  seg([xmin - off - 0.18, ymin], [xmin - off + 0.18, ymin]);
  seg([xmin - off - 0.18, ymax], [xmin - off + 0.18, ymax]);
  const dimGeo = new THREE.BufferGeometry();
  dimGeo.setAttribute("position", new THREE.Float32BufferAttribute(dimPts, 3));
  const dims = new THREE.LineSegments(dimGeo, dimMat);
  dims.renderOrder = 2;
  scene.add(dims);

  // North arrow on the ground (building +y is at azimuth north_axis_deg).
  const compass = new THREE.Group();
  const compassPos = new V3(xmax + 2.5, 0.012, -(ymax - 0.9));
  compass.position.copy(compassPos);
  compass.rotation.y = THREE.MathUtils.degToRad(model.north_axis_deg || 0);
  const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.7, 64), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  const arrowShape = new THREE.Shape([new THREE.Vector2(0, 0.95), new THREE.Vector2(-0.2, 0.08), new THREE.Vector2(0, 0.2), new THREE.Vector2(0.2, 0.08)]);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), arrowMat);
  arrow.rotation.x = -Math.PI / 2;
  arrow.position.y = 0.004;
  arrow.renderOrder = 3;
  compass.add(ring, arrow);
  scene.add(compass);
  const northTip = new V3(0, 0, -1.3).applyAxisAngle(UP, compass.rotation.y).add(compassPos);

  // The sun over Rasht (latitude 37 degrees north). The light and the glyph use the true noon
  // elevation, about 30 degrees on 21 December and 76 degrees on 21 June, due south. Two dashed
  // sun-path arcs, computed from the solar declination, are drawn on a sky dome around the building
  // (the dome is a little closer overhead, so that the high summer sun stays in frame); the glyph sits
  // at the noon point of the active arc and slides along the dome when the season changes.
  const LAT = THREE.MathUtils.degToRad(37);
  const DECL = { winter: THREE.MathUtils.degToRad(-23.4), summer: THREE.MathUtils.degToRad(23.4) };
  const sunDir = new V3();
  const sunPos = new V3();
  const tmpRight = new V3();
  /** Unit direction to the sun (x east, y up, z south) for declination d and hour angle h. */
  const solar = (d: number, h: number, out: V) => {
    const east = -Math.cos(d) * Math.sin(h);
    const north = Math.sin(d) * Math.cos(LAT) - Math.cos(d) * Math.cos(h) * Math.sin(LAT);
    const up = Math.sin(d) * Math.sin(LAT) + Math.cos(d) * Math.cos(h) * Math.cos(LAT);
    return out.set(east, up, -north);
  };
  const noonEl = (d: number) => Math.asin(Math.sin(d) * Math.sin(LAT) + Math.cos(d) * Math.cos(LAT));
  const elW = noonEl(DECL.winter);
  const elS = noonEl(DECL.summer);
  const span = Math.max(bw, bd);
  /** Dome radius at an elevation: 1.07 spans at the winter noon sun, 0.7 near the summer one. */
  const domeR = (el: number) => span * lerp(1.07, 0.7, THREE.MathUtils.clamp((el - elW) / (elS - elW), -1, 1));
  const roofCentre = new V3(cx, zmax + SLAB, -cy);
  const glow = glowTexture();
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, toneMapped: false }));
  sunSprite.scale.setScalar(span * 0.3);
  sunSprite.renderOrder = 6;
  tag(sunSprite, "sun");
  scene.add(sunSprite);
  // Display scale of the dome (1 on wide canvases, smaller on narrow ones so the glyph stays in frame).
  // The light direction never changes, only how far along it the glyph, arcs and ghost markers sit.
  let domeK = 1;
  const arcGroup = new THREE.Group();
  arcGroup.position.copy(target);
  scene.add(arcGroup);
  type SunArc = { mat: THREE.LineDashedMaterial; mark: THREE.Sprite; rel: V; at: V };
  const arcTmp = new V3();
  const makeArc = (d: number): SunArc => {
    const hs = Math.acos(THREE.MathUtils.clamp(-Math.tan(LAT) * Math.tan(d), -1, 1));
    const pts: V[] = [];
    for (let i = 0; i <= 24; i++) {
      const dirv = solar(d, -hs + (2 * hs * i) / 24, arcTmp);
      const el = Math.asin(Math.max(0, dirv.y));
      pts.push(new V3().addScaledVector(dirv, domeR(el)));
    }
    const mat = new THREE.LineDashedMaterial({ color: 0xffb938, dashSize: 0.3, gapSize: 0.28, transparent: true, opacity: 0.3, toneMapped: false, depthWrite: false });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    line.computeLineDistances();
    line.frustumCulled = false;
    line.renderOrder = 2;
    arcGroup.add(line);
    const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false }));
    mark.scale.setScalar(span * 0.08);
    mark.position.copy(pts[12] as V);
    mark.renderOrder = 5;
    arcGroup.add(mark);
    return { mat, mark, rel: (pts[1] as V).clone(), at: new V3() };
  };
  const arcs = { winter: makeArc(DECL.winter), summer: makeArc(DECL.summer) };
  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute("position", new THREE.Float32BufferAttribute(6, 3));
  rayGeo.setAttribute("lineDistance", new THREE.Float32BufferAttribute(2, 1));
  const rayMat = new THREE.LineDashedMaterial({ color: 0xffb938, dashSize: 0.22, gapSize: 0.2, transparent: true, opacity: 0.6, toneMapped: false, depthWrite: false });
  const ray = new THREE.Line(rayGeo, rayMat);
  ray.frustumCulled = false;
  scene.add(ray);
  const tick = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), new THREE.MeshBasicMaterial({ color: 0xffb938, toneMapped: false, depthWrite: false }));
  tick.rotation.x = -Math.PI / 2;
  tick.renderOrder = 3;
  scene.add(tick);
  anchors.set("sun", sunPos);

  // ---- lights ----------------------------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b4aa, 1);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffffff, 1);
  sunLight.target.position.copy(target);
  sunLight.castShadow = true;
  const sm = coarse ? 1024 : 2048;
  sunLight.shadow.mapSize.set(sm, sm);
  const sr = Math.max(bw, bd) * 0.95 + 3;
  Object.assign(sunLight.shadow.camera, { left: -sr, right: sr, top: sr, bottom: -sr, near: 5, far: 90 });
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.shadow.bias = -0.0003;
  sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight, sunLight.target);

  function applyPalette() {
    pal = makePalette(host, dark());
    lineMat.color.copy(pal.line);
    lineMat.opacity = pal.lineAlpha;
    roofLineMat.color.copy(pal.line);
    for (const m of zoneMats.values()) {
      m.wall.color.copy(pal.wall);
      m.floor.color.copy(m.sun ? pal.floorSun : pal.floor);
      m.roof.color.copy(pal.roof);
    }
    for (const gm of [glassMat]) {
      gm.color.copy(pal.glass);
      gm.opacity = pal.glassAlpha;
    }
    ventMat.color.copy(pal.glass).lerp(pal.primary, 0.35);
    ventMat.opacity = Math.min(0.5, pal.glassAlpha + 0.1);
    frameMat.color.copy(pal.frame);
    skyGlassMat.color.copy(pal.glass);
    alumMat.color.copy(pal.alum);
    gutterMat.color.copy(pal.alum);
    xferFrameMat.color.copy(pal.xferFrame);
    louvreMat.color.copy(pal.louvre);
    for (const p of paths) for (const f of p.flows) f.mat.color.copy(p.cool ? pal.cool : pal.warm);
    ventFrameMat.color.copy(pal.primary);
    doorMat.color.copy(pal.door);
    screenMat.color.copy(pal.screen);
    cassetteMat.color.copy(pal.cassette);
    railMat.color.copy(pal.rail);
    hemMat.color.copy(pal.hem);
    woodMat.color.copy(pal.wood);
    soilMat.color.copy(pal.soil);
    plantMat.color.set(0xffffff);
    shellMat.color.copy(pal.barrel);
    ribMat.color.copy(pal.barrel).multiplyScalar(0.75);
    waterMat.color.copy(pal.water);
    plinthMat.map?.dispose();
    plinthMat.map = plinthTexture(pal.plinth);
    plinthMat.needsUpdate = true;
    gridMat.color.copy(pal.fg);
    dimMat.color.copy(pal.fg);
    ringMat.color.copy(pal.fg);
    arrowMat.color.copy(pal.fg);
    shadowMat.opacity = pal.shadowOpacity;
    hemi.color.copy(pal.sky);
    hemi.groundColor.copy(pal.dark ? new THREE.Color("#22252a") : new THREE.Color("#c4bfb4"));
    hemi.intensity = pal.hemiI;
    sunLight.color.copy(pal.sunLight);
    sunLight.intensity = pal.sunI;
    scene.environmentIntensity = pal.envI;
    dirty = true;
  }

  // ---- labels (HTML, positioned and faded per frame) ----------------------------------------------
  const lbls: Lbl[] = [];
  let measure = true;
  const addLabel = (text: string, cls: string, anchor: () => V, extra: Partial<Lbl> = {}) => {
    const el = document.createElement("div");
    el.className = cls;
    el.textContent = text;
    el.dir = rtl && /[؀-ۿ]/.test(text) ? "rtl" : "ltr";
    el.style.opacity = "0";
    labelLayer.appendChild(el);
    const l: Lbl = { el, anchor, occlude: true, alpha: 0, prio: 1, w: 0, h: 0, want: 0, sx: 0, sy: 0, dyT: 0, dy: 0, ...extra };
    measure = true;
    lbls.push(l);
    return l;
  };
  const roofTop = zmax + SLAB;
  let roofP = o.roof ? 1 : 0;
  let roofTarget = roofP;
  for (const z of model.zones) {
    const a = anchors.get(`zone:${z.name}` as PartId);
    if (!a) continue;
    addLabel(labels.zones[z.name] ?? z.name, LABEL_ZONE, () => new V3(a.x, lerp(0.14, roofTop + 0.3, roofP), a.z), { prio: 0 });
  }
  const ventAnchor = anchors.get("vent");
  const ventN = vents[0]?.n;
  if (ventAnchor && ventN) addLabel(labels.vent, LABEL_TAG, () => ventAnchor.clone().addScaledVector(ventN, 0.45), { normal: ventN });
  const shadeAnchor = anchors.get("shade");
  if (widest && shadeAnchor) addLabel(labels.shade, LABEL_TAG, () => shadeAnchor.clone().addScaledVector(widest.n, 0.35), { normal: widest.n, part: "shade" });
  const barrelAnchor = anchors.get("barrels");
  if (barrelAnchor) barrelsLabel = addLabel(o.barrelsLabel ?? labels.barrels, LABEL_TAG, () => barrelAnchor, { part: "barrels" });
  if (plan) {
    const P = (a: number, z: number, d: number) => to3(plan.at(a, z, d));
    const hiO = plan.openings.find((q) => q.kind === "high");
    const loO = plan.openings.find((q) => q.kind === "low");
    const [aA, aB] = [Math.min(...plan.openings.map((q) => q.a)), Math.max(...plan.openings.map((q) => q.a))];
    // On the wall plane, so the tags read from both sides of it.
    if (hiO) {
      addLabel(labels.warmIn, LABEL_TAG, () => P(aA, hiO.zc - 0.42, -0.06), { part: "exchange", season: "winter" });
      addLabel(labels.transfer, LABEL_TAG, () => P(aB, hiO.zc - 0.42, -0.06), { part: "exchange", season: "winter" });
    }
    if (loO) addLabel(labels.coolBack, LABEL_TAG, () => P(aA, loO.zc + 0.34, -0.06), { part: "exchange", season: "winter" });
  }
  const sunLbl = addLabel(labels.sun, LABEL_BASE + " rounded-full px-2 py-0.5 text-[11px] font-medium text-fd-foreground", () => sunPos.clone().addScaledVector(tmpRight.setFromMatrixColumn(camera.matrixWorld, 1), -span * 0.17), { occlude: false, keepTop: 40, prio: -1 });
  const dateCls = `${LABEL_BASE} text-[9px] text-fd-muted-foreground`;
  addLabel(labels.dates.winter, dateCls, () => arcs.winter.at.copy(arcs.winter.rel).multiplyScalar(domeK).add(target), { occlude: false, prio: 2 });
  addLabel(labels.dates.summer, dateCls, () => arcs.summer.at.copy(arcs.summer.rel).multiplyScalar(domeK).add(target), { occlude: false, prio: 2 });
  addLabel(labels.north, `${LABEL_BASE} text-xs font-semibold text-fd-foreground`, () => northTip, { occlude: false, prio: 2 });
  addLabel(`${fmt(bw)} m`, LABEL_DIM, () => new V3(cx, 0.05, -(ymin - off - 0.05)), { occlude: false, prio: 2 });
  addLabel(`${fmt(bd)} m`, LABEL_DIM, () => new V3(xmin - off - 0.05, 0.05, -cy), { occlude: false, prio: 2 });
  addLabel(labels.grid, LABEL_DIM, () => new V3(gx0 + G * 0.6, 0.05, -(gy0 + G * 0.6)), { occlude: false, prio: 2 });

  const order = [...lbls].sort((x, y) => x.prio - y.prio);
  const placed = new Float32Array(lbls.length * 4);

  // ---- camera control ---------------------------------------------------------------------------
  const home = { yaw: THREE.MathUtils.degToRad(42), pitch: THREE.MathUtils.degToRad(16), zoom: 1 };
  const cur = { ...home };
  const tgt = { ...home };
  let baseDist = 20;
  let interacted = false;
  let wheelActive = false;
  let width = 1;
  let height = 1;
  let dirty = true;

  const fitA = new V3();
  const fitB = new V3();
  const fitC = new V3();
  /** True when every glyph/label point at dome scale k and distance dist sits inside the frame (home view). */
  function sunFits(k: number, dist: number, lw: number) {
    const cp = Math.cos(home.pitch);
    camera.position.set(target.x + dist * cp * Math.sin(home.yaw), target.y + dist * Math.sin(home.pitch), target.z + dist * cp * Math.cos(home.yaw));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const M = 36;
    for (const d of [DECL.winter, DECL.summer]) {
      solar(d, 0, fitA);
      fitA.multiplyScalar(domeR(noonEl(d)) * k).add(target);
      // The label hangs below the glyph, centred on it.
      fitB.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(-span * 0.17).add(fitA);
      fitC.copy(fitA).project(camera);
      const gx = (fitC.x * 0.5 + 0.5) * width;
      const gy = (-fitC.y * 0.5 + 0.5) * height;
      fitC.copy(fitB).project(camera);
      const lx = (fitC.x * 0.5 + 0.5) * width;
      const ly = (-fitC.y * 0.5 + 0.5) * height;
      if (gx < M || gx > width - M || gy < Math.max(M, 40) || ly > height - 12) return false;
      if (lx - lw / 2 < 8 || lx + lw / 2 > width - 8) return false;
    }
    return true;
  }
  /** Count of "Dec 21" / "Jun 21" labels (at the arc ends) that would fall outside the frame. */
  function datesOut(k: number) {
    let n = 0;
    for (const arc of [arcs.winter, arcs.summer]) {
      fitC.copy(arc.rel).multiplyScalar(k).add(target).project(camera);
      const ax = (fitC.x * 0.5 + 0.5) * width;
      const ay = (-fitC.y * 0.5 + 0.5) * height;
      if (ax < 22 || ax > width - 22 || ay < 12 || ay > height - 12) n++;
    }
    return n;
  }
  /** Winter glyph (or its label) over the building's projected outline? Also returns the building's width fraction. */
  function sunVsBuilding(k: number) {
    const pts: number[][] = [];
    let x0 = Infinity;
    let x1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      fitB.set(i & 1 ? xmax : xmin, i & 2 ? zmax : 0, i & 4 ? -ymin : -ymax).project(camera);
      const px = (fitB.x * 0.5 + 0.5) * width;
      pts.push([px, (-fitB.y * 0.5 + 0.5) * height]);
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
    }
    // Convex hull (monotone chain), then a point-in-hull test with a 16 px pad.
    pts.sort((p, q) => (p[0] as number) - (q[0] as number) || (p[1] as number) - (q[1] as number));
    const cross = (o: number[], a: number[], b: number[]) => ((a[0] as number) - (o[0] as number)) * ((b[1] as number) - (o[1] as number)) - ((a[1] as number) - (o[1] as number)) * ((b[0] as number) - (o[0] as number));
    const hull: number[][] = [];
    for (const half of [pts, [...pts].reverse()]) {
      const start = hull.length;
      for (const q of half) {
        while (hull.length >= start + 2 && cross(hull[hull.length - 2] as number[], hull[hull.length - 1] as number[], q) <= 0) hull.pop();
        hull.push(q);
      }
      hull.pop();
    }
    const inside = (px: number, py: number) => {
      for (let i = 0; i < hull.length; i++) {
        const a = hull[i] as number[];
        const b = hull[(i + 1) % hull.length] as number[];
        const len = Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number));
        if (cross(a, b, [px, py]) / len < -6) return false;
      }
      return true;
    };
    solar(DECL.winter, 0, fitA);
    fitA.multiplyScalar(domeR(elW) * k).add(target);
    fitB.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(-span * 0.17).add(fitA);
    fitA.project(camera);
    fitB.project(camera);
    const over = inside((fitA.x * 0.5 + 0.5) * width, (-fitA.y * 0.5 + 0.5) * height);
    const lblOver = inside((fitB.x * 0.5 + 0.5) * width, (-fitB.y * 0.5 + 0.5) * height);
    return { over, lblOver, frac: (x1 - x0) / width };
  }
  /** Pick the dome display scale and the camera distance: the largest building that keeps the sun in frame. */
  function fitSun() {
    const lw = Math.max(sunLbl.w, 90) + 16;
    const d0 = baseDist;
    let best = { k: 1, dist: d0 * 1.8, score: Infinity };
    for (let k = 1; k >= 0.35; k -= 0.05) {
      for (let m = 1; m <= 1.8; m += 0.02) {
        if (!sunFits(k, d0 * m, lw)) continue;
        const v = sunVsBuilding(k);
        const score = m * (v.over ? 1.4 : 1) * (v.lblOver ? 1.08 : 1) * (v.frac < 0.56 ? 1.5 : 1) + (1 - k) * 0.2 + datesOut(k) * 0.04;
        if (score < best.score) best = { k, dist: d0 * m, score };
        break;
      }
    }
    domeK = best.k;
    baseDist = best.dist;
    arcGroup.scale.setScalar(domeK);
  }

  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const vf = THREE.MathUtils.degToRad(camera.fov);
    const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    const fit = Math.min(vf, hf);
    const radius = Math.hypot(bw, bd) / 2 + 2.1;
    baseDist = (radius / Math.sin(fit / 2)) * 0.86;
    fitSun();
    measure = true;
    sunApplied = -1;
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  const touch = () => {
    interacted = true;
    dirty = true;
  };
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  let travelled = 0;
  const ndc = new THREE.Vector2();

  function visibleChain(ob: THREE.Object3D | null) {
    for (let p = ob; p; p = p.parent) if (!p.visible) return false;
    return true;
  }

  function pick(e: PointerEvent): { part: PartId; x: number; y: number } | null {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    ndc.set((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    raycaster.far = Infinity;
    const hits = raycaster.intersectObjects(pickables, false);
    for (const h of hits) {
      if (!visibleChain(h.object)) continue;
      if (h.object.userData.roof && roofP < 0.5) continue;
      return { part: h.object.userData.part as PartId, x, y };
    }
    return null;
  }

  let highlight: PartId | null = null;
  const hlColor = () => pal.primary;
  function setHighlight(part: PartId | null) {
    if (part === highlight) return;
    highlight = part;
    const mats: THREE.MeshStandardMaterial[] = [glassMat, skyGlassMat, alumMat, gutterMat, ventMat, frameMat, ventFrameMat, xferFrameMat, louvreMat, screenMat, cassetteMat, railMat, hemMat, shellMat, waterMat];
    for (const m of mats) m.emissive.setScalar(0);
    for (const z of zoneMats.values()) for (const m of [z.wall, z.floor, z.roof]) m.emissive.setScalar(0);
    const on = (list: THREE.MeshStandardMaterial[], k = 0.32) => {
      for (const m of list) {
        m.emissive.copy(hlColor());
        m.emissiveIntensity = k;
      }
    };
    if (part === "glass") on([glassMat, frameMat, skyGlassMat, alumMat, gutterMat], 0.4);
    else if (part === "vent") on([ventMat, ventFrameMat], 0.4);
    else if (part === "transfer") on([louvreMat, xferFrameMat], 0.45);
    else if (part === "barrels") on([shellMat, waterMat], 0.35);
    else if (part === "shade") on([screenMat, cassetteMat, railMat, hemMat], 0.4);
    else if (part?.startsWith("zone:")) {
      const z = zoneMats.get(part.slice(5));
      if (z) on([z.floor, z.wall, z.roof], 0.22);
    }
    dirty = true;
  }

  const onDown = (e: PointerEvent) => {
    touch();
    wheelActive = true;
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    travelled = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
    canvas.style.cursor = "grabbing";
    o.onHover(null);
  };
  const onMove = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === "mouse" || e.pointerType === "pen") {
        const h = pick(e);
        setHighlight(h?.part ?? null);
        o.onHover(h);
        canvas.style.cursor = h ? "pointer" : "grab";
      }
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 1) {
      // Grab-and-drag: pulling right turns the model to the right (camera orbits the other way).
      tgt.yaw -= dx * 0.0075;
      tgt.pitch = THREE.MathUtils.clamp(tgt.pitch + dy * 0.006, 0.06, 1.5);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && d > 0) tgt.zoom = THREE.MathUtils.clamp(tgt.zoom * (pinch / d), 0.38, 1.8);
      pinch = d;
    }
    dirty = true;
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinch = 0;
    if (!pointers.size) canvas.style.cursor = "grab";
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === "mouse") {
      wheelActive = false;
      setHighlight(null);
      o.onHover(null);
    }
  };
  const onWheel = (e: WheelEvent) => {
    if (!wheelActive && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    touch();
    const k = e.deltaMode === 1 ? 0.05 : 0.0016;
    tgt.zoom = THREE.MathUtils.clamp(tgt.zoom * Math.exp(e.deltaY * k), 0.38, 1.8);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = 0.14;
    let used = true;
    switch (e.key) {
      case "ArrowLeft":
        tgt.yaw -= step;
        break;
      case "ArrowRight":
        tgt.yaw += step;
        break;
      case "ArrowUp":
        tgt.pitch = Math.min(1.5, tgt.pitch + step * 0.7);
        break;
      case "ArrowDown":
        tgt.pitch = Math.max(0.06, tgt.pitch - step * 0.7);
        break;
      case "+":
      case "=":
        tgt.zoom = Math.max(0.38, tgt.zoom / 1.2);
        break;
      case "-":
      case "_":
        tgt.zoom = Math.min(1.8, tgt.zoom * 1.2);
        break;
      case "0":
      case "Home":
        reset();
        break;
      default:
        used = false;
    }
    if (used) {
      e.preventDefault();
      touch();
    }
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  host.addEventListener("keydown", onKey);
  const onBlur = () => {
    wheelActive = false;
  };
  host.addEventListener("blur", onBlur);
  const onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    raf = 0;
    o.onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);

  function reset() {
    tgt.yaw = home.yaw + Math.round((cur.yaw - home.yaw) / (2 * Math.PI)) * 2 * Math.PI;
    tgt.pitch = home.pitch;
    tgt.zoom = home.zoom;
    interacted = true;
    dirty = true;
  }

  // ---- animation state --------------------------------------------------------------------------
  // Each part animates on its own: progress 0..1 towards its target (on or off).
  const PART_KEYS = ["barrels", "shade", "vent", "exchange"] as const;
  const progress: Record<keyof PartsState, number> = { barrels: o.parts.barrels ? 1 : 0, shade: o.parts.shade ? 1 : 0, vent: o.parts.vent ? 1 : 0, exchange: o.parts.exchange ? 1 : 0 };
  const tgtParts: PartsState = { ...o.parts };
  /** Seconds a part takes to switch on, and off. */
  const PART_SECS: Record<keyof PartsState, [number, number]> = { barrels: [1.3, 0.9], shade: [1.5, 1.0], vent: [1.0, 0.8], exchange: [1.1, 0.8] };
  let seasonP = o.season === "summer" ? 1 : 0;
  let seasonTarget = seasonP;
  let sunApplied = -1;
  let sunText = "";
  const bbZ = new V3();
  const bbY = new V3();
  const bbM = new THREE.Matrix4();
  const tmpT = new V3();
  const louvreOpen = THREE.MathUtils.degToRad(62);
  const louvreShut = THREE.MathUtils.degToRad(10);

  /** The sun's place for a season blend (0 winter, 1 summer): glyph, ray, compass tick and the light. */
  function applySun(sp: number) {
    // Noon sun for a season blend: the declination slides from winter to summer, due south.
    const d = lerp(DECL.winter, DECL.summer, sp);
    solar(d, 0, sunDir);
    const el = noonEl(d);
    sunLight.position.copy(target).addScaledVector(sunDir, 40);
    sunPos.copy(target).addScaledVector(sunDir, domeR(el) * domeK);
    sunSprite.position.copy(sunPos);
    arcs.winter.mat.opacity = lerp(0.6, 0.2, sp);
    arcs.summer.mat.opacity = lerp(0.2, 0.6, sp);
    arcs.winter.mark.material.opacity = lerp(0.55, 0.2, sp);
    arcs.summer.mark.material.opacity = lerp(0.2, 0.55, sp);
    // The ray follows the true light direction, from just below the glyph to the roof height.
    const pos = rayGeo.attributes.position as THREE.BufferAttribute;
    const gap = span * 0.1;
    pos.setXYZ(0, sunPos.x - sunDir.x * gap, sunPos.y - sunDir.y * gap, sunPos.z - sunDir.z * gap);
    const len = (sunPos.y - roofCentre.y) / sunDir.y;
    pos.setXYZ(1, sunPos.x - sunDir.x * len, roofCentre.y, sunPos.z - sunDir.z * len);
    pos.needsUpdate = true;
    (rayGeo.attributes.lineDistance as THREE.BufferAttribute).setX(1, Math.max(0, len - gap));
    (rayGeo.attributes.lineDistance as THREE.BufferAttribute).needsUpdate = true;
    tick.position.set(sunDir.x, 0.02, sunDir.z).normalize().multiplyScalar(0.68).add(compassPos);
    const text = sp > 0.5 ? labels.sunSummer : labels.sun;
    if (text !== sunText) {
      sunText = text;
      sunLbl.el.textContent = text;
      measure = true;
    }
  }
  const hingeMax = THREE.MathUtils.degToRad(35);
  const hingeCap = THREE.MathUtils.degToRad(62);
  let flowT = 0;
  let flowAcc = 0;
  const tmp2 = new V3();

  function applyAnimation() {
    const pB = progress.barrels;
    // The barrels rise one after another; the stagger shrinks so the last one is up when the part is.
    const stagger = Math.min(0.12, 0.5 / Math.max(1, barrels.length - 1));
    barrels.forEach((b, i) => {
      const e = easeOutCubic(clamp01((pB - i * stagger) / 0.5)) * easeOutCubic(b.present);
      b.group.visible = e > 0.002;
      b.group.position.y = -b.h * (1 - e);
    });
    // Season: 0 is winter (shade up, vent shut, exchange openings open), 1 is summer.
    const sd = easeInOutCubic(seasonP);
    if (sunApplied !== seasonP) {
      sunApplied = seasonP;
      applySun(sd);
    }
    const pX = progress.exchange;
    const xv = pX > 0.02 && !!plan;
    xfer.visible = xv;
    if (wallSolid && wallHoled) {
      wallHoled.visible = xv;
      wallSolid.visible = !xv;
    }
    if (xv) {
      // The flaps swing from shut to their season position as the openings come in.
      const ang = lerp(louvreShut, lerp(louvreOpen, louvreShut, sd), easeOutCubic(clamp01(pX)));
      for (const l of louvres) l.pivot.rotation.x = l.sign * ang;
    }
    const charge = (1 - sd) * clamp01((pB - 0.6) / 0.4);
    waterMat.color.copy(pal.water).lerp(pal.warm, 0.32 * charge);
    if (highlight !== "barrels") {
      waterMat.emissive.copy(pal.warm);
      waterMat.emissiveIntensity = charge * (0.16 + 0.09 * Math.sin(flowT * 2.4));
    }
    // Shade: the hardware is there whenever the part is on; the fabric is down only in summer.
    const se = easeInOutCubic(progress.shade);
    const hw = easeOutCubic(clamp01(se / 0.25));
    const fe = easeInOutCubic(clamp01((se - 0.2) / 0.8));
    for (const s of shades) {
      s.group.visible = se > 0.002;
      s.cassette.scale.setScalar(Math.max(0.001, hw));
      for (const r of s.rails) r.scale.y = Math.max(0.001, hw);
      const fl = s.len * fe * sd;
      s.fabric.visible = fl > 0.01;
      s.hem.visible = fl > 0.01;
      s.fabric.scale.set(s.w, Math.max(0.001, fl), 1);
      s.fabric.position.y = s.top - fl / 2;
      s.hem.position.y = s.top - fl;
      const uRep = s.w / WEAVE_TILE_M;
      const vRep = fl / WEAVE_TILE_M;
      s.uv.setXY(0, 0, vRep);
      s.uv.setXY(1, uRep, vRep);
      s.uv.setXY(2, 0, 0);
      s.uv.setXY(3, uRep, 0);
      s.uv.needsUpdate = true;
    }
    // Vent: swings further the larger its clear area; in winter it shows only the share the profile gives it.
    const ve = easeInOutCubic(progress.vent);
    const swing = Math.min(hingeCap, hingeMax * Math.sqrt(profile.ventFraction / 0.25));
    for (const v of vents) v.hinge.rotation.x = -swing * ve * lerp(profile.ventWinter, 1, sd);
    // Airflow arrows: winter loops need the exchange fully in; summer chevrons need the vent fully open.
    const wa = clamp01((pX - 0.95) / 0.05) * clamp01(1 - seasonP * 10);
    const sa = clamp01((progress.vent - 0.95) / 0.05) * clamp01((seasonP - 0.9) * 10);
    flowGroup.visible = wa > 0.01 || sa > 0.01;
    if (flowGroup.visible) {
      for (const p of paths) {
        const pa = p.kind === "winter" ? wa : sa;
        const dense = p.kind === "winter" && profile.flow > DENSE_FLOW;
        const shown = dense ? p.flows.length : p.calm;
        const speed = p.speed * (dense ? 1.8 : 1);
        for (let fi = 0; fi < p.flows.length; fi++) {
          const f = p.flows[fi] as Flow;
          if (fi >= shown) {
            f.mesh.visible = false;
            continue;
          }
          const t = reduced ? (fi / shown + 0.5 / shown) % 1 : (flowT * speed + fi / shown) % 1;
          const op = pa * 0.85 * Math.sin(Math.PI * t) ** 1.2;
          f.mesh.visible = op > 0.01;
          if (!f.mesh.visible) continue;
          p.curve.getPointAt(t, f.mesh.position);
          p.curve.getTangentAt(t, tmpT);
          // Billboard constrained to the tangent: x along the path, z toward the camera.
          bbZ.copy(camera.position).sub(f.mesh.position);
          bbZ.addScaledVector(tmpT, -bbZ.dot(tmpT));
          if (bbZ.lengthSq() < 1e-8) bbZ.set(0, 1, 0).addScaledVector(tmpT, -tmpT.y);
          bbZ.normalize();
          bbY.crossVectors(bbZ, tmpT);
          bbM.makeBasis(tmpT, bbY, bbZ);
          f.mesh.quaternion.setFromRotationMatrix(bbM);
          f.mat.opacity = op;
        }
      }
    }
    // Roof: lifts off and fades.
    const re = easeInOutCubic(roofP);
    roofGroup.visible = roofP > 0.003;
    roofGroup.position.y = (1 - re) * 2.6;
    for (const z of zoneMats.values()) {
      z.roof.opacity = re;
      z.roof.transparent = re < 0.995;
      z.roof.depthWrite = re >= 0.995;
    }
    roofLineMat.opacity = pal.lineAlpha * re;
    skyGlassMat.opacity = pal.glassAlpha * re;
    for (const m of [alumMat, gutterMat]) {
      m.opacity = re;
      m.transparent = re < 0.995;
      m.depthWrite = re >= 0.995;
    }
  }

  // ---- render loop ------------------------------------------------------------------------------
  const tmp = new V3();
  const camPos = new V3();
  function updateLabels(dt: number) {
    camera.updateMatrixWorld();
    camPos.copy(camera.position);
    if (measure) {
      measure = false;
      for (const l of lbls) {
        l.w = l.el.offsetWidth;
        l.h = l.el.offsetHeight;
      }
    }
    // Pass 1: where each label wants to be, and whether it is visible at all.
    for (const l of lbls) {
      const a = l.anchor();
      let want = l.part ? (tgtParts[l.part] ? 1 : 0) : 1;
      if (l.season && (l.season === "winter") !== (seasonTarget < 0.5)) want = 0;
      tmp.copy(a).project(camera);
      const sx = (tmp.x * 0.5 + 0.5) * width;
      let sy = (-tmp.y * 0.5 + 0.5) * height;
      if (tmp.z > 1 || tmp.z < -1 || sx - l.w / 2 < 0 || sx + l.w / 2 > width || sy < -10 || sy > height + 10) want = 0;
      if (want && l.normal && l.normal.dot(camPos.clone().sub(a)) < 0.06 * camPos.distanceTo(a)) want = 0;
      if (want && l.occlude) {
        const dir = a.clone().sub(camPos);
        const dist = dir.length();
        raycaster.set(camPos, dir.normalize());
        raycaster.far = dist - 0.12;
        const hits = raycaster.intersectObjects(occluders, false);
        if (hits.some((h) => visibleChain(h.object) && !(h.object.userData.roof && roofP < 0.5))) want = 0;
        raycaster.far = Infinity;
      }
      if (l.keepTop !== undefined) sy = Math.max(sy, l.keepTop);
      l.want = want;
      l.sx = sx;
      l.sy = sy;
    }
    // Pass 2: a greedy collision pass in priority order. A label that overlaps one already placed is
    // nudged up or down by at most about its own height, and fades out if that is not enough.
    let np = 0;
    for (const l of order) {
      if (!l.want) continue;
      if (!l.w) {
        l.w = l.el.offsetWidth;
        l.h = l.el.offsetHeight;
      }
      const hw = l.w / 2 + 2;
      const hh = l.h / 2 + 1;
      let y = l.sy;
      let clear = false;
      for (let it = 0; it < 4 && !clear; it++) {
        clear = true;
        for (let i = 0; i < np; i++) {
          const o4 = i * 4;
          if (l.sx + hw <= (placed[o4] as number) || l.sx - hw >= (placed[o4 + 1] as number)) continue;
          const [top, bottom] = [placed[o4 + 2] as number, placed[o4 + 3] as number];
          if (y + hh <= top || y - hh >= bottom) continue;
          const down = bottom - (y - hh);
          const up = top - (y + hh);
          y += Math.abs(down) <= Math.abs(up) ? down : up;
          clear = false;
          break;
        }
      }
      if (!clear || Math.abs(y - l.sy) > l.h * 1.1) {
        l.want = 0;
        continue;
      }
      l.dyT = y - l.sy;
      placed[np * 4] = l.sx - hw;
      placed[np * 4 + 1] = l.sx + hw;
      placed[np * 4 + 2] = y - hh;
      placed[np * 4 + 3] = y + hh;
      np++;
    }
    // Pass 3: fade and place.
    let moving = false;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 12);
    for (const l of lbls) {
      l.alpha += (l.want - l.alpha) * k;
      if (Math.abs(l.want - l.alpha) < 0.01) l.alpha = l.want;
      else moving = true;
      if (l.want) {
        l.dy += (l.dyT - l.dy) * k;
        if (Math.abs(l.dyT - l.dy) < 0.3) l.dy = l.dyT;
        else moving = true;
      }
      l.el.style.opacity = l.alpha.toFixed(2);
      l.el.style.visibility = l.alpha > 0.01 ? "visible" : "hidden";
      l.el.style.transform = `translate3d(${l.sx.toFixed(1)}px,${(l.sy + l.dy).toFixed(1)}px,0) translate(-50%,-50%)`;
    }
    return moving;
  }

  let raf = 0;
  let last = performance.now();
  let onScreen = true;
  const io = new IntersectionObserver((en) => {
    onScreen = en.some((x) => x.isIntersecting);
    if (onScreen) {
      last = performance.now();
      dirty = true;
    }
  });
  io.observe(host);

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!onScreen || document.hidden) {
      last = now;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const k = 1 - Math.exp(-dt * 9);
    if (!interacted && !reduced) {
      tgt.yaw += dt * 0.07;
      dirty = true;
    }
    for (const key of ["yaw", "pitch", "zoom"] as const) {
      const d = tgt[key] - cur[key];
      if (Math.abs(d) > 1e-4) {
        cur[key] += d * k;
        dirty = true;
      } else cur[key] = tgt[key];
    }
    for (const key of PART_KEYS) {
      const goal = tgtParts[key] ? 1 : 0;
      if (progress[key] !== goal) {
        const secs = PART_SECS[key][goal ? 0 : 1];
        progress[key] = reduced ? goal : goal > progress[key] ? Math.min(goal, progress[key] + dt / secs) : Math.max(goal, progress[key] - dt / secs);
        dirty = true;
      }
    }
    if (roofP !== roofTarget) {
      roofP = reduced ? roofTarget : roofTarget > roofP ? Math.min(roofTarget, roofP + dt / 0.8) : Math.max(roofTarget, roofP - dt / 0.8);
      dirty = true;
    }
    if (seasonP !== seasonTarget) {
      seasonP = reduced ? seasonTarget : seasonTarget > seasonP ? Math.min(seasonTarget, seasonP + dt / 1.3) : Math.max(seasonTarget, seasonP - dt / 1.3);
      dirty = true;
    }
    // Airflow arrows need continuous rendering, but only while some are showing, at about 30 fps.
    for (const [i, b] of barrels.entries()) {
      const goal = i < profile.barrels ? 1 : 0;
      if (b.present !== goal) {
        b.present = reduced ? goal : goal > b.present ? Math.min(goal, b.present + dt / 0.7) : Math.max(goal, b.present - dt / 0.5);
        dirty = true;
      }
    }
    const winterFlow = tgtParts.exchange && progress.exchange === 1 && seasonTarget === 0 && seasonP === 0;
    const summerFlow = tgtParts.vent && progress.vent === 1 && seasonTarget === 1 && seasonP === 1;
    if (paths.length && !reduced && (winterFlow || summerFlow)) {
      flowAcc += dt;
      if (flowAcc >= 0.03) {
        flowT += flowAcc;
        flowAcc = 0;
        dirty = true;
      }
    } else flowAcc = 0;
    if (!dirty) return;
    dirty = false;
    const d = baseDist * cur.zoom;
    const cp = Math.cos(cur.pitch);
    camera.position.set(target.x + d * cp * Math.sin(cur.yaw), target.y + d * Math.sin(cur.pitch), target.z + d * cp * Math.cos(cur.yaw));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    applyAnimation();
    renderer.render(scene, camera);
    if (updateLabels(dt)) dirty = true;
  };

  applyPalette();
  resize();
  applyAnimation();
  raf = requestAnimationFrame(frame);

  // Re-theme when the site switches between light and dark.
  const mo = new MutationObserver(() => applyPalette());
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  const project = (p: V) => {
    const q = p.clone().project(camera);
    if (q.z > 1) return null;
    return { x: (q.x * 0.5 + 0.5) * width, y: (-q.y * 0.5 + 0.5) * height };
  };

  return {
    setParts(next) {
      for (const key of PART_KEYS) tgtParts[key] = next[key];
      dirty = true;
    },
    setRoof(on) {
      roofTarget = on ? 1 : 0;
      dirty = true;
    },
    setProfile(next, barrelsText) {
      profile.barrels = next.barrels;
      profile.ventFraction = next.ventFraction;
      profile.ventWinter = next.ventWinter;
      profile.flow = next.flow;
      layoutBarrels();
      if (barrelsLabel && barrelsLabel.el.textContent !== barrelsText) {
        barrelsLabel.el.textContent = barrelsText;
        measure = true;
      }
      dirty = true;
    },
    setSeason(season) {
      seasonTarget = season === "summer" ? 1 : 0;
      dirty = true;
    },
    setHighlight,
    anchorOf(part) {
      const a = anchors.get(part);
      if (!a) return null;
      camera.updateMatrixWorld();
      return project(a);
    },
    zoomBy(f) {
      tgt.zoom = THREE.MathUtils.clamp(tgt.zoom * f, 0.38, 1.8);
      touch();
    },
    reset,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      host.removeEventListener("keydown", onKey);
      host.removeEventListener("blur", onBlur);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      for (const l of lbls) l.el.remove();
      const mats = new Set<THREE.Material>();
      scene.traverse((ob) => {
        const m = ob as THREE.Mesh;
        m.geometry?.dispose();
        const mt = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mt)) for (const x of mt) mats.add(x);
        else if (mt) mats.add(mt);
      });
      for (const im of instanced) im.dispose();
      for (const m of mats) {
        (m as THREE.MeshBasicMaterial).map?.dispose();
        m.dispose();
      }
      xferFrameMat.dispose();
      louvreMat.dispose();
      tile.dispose();
      glow.dispose();
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
