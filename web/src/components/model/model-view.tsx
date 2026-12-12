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
    sunSummer: "Summer sun",
    season: { label: "Season", winter: "Winter", summer: "Summer" },
    dates: { winter: "Dec 21", summer: "Jun 21" },
    transfer: "Transfer openings",
    warmIn: "Warm air in",
    coolBack: "Cool air back",
    captions: {
      drawn: "As drawn: no shade and no thermal mass. Switch to With Greenhouse Lab to see the winter and summer strategy.",
      winter: "Winter day: the sun warms the sunspace. The shade is up, the vent is closed and the barrels store heat for the night.",
      winterExchange:
        "Winter day, with the optional winter exchange on: warm sunspace air flows into the room through the high openings and cooler air comes back through the low ones. The shade is up, the vent is closed and the barrels store heat for the night.",
      summer: "Summer: the shade is down and the vent lets the sunspace's heat out, so it does not reach the room. The barrels soak up the afternoon peak.",
    },
    grid: "grid 1 m",
    unavailable: "3D view is not available on this device. Showing a drawing.",
    parts: {
      glass: { name: "Fixed glass", desc: "Glazing that does not open. It admits sun and holds the heat in." },
      vent: { name: "Vent", desc: "The operable glazing. With Greenhouse Lab it opens outward by 35° to let heat out." },
      barrels: { name: "Water barrels", desc: "Four 200 L barrels along the back wall store the day's heat as thermal mass." },
      shade: { name: "Exterior shade screen", desc: "A roller screen outside the fixed glass, run in summer. It lets about 10% of the sun through, so the heat stays outside the glass." },
      transfer: {
        name: "Transfer openings",
        desc: "High and low openings in the shared wall. In winter, warm sunspace air enters the room at the top and cooler air returns at the bottom (optional: Thermal Mass and Shade → winter_exchange, off by default). Closed in summer.",
      },
      sun: { name: "Winter sun", desc: "Low sun from the south, about 30° above the horizon at noon on 21 December." },
      sunSummer: { name: "Summer sun", desc: "High sun, about 76° above the horizon at noon on 21 June. The exterior shade stops most of it at the glass." },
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
    sunSummer: "آفتاب تابستان",
    season: { label: "فصل", winter: "زمستان", summer: "تابستان" },
    dates: { winter: "۳۰ آذر", summer: "۳۱ خرداد" },
    transfer: "دریچه‌های انتقال",
    warmIn: "هوای گرم به داخل",
    coolBack: "هوای خنک برمی‌گردد",
    captions: {
      drawn: "مدل اولیه: بدون سایه‌بان و جرم حرارتی. برای دیدن راهبرد زمستان و تابستان «با Greenhouse Lab» را بزنید.",
      winter: "روز زمستان: آفتاب گلخانه را گرم می‌کند. سایه‌بان بالاست، دریچه بسته است و بشکه‌ها گرما را برای شب ذخیره می‌کنند.",
      winterExchange:
        "روز زمستان، با تبادل زمستانی (اختیاری) روشن: هوای گرم گلخانه از دریچه‌های بالا به اتاق می‌رود و هوای خنک‌تر از دریچه‌های پایین برمی‌گردد. سایه‌بان بالاست، دریچه بسته است و بشکه‌ها گرما را برای شب ذخیره می‌کنند.",
      summer: "تابستان: سایه‌بان پایین است و دریچه گرمای گلخانه را بیرون می‌دهد تا به اتاق نرسد. بشکه‌ها اوج گرمای بعدازظهر را جذب می‌کنند.",
    },
    grid: "شبکه ۱ متر",
    unavailable: "نمای سه‌بعدی روی این دستگاه در دسترس نیست. نقشه نمایش داده می‌شود.",
    parts: {
      glass: { name: "شیشهٔ ثابت", desc: "شیشه‌ای که باز نمی‌شود. آفتاب را می‌گذراند و گرما را نگه می‌دارد." },
      vent: { name: "بازشو", desc: "شیشهٔ بازشونده. با Greenhouse Lab ۳۵ درجه به بیرون باز می‌شود تا گرما خارج شود." },
      barrels: { name: "بشکه‌های آب", desc: "چهار بشکهٔ ۲۰۰ لیتری کنار دیوار پشتی، گرمای روز را به‌صورت جرم حرارتی ذخیره می‌کنند." },
      shade: { name: "سایه‌بان بیرونی (پردهٔ غلتکی)", desc: "پردهٔ غلتکی بیرون شیشهٔ ثابت که در تابستان پایین می‌آید. حدود ۱۰٪ آفتاب را عبور می‌دهد، پس گرما پشت شیشه می‌ماند." },
      transfer: {
        name: "دریچه‌های انتقال",
        desc: "دریچه‌های بالا و پایین در دیوار مشترک. در زمستان هوای گرم گلخانه از بالا وارد اتاق می‌شود و هوای خنک‌تر از پایین برمی‌گردد (اختیاری: جرم حرارتی و سایه‌بان ← winter_exchange، به‌طور پیش‌فرض خاموش). در تابستان بسته‌اند.",
      },
      sun: { name: "آفتاب زمستان", desc: "آفتاب کم‌ارتفاع از جنوب، حدود ۳۰ درجه بالای افق در ظهر ۳۰ آذر." },
      sunSummer: { name: "آفتاب تابستان", desc: "آفتاب بلند، حدود ۷۶ درجه بالای افق در ظهر ۳۱ خرداد. سایه‌بان بیرونی بیشتر آن را پشت شیشه متوقف می‌کند." },
    },
  },
} as const;

/** A model's geometry, exported from its OSM by tools/models/export_geometry.rb. */
export function ModelView({ model, lang = "en", exchange = false }: { model: keyof typeof models; lang?: Locale; exchange?: boolean }) {
  const data = JSON.parse(readFileSync(join(process.cwd(), "data", "models", `${model}.json`), "utf8")) as ModelData;
  const t = text[lang];
  const labels: ViewerLabels = {
    ...t,
    dir: t.dir,
    title: models[model][lang],
    vent: models[model].vent[lang],
    zones: { ...t.zones },
    season: { ...t.season },
    dates: { ...t.dates },
    captions: { ...t.captions },
    parts: {
      glass: { ...t.parts.glass },
      vent: { name: models[model].vent[lang], desc: t.parts.vent.desc },
      barrels: { ...t.parts.barrels },
      shade: { ...t.parts.shade },
      transfer: { ...t.parts.transfer },
      sun: { ...t.parts.sun },
      sunSummer: { ...t.parts.sunSummer },
    },
  };
  return <ModelViewer model={data} labels={labels} exchange={exchange} />;
}
