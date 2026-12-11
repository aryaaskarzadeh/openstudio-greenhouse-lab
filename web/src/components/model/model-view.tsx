import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locale } from "@/lib/i18n";
import { type ModelData, ModelViewer, type ViewerLabels } from "./model-viewer";

const models = {
  "studio-01": { en: "Studio 01, the tutorial model", fa: "استودیو ۰۱، مدل آموزشی", vent: { en: "East Vent", fa: "بازشوی شرقی" } },
  "bestest-960": { en: "ASHRAE 140 Case 960 (BESTEST)", fa: "ASHRAE 140 Case 960 (BESTEST)", vent: { en: "Sunspace vent", fa: "بازشوی گلخانه" } },
} as const;

const text = {
  en: {
    without: "As drawn",
    with: "With Greenhouse Lab",
    roof: "Roof",
    drag: "Drag to turn the model",
    barrels: "4 × 200 L water",
    shade: "shade on fixed glass",
    north: "N",
    area: "The building as drawn. Switch on Greenhouse Lab to see what the measures add.",
    conditioned: "heated and cooled",
    free: "free-running",
    zones: { Sunspace: "Sunspace", Studio: "Studio", "Back zone": "Back zone" },
  },
  fa: {
    without: "بدون تغییر",
    with: "با Greenhouse Lab",
    roof: "سقف",
    drag: "برای چرخاندن مدل بکشید",
    barrels: "۴ بشکهٔ ۲۰۰ لیتری آب",
    shade: "سایه‌بان شیشهٔ ثابت",
    north: "N",
    area: "ساختمان بدون تغییر. Greenhouse Lab را روشن کنید تا افزوده‌های مژرها را ببینید.",
    conditioned: "با گرمایش و سرمایش",
    free: "بدون سیستم",
    zones: { Sunspace: "گلخانه", Studio: "اتاق", "Back zone": "زون پشتی" },
  },
} as const;

/** A model's geometry, exported from its OSM by tools/models/export_geometry.rb. */
export function ModelView({ model, lang = "en" }: { model: keyof typeof models; lang?: Locale }) {
  const data = JSON.parse(readFileSync(join(process.cwd(), "data", "models", `${model}.json`), "utf8")) as ModelData;
  const t = text[lang];
  const labels: ViewerLabels = { ...t, title: models[model][lang], vent: models[model].vent[lang], zones: { ...t.zones } };
  return <ModelViewer model={data} labels={labels} />;
}
