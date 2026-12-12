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
