import type { Dictionary } from "@/lib/dictionary";
import type { Locale } from "@/lib/i18n";
import { countryNames, getCity, getWorldIndex, placeNames } from "@/lib/world";
import { WorldExplorer } from "./world-explorer";

/**
 * The climate explorer with its data read at build time: every city's
 * summary and the first city in full. Other cities load on demand.
 */
export function ExplorerSection({ lang, t, first = "rasht" }: { lang: Locale; t: Dictionary["explorer"]; first?: string }) {
  const index = getWorldIndex();

  return <WorldExplorer lang={lang} t={t} cities={index.cities} initial={getCity(first)} places={placeNames} countries={countryNames} />;
}
