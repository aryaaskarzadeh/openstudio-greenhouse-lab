import { readFileSync } from "node:fs";
import { join } from "node:path";

type L10n = { en: string; fa: string };

/** A template shown on the landing page: its name, cover and crop, in both languages. */
export type HomeTemplate = { id: string; name: L10n; cover: L10n; crop: L10n };

/** The templates for growers that the landing page shows, by id in `templates/catalog.json`. */
const shown = ["T02", "T05", "T08", "T10"];

export function homeTemplates(): HomeTemplate[] {
  const file = join(process.cwd(), "..", "templates", "catalog.json");
  const all = (JSON.parse(readFileSync(file, "utf8")) as {
    templates: (Omit<HomeTemplate, "cover" | "crop"> & { cover: L10n | null; crop: L10n | null })[];
  }).templates;
  return shown.map((id) => {
    const t = all.find((q) => q.id === id);
    if (!t?.cover || !t.crop) throw new Error(`templates/catalog.json has no template ${id} with a cover and crop`);
    return { id: t.id, name: t.name, cover: t.cover, crop: t.crop };
  });
}
