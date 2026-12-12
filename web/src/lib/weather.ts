import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * The weather-file index: curated TMYx stations on climate.onebuilding.org,
 * written by `tools/weather/build_index.py`. The site links to the official
 * files and hosts no copies.
 */

export type L10n = { en: string; fa: string };

export type WeatherDownload = { period: string; url: string };

export type WeatherStation = {
  id: string;
  name: L10n;
  country: string;
  country_name: L10n;
  province: L10n | null;
  region: string;
  explorer: string | null;
  station: string;
  wmo: string;
  lat: number;
  lon: number;
  tz: number;
  elevation: number;
  files: string[];
  epw_bytes: number;
  climate_zone: string | null;
  koppen: string | null;
  hdd18: number | null;
  cdd18: number | null;
  heating_db: number | null;
  cooling_db: number | null;
  zip_bytes: number;
  page: string;
  downloads: WeatherDownload[];
};

export type WeatherIndex = {
  schema: number;
  checked: string;
  dataset: string;
  source: { name: string; url: string; authors: string; citation: string; terms: string };
  stations: WeatherStation[];
};

export function getWeatherIndex(): WeatherIndex {
  return JSON.parse(readFileSync(join(process.cwd(), "data", "weather", "stations.json"), "utf8")) as WeatherIndex;
}
