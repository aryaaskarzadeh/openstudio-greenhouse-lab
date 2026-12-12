import { readFileSync } from "node:fs";
import { join } from "node:path";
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

/** Measure arguments of the recommended automatic profile, the same for every city. */
export type WorldSettings = {
  profile: string;
  barrels: Record<string, unknown>;
  shade: Record<string, unknown>;
  vent: Record<string, unknown>;
  exchange: Record<string, unknown>;
};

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
  settings: WorldSettings;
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
    profile: string;
    settings: Omit<WorldSettings, "profile">;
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
