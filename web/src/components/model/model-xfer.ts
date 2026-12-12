import type { ModelData, ModelSurface } from "./model-types";

type P3 = [number, number, number];

/** The key of a polygon: its rounded corners, sorted, so the two sides of an interior wall match. */
export const surfaceKey = (s: ModelSurface) =>
  s.points
    .map((p) => p.map((c) => c.toFixed(2)).join(","))
    .sort()
    .join("|");

export type Opening = { kind: "high" | "low"; a: number; zc: number };

/**
 * Where the transfer openings go: in the interior wall that an unconditioned
 * zone (the sunspace) shares with a conditioned zone. All in model metres.
 * `at(a, z, d)` is the model point a metres along the wall (from its centre,
 * along `u`), at height z, and d metres into the sunspace (negative: into the room).
 */
export type XferPlan = {
  /** The wall surface that is drawn (once). */
  wall: ModelSurface;
  /** Horizontal unit vector along the wall, chosen so that (u, up, toSun) is right-handed in three.js. */
  u: [number, number];
  /** Horizontal unit vector, perpendicular to the wall, pointing into the sunspace. */
  toSun: [number, number];
  width: number;
  zLo: number;
  zHi: number;
  ow: number;
  oh: number;
  openings: Opening[];
  /** Distance from the wall to the far side of the sunspace, and of the room. */
  depthSun: number;
  depthRoom: number;
  at: (a: number, z: number, d: number) => P3;
};

export function transferPlan(model: ModelData): XferPlan | null {
  const sun = model.zones.find((z) => !z.conditioned)?.name;
  if (!sun || !model.zones.some((z) => z.conditioned)) return null;
  const condNames = new Set(model.zones.filter((z) => z.conditioned).map((z) => z.name));
  const groups = new Map<string, ModelSurface[]>();
  for (const s of model.surfaces) {
    if (s.kind !== "Wall" || s.boundary !== "Surface") continue;
    const k = surfaceKey(s);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  let wall: ModelSurface | null = null;
  let roomZone = "";
  for (const list of groups.values()) {
    const a = list.find((s) => s.zone === sun);
    const b = list.find((s) => condNames.has(s.zone));
    if (a && b) {
      wall = b;
      roomZone = b.zone;
      break;
    }
  }
  if (!wall) return null;
  const pts = wall.points;
  const mean = (list: P3[], i: 0 | 1 | 2) => list.reduce((acc, p) => acc + p[i], 0) / list.length;
  const zs = pts.map((p) => p[2]);
  const zLo = Math.min(...zs);
  const zHi = Math.max(...zs);
  // Horizontal normal of the wall, from its first horizontal edge.
  const lo = pts.filter((p) => Math.abs(p[2] - zHi) < 1e-6);
  if (lo.length < 2) return null;
  const [e0, e1] = lo as [P3, P3];
  const ex = e1[0] - e0[0];
  const ey = e1[1] - e0[1];
  const el = Math.hypot(ex, ey);
  if (el < 1e-6) return null;
  let nx = -ey / el;
  let ny = ex / el;
  const floorPts = (zone: string) => model.surfaces.filter((s) => s.kind === "Floor" && s.zone === zone).flatMap((s) => s.points);
  const sf = floorPts(sun);
  if (!sf.length) return null;
  const cx0 = mean(pts, 0);
  const cy0 = mean(pts, 1);
  if ((mean(sf, 0) - cx0) * nx + (mean(sf, 1) - cy0) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const ux = -ny;
  const uy = nx;
  const us = pts.map((p) => (p[0] - cx0) * ux + (p[1] - cy0) * uy);
  const uLo = Math.min(...us);
  const uHi = Math.max(...us);
  const width = uHi - uLo;
  const H = zHi - zLo;
  if (width < 2 || H < 1.5) return null;
  const uc = (uLo + uHi) / 2;
  const ox = cx0 + ux * uc;
  const oy = cy0 + uy * uc;
  const depth = (list: P3[], sign: number) => Math.max(0, ...list.map((p) => sign * ((p[0] - ox) * nx + (p[1] - oy) * ny)));
  const depthSun = depth(sf, 1);
  const depthRoom = depth(floorPts(roomZone), -1);
  const ow = Math.min(1.1, width * 0.2);
  const oh = Math.min(0.3, H * 0.15);
  const off = width * 0.2;
  const high = zHi - 0.25 - oh / 2;
  const low = zLo + 0.1 + oh / 2;
  const openings: Opening[] = [];
  for (const a of [-off, off]) openings.push({ kind: "high", a, zc: high }, { kind: "low", a, zc: low });
  return {
    wall,
    u: [ux, uy],
    toSun: [nx, ny],
    width,
    zLo,
    zHi,
    ow,
    oh,
    openings,
    depthSun,
    depthRoom,
    at: (a, z, d) => [ox + ux * a + nx * d, oy + uy * a + ny * d, z],
  };
}

/**
 * Where the water barrels stand, in model metres (x, y of each centre), against the back wall (+y).
 * Up to four stand in one evenly spaced row. More go in two: the wall row takes the outermost
 * places that leave the transfer openings clear, and the rest stand in a row in front, centred.
 */
export function barrelSlots(x0: number, x1: number, y1: number, count: number, diameterM: number, plan: XferPlan | null): [number, number][] {
  const r = diameterM / 2;
  const yWall = y1 - r - 0.1;
  const n = Math.max(1, Math.round(count));
  if (n <= 4) return Array.from({ length: n }, (_, i) => [x0 + ((i + 1) * (x1 - x0)) / (n + 1), yWall] as [number, number]);
  const pitch = diameterM + 0.08;
  const lo = x0 + 0.15;
  const hi = x1 - 0.15;
  // Stretches of the wall row that the (low) transfer openings do not cover, when the wall runs along x.
  const blocked: [number, number][] = [];
  if (plan && Math.abs(plan.u[0]) > 0.99)
    for (const o of plan.openings) {
      const c = plan.at(o.a, 0, 0)[0];
      blocked.push([c - plan.ow / 2 - 0.1, c + plan.ow / 2 + 0.1]);
    }
  blocked.sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  let at = lo;
  for (const [b0, b1] of blocked) {
    if (b0 > at) free.push([at, Math.min(b0, hi)]);
    at = Math.max(at, b1);
  }
  if (at < hi) free.push([at, hi]);
  const wall: number[] = [];
  for (const [a, b] of free) {
    const k = Math.floor((b - a + 0.08) / pitch);
    const start = (a + b) / 2 - ((k - 1) * pitch) / 2;
    for (let i = 0; i < k; i++) wall.push(start + i * pitch);
  }
  const mid = (x0 + x1) / 2;
  wall.sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
  const nWall = Math.min(wall.length, Math.ceil(n / 2));
  const out: [number, number][] = wall.slice(0, nWall).map((x) => [x, yWall]);
  const rest = n - nWall;
  const yFront = yWall - pitch;
  const span = Math.max(0, hi - lo - diameterM);
  const step = rest > 1 ? Math.min(pitch, span / (rest - 1)) : 0;
  for (let i = 0; i < rest; i++) out.push([mid + (i - (rest - 1) / 2) * step, yFront]);
  return out;
}
