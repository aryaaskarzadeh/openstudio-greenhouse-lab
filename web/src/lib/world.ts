import { readFileSync } from "node:fs";
import { join } from "node:path";
import { geoEqualEarth, geoMercator, geoPath } from "d3-geo";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import type { Locale } from "./i18n";

/*
 * The world comparison: Studio 01 simulated without and with Greenhouse Lab in
 * cities around the world (`tools/world/run_world.py`). The index and the
 * first city are read at build time; other cities load as JSON on demand from
 * `/world/<key>.json`.
 */

export type Annual = {
  sun_max: number;
  sun_min: number;
  hours_above_35: number;
  hours_below_5: number;
  hours_10_30: number;
  heating_kwh: number;
  cooling_kwh: number;
};

export type Monthly = Record<
  "sun_mean" | "sun_max" | "sun_min" | "above_35" | "below_5" | "heat" | "cool",
  number[]
>;

export type Case = { annual: Annual; monthly: Monthly; daily_max: number[]; daily_min: number[] };

export type Week = { start: number; out: number[]; without: number[]; with: number[] };

export type Season = { start: string; end: string; months: number } | null;

export type CityDetail = {
  key: string;
  label: string;
  location: { city: string; country: string; lat: number; lon: number; elevation: number };
  outdoor: {
    monthly_mean: number[];
    annual_mean: number;
    max: number;
    min: number;
    daily_max: number[];
    daily_min: number[];
  };
  settings: {
    vent: Season;
    shade: Season;
    mass: { mass_type: string; count: number; liters_each: number; diameter_m: number };
  };
  without: Case;
  with: Case;
  weeks: { hot: Week; cold: Week };
};

export type CitySummary = {
  key: string;
  label: string;
  country: string;
  lat: number;
  lon: number;
  outdoor_mean: number;
  without: Annual;
  with: Annual;
  source: string;
};

export type WorldIndex = {
  model: string;
  assumptions: {
    room_ach: number;
    sunspace_ach: number;
    floor: string;
    vent_month_mean_c: number;
    shade_month_mean_c: number;
  };
  weather: string;
  cities: CitySummary[];
};

const dataDir = join(process.cwd(), "data", "world");

export function getWorldIndex(): WorldIndex {
  return JSON.parse(readFileSync(join(dataDir, "index.json"), "utf8")) as WorldIndex;
}

export function getCity(key: string): CityDetail {
  return JSON.parse(readFileSync(join(dataDir, `${key}.json`), "utf8")) as CityDetail;
}

/** City and country names in each language. */
export const placeNames: Record<string, { en: string; fa: string }> = {
  rasht: { en: "Rasht", fa: "رشت" },
  tehran: { en: "Tehran", fa: "تهران" },
  tabriz: { en: "Tabriz", fa: "تبریز" },
  mashhad: { en: "Mashhad", fa: "مشهد" },
  isfahan: { en: "Isfahan", fa: "اصفهان" },
  shiraz: { en: "Shiraz", fa: "شیراز" },
  yazd: { en: "Yazd", fa: "یزد" },
  "bandar-abbas": { en: "Bandar Abbas", fa: "بندرعباس" },
  almeria: { en: "Almería", fa: "آلمریا" },
  amsterdam: { en: "Amsterdam", fa: "آمستردام" },
  london: { en: "London", fa: "لندن" },
  moscow: { en: "Moscow", fa: "مسکو" },
  beijing: { en: "Beijing", fa: "پکن" },
  "new-delhi": { en: "New Delhi", fa: "دهلی نو" },
  dubai: { en: "Dubai", fa: "دبی" },
  cairo: { en: "Cairo", fa: "قاهره" },
  nairobi: { en: "Nairobi", fa: "نایروبی" },
  denver: { en: "Denver", fa: "دنور" },
  toronto: { en: "Toronto", fa: "تورنتو" },
  "sao-paulo": { en: "São Paulo", fa: "سائوپائولو" },
  sydney: { en: "Sydney", fa: "سیدنی" },
};

export const countryNames: Record<string, { en: string; fa: string }> = {
  IRN: { en: "Iran", fa: "ایران" },
  ESP: { en: "Spain", fa: "اسپانیا" },
  NLD: { en: "Netherlands", fa: "هلند" },
  GBR: { en: "United Kingdom", fa: "بریتانیا" },
  RUS: { en: "Russia", fa: "روسیه" },
  CHN: { en: "China", fa: "چین" },
  IND: { en: "India", fa: "هند" },
  ARE: { en: "United Arab Emirates", fa: "امارات" },
  EGY: { en: "Egypt", fa: "مصر" },
  KEN: { en: "Kenya", fa: "کنیا" },
  USA: { en: "United States", fa: "آمریکا" },
  CAN: { en: "Canada", fa: "کانادا" },
  BRA: { en: "Brazil", fa: "برزیل" },
  AUS: { en: "Australia", fa: "استرالیا" },
};

export function placeName(key: string, lang: Locale) {
  return placeNames[key]?.[lang] ?? key;
}

export function countryName(code: string, lang: Locale) {
  return countryNames[code]?.[lang] ?? code;
}

export const MAP_WIDTH = 640;
export const MAP_HEIGHT = 312;
export const INSET_WIDTH = 210;
export const INSET_HEIGHT = 150;

/** Land outlines (Natural Earth 110 m, public domain) and the cities, projected. */
export function worldMap(cities: CitySummary[]) {
  const topology = land110 as unknown as Topology<{ land: GeometryCollection }>;
  const land = feature(topology, topology.objects.land) as FeatureCollection<Polygon | MultiPolygon>;
  const projection = geoEqualEarth().fitExtent(
    [
      [4, 4],
      [MAP_WIDTH - 4, MAP_HEIGHT - 4],
    ],
    { type: "Sphere" },
  );
  const path = geoPath(projection);
  // Iran in detail: its cities sit too close together at world scale.
  const iranBox = {
    type: "Feature" as const,
    properties: {},
    geometry: {
      type: "Polygon" as const,
      coordinates: [[[43.5, 24.5], [64, 24.5], [64, 40], [43.5, 40], [43.5, 24.5]]],
    },
  };
  const inset = geoMercator()
    .fitExtent(
      [
        [6, 6],
        [INSET_WIDTH - 6, INSET_HEIGHT - 6],
      ],
      iranBox,
    )
    .clipExtent([
      [0, 0],
      [INSET_WIDTH, INSET_HEIGHT],
    ]);
  const insetPath = geoPath(inset);
  const iran = cities.filter((c) => c.country === "IRN");
  return {
    inset: {
      land: insetPath(land) ?? "",
      points: Object.fromEntries(
        iran.map((c) => {
          const [x, y] = inset([c.lon, c.lat]) ?? [0, 0];
          return [c.key, [Math.round(x * 10) / 10, Math.round(y * 10) / 10]];
        }),
      ) as Record<string, [number, number]>,
      width: INSET_WIDTH,
      height: INSET_HEIGHT,
    },
    sphere: path({ type: "Sphere" }) ?? "",
    land: path(land) ?? "",
    points: Object.fromEntries(
      cities.map((c) => {
        const [x, y] = projection([c.lon, c.lat]) ?? [0, 0];
        return [c.key, [Math.round(x * 10) / 10, Math.round(y * 10) / 10]];
      }),
    ) as Record<string, [number, number]>,
  };
}
