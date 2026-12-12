export type ModelSurface = {
  name: string;
  zone: string;
  kind: string;
  boundary: string;
  points: [number, number, number][];
  construction?: string;
};

export type ModelData = {
  north_axis_deg: number;
  zones: { name: string; floor_area_m2: number; conditioned: boolean }[];
  surfaces: ModelSurface[];
};

/** A thing the visitor can hover: a building part, or a zone ("zone:<name>"). */
export type PartId = "glass" | "vent" | "barrels" | "shade" | "transfer" | "sun" | `zone:${string}`;

export type PartText = { name: string; desc: string };

export type Season = "winter" | "summer";

/** Which Greenhouse Lab parts are switched on. */
export type PartsState = { barrels: boolean; shade: boolean; vent: boolean; exchange: boolean };

export type Metrics = {
  hot_h: number;
  cold_h: number;
  band_h: number;
  peak_c: number;
  min_c: number;
  mean_c: number;
  heat_kwh: number;
  cool_kwh: number;
  exchange_h: number;
};

export type Period = "year" | "winter" | "summer";

/** Which settings the numbers and the drawing follow: the tutorial's, or the tuned ones. */
export type ProfileId = "tutorial" | "optimized";

/** What the 3D scene needs to know about a profile. */
export type SceneProfile = {
  /** Water barrels shown. */
  barrels: number;
  /** Vent clear area over gross glass area (0.25 tutorial, 0.75 optimized); sets how far it swings. */
  ventFraction: number;
  /** Share of the summer swing the vent shows in winter (0 when it is closed in winter). */
  ventWinter: number;
  /** Winter exchange flow each way, m3/s: more flow, more and faster arrows. */
  flow: number;
};

/** data/models/<model>-scenarios.json, made by tools/models/run_scenarios.py. */
export type ScenarioData = {
  model: string;
  weather: string;
  engine: string;
  limits: { high_c: number; low_c: number; band_c: [number, number] };
  seasons: { winter: string[]; summer: string[] };
  parts: {
    barrels: { count: number; liters_each: number; diameter_m: number };
    shade: { glass_m2: number; transmittance: number; start: string; end: string; hours: [number, number]; control?: "schedule" | "temperature" | "automatic"; setpoint_c?: number; room_heat_need_c?: number; hard_limit_c?: number; year_round?: boolean };
    vent: { window: string; area_m2: number; open_fraction: number; threshold_c: number; delta_c: number; start: string; end: string; hours: [number, number]; min_outdoor_c?: number; season_mode?: "dates" | "all_year"; keep_heat_for_room?: boolean; keep_heat_below_c?: number };
    exchange: { flow_m3s: number; delta_c: number; max_c: number; start: string; end: string; season?: "dates" | "all_year" };
  };
  /** Keyed b{0|1}s{0|1}v{0|1}x{0|1}. */
  scenarios: Record<string, Record<Period, Metrics>>;
};

/** Text of the switches and the numbers panel, for one language. */
export type ScenarioLabels = {
  lang: "en" | "fa";
  switches: { label: string; barrels: string; shade: string; vent: string; exchange: string };
  presets: { custom: string; optimized: string };
  profile: { label: string; tutorial: string; optimized: string };
  panel: {
    title: string;
    thisSeason: string;
    wholeYear: string;
    winterMonths: string;
    summerMonths: string;
    rows: { hot: string; cold: string; band: string; peak: string; min: string; heat: string; cool: string };
    vsDrawn: string;
    baseline: string;
    noChange: string;
    allNumbers: string;
    allNumbersHref: string;
    sizes: string;
    details: string;
    tradeoffs: string;
    finePrint: string;
    findHref: string;
    find: string;
  };
  /** Sentence and size templates use {tokens}; see model-scenarios.ts. */
  tpl: Record<string, string>;
  months: string[];
  /** Compass names, for the sides the shade covers. */
  sides: { south: string; west: string; east: string; north: string; roof: string };
};

export type ViewerLabels = {
  /** Present when the model has scenario data: the switches and the numbers panel. */
  sc?: ScenarioLabels;
  title: string;
  without: string;
  with: string;
  roof: string;
  drag: string;
  zones: Record<string, string>;
  barrels: string;
  /** The barrels' label and tooltip text when the optimized profile is active. */
  barrelsOptimized?: { label: string; desc: string };
  /** The shade and vent tooltip text when the optimized profile is active (read from its JSON). */
  shadeOptimized?: { desc: string };
  ventOptimized?: { desc: string };
  shade: string;
  vent: string;
  north: string;
  conditioned: string;
  free: string;
  /** "rtl" for Persian: text in overlays only; the scene is direction-neutral. */
  dir: "ltr" | "rtl";
  figure: string;
  hint: string;
  zoomIn: string;
  zoomOut: string;
  reset: string;
  /** The sun's label tag in winter and in summer. */
  sun: string;
  sunSummer: string;
  season: { label: string; winter: string; summer: string };
  /** The dates of the two sun-path arcs. */
  dates: { winter: string; summer: string };
  transfer: string;
  warmIn: string;
  coolBack: string;
  /** One line under the canvas: what the model shows now. */
  captions: { drawn: string; winter: string; winterExchange: string; summer: string };
  grid: string;
  unavailable: string;
  parts: { glass: PartText; vent: PartText; barrels: PartText; shade: PartText; transfer: PartText; sun: PartText; sunSummer: PartText };
};

export type HoverInfo = { part: PartId; x: number; y: number };

export type SceneHandle = {
  setParts(parts: PartsState): void;
  setRoof(on: boolean): void;
  setSeason(season: Season): void;
  setProfile(profile: SceneProfile, barrelsLabel: string): void;
  setHighlight(part: PartId | null): void;
  /** Screen position (px, relative to the stage) of a part's anchor, or null. */
  anchorOf(part: PartId): { x: number; y: number } | null;
  zoomBy(factor: number): void;
  reset(): void;
  dispose(): void;
};
