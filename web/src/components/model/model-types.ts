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
export type PartId = "glass" | "vent" | "barrels" | "shade" | "sun" | `zone:${string}`;

export type PartText = { name: string; desc: string };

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
  /** "rtl" for Persian: text in overlays only; the scene is direction-neutral. */
  dir: "ltr" | "rtl";
  figure: string;
  hint: string;
  zoomIn: string;
  zoomOut: string;
  reset: string;
  sun: string;
  grid: string;
  unavailable: string;
  parts: { glass: PartText; vent: PartText; barrels: PartText; shade: PartText; sun: PartText };
};

export type HoverInfo = { part: PartId; x: number; y: number };

export type SceneHandle = {
  setLab(on: boolean): void;
  setRoof(on: boolean): void;
  setHighlight(part: PartId | null): void;
  /** Screen position (px, relative to the stage) of a part's anchor, or null. */
  anchorOf(part: PartId): { x: number; y: number } | null;
  zoomBy(factor: number): void;
  reset(): void;
  dispose(): void;
};
