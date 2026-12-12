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
    shade: "Shade on fixed glass",
    north: "N",
    area: "The building as drawn. Switch on Greenhouse Lab to see what the measures add.",
    conditioned: "heated and cooled",
    free: "free-running",
    zones: { Sunspace: "Sunspace", Studio: "Studio", "Back zone": "Back zone" },
    dir: "ltr",
    figure: "Interactive 3D model of the building",
    hint: "Drag to turn · click, then scroll or pinch to zoom · arrow keys work too",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    reset: "Reset view",
    sun: "Winter sun",
    grid: "grid 1 m",
    unavailable: "3D view is not available on this device. Showing a drawing.",
    parts: {
      glass: { name: "Fixed glass", desc: "Glazing that does not open. It admits sun and holds the heat in." },
      vent: { name: "Vent", desc: "The operable glazing. With Greenhouse Lab it opens outward by 35° to let heat out." },
      barrels: { name: "Water barrels", desc: "Four 200 L barrels along the back wall store the day's heat as thermal mass." },
      shade: { name: "Exterior shade screen", desc: "A roller screen outside the fixed glass, run in summer. It lets about 10% of the sun through, so the heat stays outside the glass." },
      sun: { name: "Winter sun", desc: "Low sun from the south-south-east, 40° above the horizon." },
    },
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
    dir: "rtl",
    figure: "مدل سه‌بعدی تعاملی ساختمان",
    hint: "برای چرخاندن بکشید · کلیک کنید و با چرخ ماوس یا دو انگشت بزرگ و کوچک کنید · کلیدهای جهت‌دار هم کار می‌کنند",
    zoomIn: "بزرگ‌نمایی",
    zoomOut: "کوچک‌نمایی",
    reset: "بازنشانی دید",
    sun: "آفتاب زمستان",
    grid: "شبکه ۱ متر",
    unavailable: "نمای سه‌بعدی روی این دستگاه در دسترس نیست. نقشه نمایش داده می‌شود.",
    parts: {
      glass: { name: "شیشهٔ ثابت", desc: "شیشه‌ای که باز نمی‌شود. آفتاب را می‌گذراند و گرما را نگه می‌دارد." },
      vent: { name: "بازشو", desc: "شیشهٔ بازشونده. با Greenhouse Lab ۳۵ درجه به بیرون باز می‌شود تا گرما خارج شود." },
      barrels: { name: "بشکه‌های آب", desc: "چهار بشکهٔ ۲۰۰ لیتری کنار دیوار پشتی، گرمای روز را به‌صورت جرم حرارتی ذخیره می‌کنند." },
      shade: { name: "سایه‌بان بیرونی (پردهٔ غلتکی)", desc: "پردهٔ غلتکی بیرون شیشهٔ ثابت که در تابستان پایین می‌آید. حدود ۱۰٪ آفتاب را عبور می‌دهد، پس گرما پشت شیشه می‌ماند." },
      sun: { name: "آفتاب زمستان", desc: "آفتاب کم‌ارتفاع از جنوب‌جنوب‌شرقی، ۴۰ درجه بالای افق." },
    },
  },
} as const;

/** A model's geometry, exported from its OSM by tools/models/export_geometry.rb. */
export function ModelView({ model, lang = "en" }: { model: keyof typeof models; lang?: Locale }) {
  const data = JSON.parse(readFileSync(join(process.cwd(), "data", "models", `${model}.json`), "utf8")) as ModelData;
  const t = text[lang];
  const labels: ViewerLabels = {
    ...t,
    dir: t.dir,
    title: models[model][lang],
    vent: models[model].vent[lang],
    zones: { ...t.zones },
    parts: {
      glass: { ...t.parts.glass },
      vent: { name: models[model].vent[lang], desc: t.parts.vent.desc },
      barrels: { ...t.parts.barrels },
      shade: { ...t.parts.shade },
      sun: { ...t.parts.sun },
    },
  };
  return <ModelViewer model={data} labels={labels} />;
}
