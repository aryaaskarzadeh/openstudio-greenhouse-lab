import type { Locale } from "@/lib/i18n";
import { countryName, getWorldIndex, placeName } from "@/lib/world";

const labels = {
  en: ["City", "Mean outdoors", "Hours above 35 °C", "Hours at 10–30 °C", "Peak °C", "Room cooling kWh", "Room heating kWh"],
  fa: ["شهر", "میانگین بیرون", "ساعات بالای ۳۵ درجه", "ساعات ۱۰ تا ۳۰ درجه", "بیشینه (°C)", "سرمایش اتاق (kWh)", "گرمایش اتاق (kWh)"],
} as const;

/** Every simulated city: without → with Greenhouse Lab, from web/data/world/index.json. */
export function WorldTable({ lang = "en" }: { lang?: Locale }) {
  const { cities } = getWorldIndex();
  const n = (v: number, d = 0) =>
    v.toLocaleString(lang === "fa" ? "fa-IR" : "en", { maximumFractionDigits: d, minimumFractionDigits: d });
  const pair = (a: number, b: number, d = 0) => (
    <span dir="ltr" className="whitespace-nowrap tabular-nums">
      <span className="text-fd-muted-foreground">{n(a, d)}</span> → <strong className="font-semibold">{n(b, d)}</strong>
    </span>
  );

  return (
    <div className="not-prose my-6 overflow-x-auto rounded-xl border border-fd-border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-fd-muted/60 text-xs text-fd-muted-foreground">
          <tr>
            {labels[lang].map((l) => (
              <th key={l} className="px-3 py-2 text-start font-medium">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cities.map((c) => (
            <tr key={c.key} className="border-t border-fd-border">
              <td className="px-3 py-2">
                <span className="font-medium">{placeName(c.key, lang)}</span>
                <span className="block text-xs text-fd-muted-foreground">{countryName(c.country, lang)}</span>
              </td>
              <td className="px-3 py-2 tabular-nums" dir="ltr">{n(c.outdoor_mean, 1)} °C</td>
              <td className="px-3 py-2">{pair(c.without.hours_above_35, c.with.hours_above_35)}</td>
              <td className="px-3 py-2">{pair(c.without.hours_10_30, c.with.hours_10_30)}</td>
              <td className="px-3 py-2">{pair(c.without.sun_max, c.with.sun_max, 1)}</td>
              <td className="px-3 py-2">{pair(c.without.cooling_kwh, c.with.cooling_kwh)}</td>
              <td className="px-3 py-2">{pair(c.without.heating_kwh, c.with.heating_kwh)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
