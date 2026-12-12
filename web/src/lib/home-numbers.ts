import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The yearly numbers of one simulated run (`year` in the scenario JSON). */
export type YearMetrics = {
  hot_h: number;
  cold_h: number;
  band_h: number;
  peak_c: number;
  min_c: number;
  heat_kwh: number;
  cool_kwh: number;
};

type Scenarios = {
  limits: { high_c: number; low_c: number; band_c: [number, number] };
  scenarios: Record<string, { year: YearMetrics }>;
};

function read(file: string): Scenarios {
  return JSON.parse(readFileSync(join(process.cwd(), "data", "models", file), "utf8")) as Scenarios;
}

function pick(data: Scenarios, key: string, file: string): YearMetrics {
  const year = data.scenarios[key]?.year;
  if (!year) throw new Error(`${file} has no scenario ${key}`);
  return year;
}

/** Heating plus cooling in kWh, summed in tenths so the total is exact. */
export function energy(m: YearMetrics): number {
  return (Math.round(m.heat_kwh * 10) + Math.round(m.cool_kwh * 10)) / 10;
}

/**
 * The home page's before and after, read at build time: Studio 01 in Rasht,
 * as drawn (`b0s0v0x0`), with the tutorial settings (`b1s1v1x0`) and with the
 * recommended automatic settings (`b1s1v1x1` of the optimized run).
 */
export function homeNumbers() {
  const scenarios = read("studio-01-scenarios.json");
  const optimized = read("studio-01-optimized.json");
  return {
    limits: scenarios.limits,
    without: pick(scenarios, "b0s0v0x0", "studio-01-scenarios.json"),
    tutorial: pick(scenarios, "b1s1v1x0", "studio-01-scenarios.json"),
    barrelsShade: pick(scenarios, "b1s1v0x0", "studio-01-scenarios.json"),
    windowOnly: pick(scenarios, "b0s0v1x0", "studio-01-scenarios.json"),
    with: pick(optimized, "b1s1v1x1", "studio-01-optimized.json"),
  };
}
