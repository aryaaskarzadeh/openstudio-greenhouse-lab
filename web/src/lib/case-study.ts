import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The public Studio 01 teaching run (Rasht, March 5–7), read at build time
 * from `site/study.json`, the same data as the 72-hour report.
 */
export type CaseStudy = {
  dates: string[];
  outdoor: number[];
  sunspace: number[];
  vent: number[];
  peak: { index: number; sunspace: number; outdoor: number; vent: number };
  limit: number;
};

type Study = {
  periods: {
    dates: string[];
    outside: number[];
    zones: { name: string; temp: number[]; vent: (number | null)[] }[];
  }[];
  high: number;
};

let cached: CaseStudy | undefined;

export function getCaseStudy(): CaseStudy {
  if (cached) return cached;
  const file = join(process.cwd(), "..", "site", "study.json");
  const study = JSON.parse(readFileSync(file, "utf8")) as Study;
  const period = study.periods[0];
  const zone = period.zones.find((z) => z.name === "SUNSPACE") ?? period.zones[0];
  const sunspace = zone.temp;
  const index = sunspace.indexOf(Math.max(...sunspace));

  cached = {
    dates: period.dates,
    outdoor: period.outside,
    sunspace,
    vent: zone.vent.map((v) => v ?? 0),
    peak: {
      index,
      sunspace: sunspace[index],
      outdoor: period.outside[index],
      vent: zone.vent[index] ?? 0,
    },
    limit: study.high,
  };
  return cached;
}

/**
 * Annual results of the two saved Studio 01 runs that differ only in the
 * summer vent's start date (README, "Studio 01 lesson validation").
 */
export const ventStartRuns = {
  june: { hoursAbove: 1647, atPeakHour: 55.13 },
  march: { hoursAbove: 1225, atPeakHour: 36.3 },
} as const;
