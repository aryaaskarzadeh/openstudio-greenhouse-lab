import type { Locale } from "@/lib/i18n";
import { getWeatherIndex } from "@/lib/weather";
import { WeatherFinder } from "@/components/docs/weather-finder";

/**
 * Search and download TMYx weather files, from web/data/weather/stations.json.
 * English lists stations by name; Persian lists Iran first.
 */
export function WeatherFiles({ lang = "en" }: { lang?: Locale }) {
  const index = getWeatherIndex();
  const collator = new Intl.Collator(lang === "fa" ? "fa" : "en");
  const stations = [...index.stations].sort((a, b) => {
    if (lang === "fa") {
      const iran = Number(b.country === "IRN") - Number(a.country === "IRN");
      if (iran) return iran;
    }
    return collator.compare(a.name[lang], b.name[lang]);
  });
  return <WeatherFinder lang={lang} stations={stations} checked={index.checked} />;
}
