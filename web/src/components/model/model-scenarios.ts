import type { Metrics, ModelData, PartsState, Period, ScenarioData, ScenarioLabels, SceneProfile, Season } from "./model-types";

export const NONE: PartsState = { barrels: false, shade: false, vent: false, exchange: false };
/** "With Greenhouse Lab": the three tutorial lessons (run 4). The winter exchange is optional and off. */
export const LAB: PartsState = { barrels: true, shade: true, vent: true, exchange: false };

/** "Optimized": every part on (the exchange only where the model has it). */
export const allOn = (exchange: boolean): PartsState => ({ barrels: true, shade: true, vent: true, exchange });
/** How much of its summer swing a year-round vent shows in winter: a hint, since it is temperature-gated. */
export const WINTER_VENT_HINT = 0.4;

export const yearRoundVent = (v: ScenarioData["parts"]["vent"]) => v.start === "01-01" && v.end === "12-31";

/** What the 3D scene needs from a profile's data. */
export function sceneProfile(d: ScenarioData): SceneProfile {
  const v = d.parts.vent;
  return { barrels: Math.max(1, Math.round(d.parts.barrels.count)), ventFraction: v.open_fraction, ventWinter: yearRoundVent(v) ? WINTER_VENT_HINT : 0, flow: d.parts.exchange.flow_m3s };
}

export const PART_ORDER = ["barrels", "shade", "vent", "exchange"] as const;
export type PartKey = (typeof PART_ORDER)[number];

export const keyOf = (p: PartsState) => `b${+p.barrels}s${+p.shade}v${+p.vent}x${+p.exchange}`;
export const same = (a: PartsState, b: PartsState) => PART_ORDER.every((k) => a[k] === b[k]);
export const BASE_KEY = "b0s0v0x0";

export type MetricId = "hot" | "cold" | "band" | "peak" | "min" | "heat" | "cool";
type Def = { id: MetricId; field: keyof Metrics; better: "lower" | "higher"; decimals: number; unit: "h" | "c" | "kwh" };
export const METRICS: Def[] = [
  { id: "hot", field: "hot_h", better: "lower", decimals: 0, unit: "h" },
  { id: "cold", field: "cold_h", better: "lower", decimals: 0, unit: "h" },
  { id: "band", field: "band_h", better: "higher", decimals: 0, unit: "h" },
  { id: "peak", field: "peak_c", better: "lower", decimals: 1, unit: "c" },
  { id: "min", field: "min_c", better: "higher", decimals: 1, unit: "c" },
  { id: "heat", field: "heat_kwh", better: "lower", decimals: 0, unit: "kwh" },
  { id: "cool", field: "cool_kwh", better: "lower", decimals: 0, unit: "kwh" },
];
/** The three rows of the compact (home page) panel. */
export const COMPACT: MetricId[] = ["hot", "cold", "band", "peak", "min", "heat", "cool"];

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const MINUS = "−";

/** A number in the page's language: grouping, decimal mark and digits. Deterministic (no Intl), so server and client agree. */
export function fmtNum(n: number, decimals: number, fa: boolean, signed = false): string {
  const r = Number(n.toFixed(decimals));
  const abs = Math.abs(r).toFixed(decimals);
  const [int = "0", frac] = abs.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, fa ? "٬" : ",");
  let out = frac ? `${grouped}${fa ? "٫" : "."}${frac}` : grouped;
  if (fa) out = out.replace(/\d/g, (d) => FA_DIGITS[+d] as string);
  if (r < 0) out = MINUS + out;
  else if (signed && r > 0) out = `+${out}`;
  return out;
}

export const digits = (s: string, fa: boolean) => (fa ? s.replace(/\d/g, (d) => FA_DIGITS[+d] as string) : s);

/** "03-23" as "23 Mar" (English) or "۲۳ مارس" (Persian, Gregorian months like the data). */
export function fmtDate(md: string, L: ScenarioLabels): string {
  const [m = "1", d = "1"] = md.split("-");
  const fa = L.lang === "fa";
  return `${digits(String(+d), fa)} ${L.months[+m - 1] ?? m}`;
}

/** "9:00" style clock hour. */
export const fmtHour = (h: number, fa: boolean) => digits(`${h}:00`, fa);

export function fmtValue(v: number, def: Def, fa: boolean): string {
  return fmtNum(v, def.decimals, fa);
}

export function unitOf(def: Def, L: ScenarioLabels): string {
  return def.unit === "h" ? L.tpl.unitH! : def.unit === "kwh" ? "kWh" : "°C";
}

export type Row = {
  def: Def;
  value: number;
  base: number;
  /** Rounded to the displayed precision, so the delta matches what is on screen. */
  delta: number;
  tone: "good" | "bad" | "none";
  /** A tiny change, shown as "≈" in grey. */
  trivial: boolean;
};

const round = (v: number, d: number) => Number(v.toFixed(d));

/** Smaller than 1% of As drawn or under 2 units (0.2 for °C): noise, not a real change. */
export const isTrivial = (delta: number, base: number, def: Def) => Math.abs(delta) < (def.unit === "c" ? 0.2 : 2) || Math.abs(delta) < Math.abs(base) * 0.01;

export function rowFor(def: Def, cur: Metrics, base: Metrics, period: Period = "year"): Row {
  const value = cur[def.field];
  const b = base[def.field];
  const delta = round(round(value, def.decimals) - round(b, def.decimals), def.decimals);
  // A higher minimum only helps in winter and over the year; in summer it is neither good nor bad.
  const neutral = isTrivial(delta, b, def) || (def.id === "min" && period === "summer");
  const tone = delta === 0 || neutral ? "none" : (delta < 0) === (def.better === "lower") ? "good" : "bad";
  return { def, value, base: b, delta, tone, trivial: delta !== 0 && isTrivial(delta, b, def) };
}

export function metricsFor(data: ScenarioData, parts: PartsState, period: Period): Metrics | null {
  return data.scenarios[keyOf(parts)]?.[period] ?? null;
}

const cap = (s: string, fa: boolean) => (fa ? s : s.charAt(0).toUpperCase() + s.slice(1));
const tpl = (s: string | undefined, vars: Record<string, string>) => (s ?? "").replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");

/** The part whose flip changes the season's key metric the most, from the current state. */
export function biggestEffect(data: ScenarioData, parts: PartsState, season: Season, hasExchange: boolean, L: ScenarioLabels, fa: boolean): string | null {
  const metric = season === "summer" ? METRICS[0]! : METRICS[5]!;
  let best: { part: PartKey; off: number; on: number } | null = null;
  for (const part of PART_ORDER) {
    if (part === "exchange" && !hasExchange) continue;
    const a = metricsFor(data, { ...parts, [part]: false }, season);
    const b = metricsFor(data, { ...parts, [part]: true }, season);
    if (!a || !b) continue;
    const off = round(a[metric.field], metric.decimals);
    const on = round(b[metric.field], metric.decimals);
    if (off === on) continue;
    if (!best || Math.abs(on - off) > Math.abs(best.on - best.off)) best = { part, off, on };
  }
  if (!best) return null;
  const vars = {
    part: L.tpl[`part_${best.part}`] ?? best.part,
    off: fmtNum(best.off, metric.decimals, fa),
    on: fmtNum(best.on, metric.decimals, fa),
    arrow: fa ? "←" : "→",
    high: fmtNum(data.limits.high_c, 0, fa),
  };
  return tpl(L.tpl[season === "summer" ? "biggestSummer" : "biggestWinter"], vars);
}

/** Honest trade-offs: for each part that is on, the year-round metrics it makes worse than the same set without it. */
/** Each line has its text and, when the part lowers Studio heating + cooling overall, the net sentence (shown green). */
export type TradeoffLine = { text: string; net?: string };

export function tradeoffs(data: ScenarioData, parts: PartsState, L: ScenarioLabels, fa: boolean): TradeoffLine[] {
  const out: TradeoffLine[] = [];
  for (const part of PART_ORDER) {
    if (!parts[part]) continue;
    const without = metricsFor(data, { ...parts, [part]: false }, "year");
    const withIt = metricsFor(data, parts, "year");
    if (!without || !withIt) continue;
    for (const id of ["heat", "cool", "hot", "cold"] as MetricId[]) {
      const def = METRICS.find((m) => m.id === id)!;
      const a = round(without[def.field], def.decimals);
      const b = round(withIt[def.field], def.decimals);
      if (b - a < 2 || b - a < 0.01 * a) continue;
      if (b <= a) continue;
      const temp = part === "shade" && data.parts.shade.control === "temperature";
      const auto = part === "shade" && data.parts.shade.control === "automatic";
      const why = tpl(L.tpl[`why_${part}_${id}${auto ? "_auto" : temp ? "_temp" : ""}`] ?? L.tpl[`why_${part}_${id}`] ?? "", { setpoint: fmtNum(data.parts.shade.setpoint_c ?? 0, 0, fa) });
      let net: string | undefined;
      if (id === "heat" || id === "cool") {
        const other = id === "heat" ? "cool" : "heat";
        const odef = METRICS.find((m) => m.id === other)!;
        const oa = round(without[odef.field], odef.decimals);
        const ob = round(withIt[odef.field], odef.decimals);
        const total = round(b + ob - (a + oa), 0);
        if (total < 0 && ob < oa)
          net = tpl(L.tpl.tradeoffNet, {
            metric: tpl(L.tpl[`metric_${other}`], {}),
            other: fmtNum(ob - oa, 0, fa, true),
            net: fmtNum(total, 0, fa, true),
          }).trim();
      }
      out.push({
        text:
        tpl(L.tpl.tradeoff, {
          part: cap(L.tpl[`part_${part}`] ?? part, fa),
          metric: tpl(L.tpl[`metric_${id}`], { high: fmtNum(data.limits.high_c, 0, fa), low: fmtNum(data.limits.low_c, 0, fa) }),
          arrow: fa ? "←" : "→",
          from: fmtNum(a, def.decimals, fa),
          to: fmtNum(b, def.decimals, fa),
          unit: unitOf(def, L),
          why,
        }).trim(),
        net,
      });
    }
  }
  return out.slice(0, 4);
}

/** The compass sides of the sunspace glass that the shade covers, read from the model. */
function shadeSides(model: ModelData, L: ScenarioLabels): string {
  const sun = model.zones.find((z) => !z.conditioned)?.name;
  const names = new Set<string>();
  for (const s of model.surfaces) {
    if (s.zone !== sun || (s.kind !== "FixedWindow" && s.kind !== "Skylight")) continue;
    let [x, y, z] = [0, 0, 0];
    for (let i = 0; i < s.points.length; i++) {
      const a = s.points[i]!;
      const b = s.points[(i + 1) % s.points.length]!;
      x += (a[1] - b[1]) * (a[2] + b[2]);
      y += (a[2] - b[2]) * (a[0] + b[0]);
      z += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(x, y, z) || 1;
    if (z / l > 0.5) {
      names.add("roof");
      continue;
    }
    const az = (((Math.atan2(x, y) * 180) / Math.PI + (model.north_axis_deg || 0)) % 360 + 360) % 360;
    names.add(az >= 315 || az < 45 ? "north" : az < 135 ? "east" : az < 225 ? "south" : "west");
  }
  const order = ["south", "west", "east", "north", "roof"] as const;
  const list = order.filter((k) => names.has(k)).map((k) => L.sides[k]);
  if (list.length < 2) return list.join("");
  return `${list.slice(0, -1).join(L.lang === "fa" ? "، " : ", ")} ${L.tpl.and} ${list[list.length - 1]}`;
}

/** One line per part that is on: what it is, with the real sizes and settings. */
export function sizeLines(data: ScenarioData, model: ModelData, parts: PartsState, season: Season, current: Metrics | null, ventName: string, L: ScenarioLabels): { part: PartKey; text: string }[] {
  const fa = L.lang === "fa";
  const n = (v: number, d = 0) => fmtNum(v, d, fa);
  const p = data.parts;
  const lines: { part: PartKey; text: string }[] = [];
  if (parts.barrels)
    lines.push({
      part: "barrels",
      text: tpl(L.tpl.sizeBarrels, { count: n(p.barrels.count), liters: n(p.barrels.liters_each), diam: n(p.barrels.diameter_m, 2) }),
    });
  const dates = (a: string, b: string) => (a === "01-01" && b === "12-31" ? L.tpl.allYear! : tpl(L.tpl.datesRange, { from: fmtDate(a, L), to: fmtDate(b, L) }));
  const hoursOf = (h: [number, number]) => (h[0] === 0 && h[1] === 24 ? L.tpl.allDay! : tpl(L.tpl.hoursRange, { h0: fmtHour(h[0], fa), h1: fmtHour(h[1], fa) }));
  if (parts.shade) {
    const byTemp = p.shade.control === "temperature" && p.shade.setpoint_c !== undefined;
    const auto = p.shade.control === "automatic" && p.shade.setpoint_c !== undefined;
    lines.push({
      part: "shade",
      text: tpl(L.tpl[auto ? "sizeShadeAuto" : byTemp ? "sizeShadeTemp" : "sizeShade"], {
        need: n(p.shade.room_heat_need_c ?? 0),
        hard: n(p.shade.hard_limit_c ?? 0),
        area: n(p.shade.glass_m2, 1),
        sides: shadeSides(model, L),
        pct: n(Math.round(p.shade.transmittance * 100)),
        setpoint: n(p.shade.setpoint_c ?? 0),
        dates: dates(p.shade.start, p.shade.end),
        hours: hoursOf(p.shade.hours),
      }),
    });
  }
  if (parts.vent) {
    const minOut = p.vent.min_outdoor_c;
    lines.push({
      part: "vent",
      text:
        tpl(L.tpl.sizeVent, {
          name: ventName,
          area: n(p.vent.area_m2, 3),
          above: n(p.vent.threshold_c),
          delta: n(p.vent.delta_c),
          dates: p.vent.season_mode === "all_year" ? L.tpl.allYear! : dates(p.vent.start, p.vent.end),
          hours: hoursOf(p.vent.hours),
        }) +
        (minOut !== undefined && minOut > -50 ? ` ${tpl(L.tpl.sizeVentMin, { min: n(minOut) })}` : "") +
        (p.vent.keep_heat_for_room ? ` ${tpl(L.tpl.sizeVentKeep, { need: n(p.vent.keep_heat_below_c ?? 0) })}` : ""),
    });
  }
  if (parts.exchange)
    lines.push({
      part: "exchange",
      text: tpl(L.tpl.sizeExchange, {
        flow: n(p.exchange.flow_m3s, 2),
        delta: n(p.exchange.delta_c),
        max: n(p.exchange.max_c),
        when: p.exchange.season === "all_year" ? L.tpl.allYear! : tpl(L.tpl.datesRange, { from: fmtDate(p.exchange.start, L), to: fmtDate(p.exchange.end, L) }),
        hours: n(current?.exchange_h ?? 0),
        season: season === "summer" ? L.tpl.seasonSummer! : L.tpl.seasonWinter!,
      }),
    });
  return lines;
}

export type Compare = { id: "hot" | "energy"; from: number; to: number; tone: "good" | "bad" | "none" };

/** Optimized against the tutorial settings for the same switches, over the whole year: hot hours and Studio heating + cooling. */
export function compareYear(opt: ScenarioData, tut: ScenarioData, parts: PartsState): Compare[] {
  const a = metricsFor(tut, parts, "year");
  const b = metricsFor(opt, parts, "year");
  if (!a || !b) return [];
  const out: Compare[] = [];
  const add = (id: Compare["id"], from: number, to: number, decimals: number) => {
    const f = round(from, decimals);
    const t = round(to, decimals);
    if (f === t) return;
    out.push({ id, from: f, to: t, tone: t < f ? "good" : "bad" });
  };
  add("hot", a.hot_h, b.hot_h, 0);
  add("energy", a.heat_kwh + a.cool_kwh, b.heat_kwh + b.cool_kwh, 0);
  return out;
}
