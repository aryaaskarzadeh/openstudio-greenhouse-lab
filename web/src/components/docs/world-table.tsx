import type { Locale } from "@/lib/i18n";
import { countryName, getWorldIndex, placeName } from "@/lib/world";
import { WorldTableView, type WorldColumn } from "@/components/docs/world-table-view";

const labels = {
  en: { city: "City", outdoor: "Mean outdoors", cols: ["Hours above 35 °C", "Hours at 10–30 °C", "Peak °C", "Room cooling kWh", "Room heating kWh"] },
  fa: { city: "شهر", outdoor: "میانگین بیرون", cols: ["ساعات بالای ۳۵ درجه", "ساعات ۱۰ تا ۳۰ درجه", "بیشینه (°C)", "سرمایش اتاق (kWh)", "گرمایش اتاق (kWh)"] },
} as const;

/**
 * Every simulated city: without → with Greenhouse Lab, from web/data/world/index.json.
 * Columns sort on click; the pill is the change (green when it improves).
 */
export function WorldTable({ lang = "en" }: { lang?: Locale }) {
  const { cities } = getWorldIndex();
  const l = labels[lang];
  const spec = [
    { digits: 0, lowerIsBetter: true },
    { digits: 0, lowerIsBetter: false },
    { digits: 1, lowerIsBetter: true },
    { digits: 0, lowerIsBetter: true },
    { digits: 0, lowerIsBetter: true },
  ];
  const columns: WorldColumn[] = spec.map((s, i) => ({ ...s, label: l.cols[i] }));
  const rows = cities.map((c) => ({
    key: c.key,
    name: placeName(c.key, lang),
    country: countryName(c.country, lang),
    outdoor: c.outdoor_mean,
    pairs: [
      [c.without.hours_above_35, c.with.hours_above_35],
      [c.without.hours_10_30, c.with.hours_10_30],
      [c.without.sun_max, c.with.sun_max],
      [c.without.cooling_kwh, c.with.cooling_kwh],
      [c.without.heating_kwh, c.with.heating_kwh],
    ] as [number, number][],
  }));
  return <WorldTableView rows={rows} columns={columns} cityLabel={l.city} outdoorLabel={l.outdoor} locale={lang === "fa" ? "fa-IR" : "en"} />;
}
