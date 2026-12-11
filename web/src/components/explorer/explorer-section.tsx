import type { Dictionary } from "@/lib/dictionary";
import type { Locale } from "@/lib/i18n";
import {
  countryNames,
  getCity,
  getWorldIndex,
  MAP_HEIGHT,
  MAP_WIDTH,
  placeNames,
  worldMap,
} from "@/lib/world";
import { WorldExplorer } from "./world-explorer";

/**
 * The climate explorer with its data read at build time: every city's
 * summary, the first city in full, and the world map already projected.
 */
export function ExplorerSection({ lang, t, first = "rasht" }: { lang: Locale; t: Dictionary["explorer"]; first?: string }) {
  const index = getWorldIndex();
  const map = worldMap(index.cities);

  return (
    <WorldExplorer
      lang={lang}
      t={t}
      cities={index.cities}
      initial={getCity(first)}
      map={{ ...map, width: MAP_WIDTH, height: MAP_HEIGHT }}
      places={placeNames}
      countries={countryNames}
    />
  );
}
