import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localePath, type Locale } from "@/lib/i18n";
import { fmtNum } from "./model-scenarios";
import { type ModelData, ModelViewer, type ScenarioData, type ScenarioLabels, type ViewerLabels } from "./model-viewer";

const models = {
  "studio-01": { en: "Studio 01, the tutorial model", fa: "استودیو ۰۱، مدل آموزشی", vent: { en: "East Vent", fa: "بازشوی شرقی" } },
  "bestest-960": { en: "ASHRAE 140 Case 960 (BESTEST)", fa: "ASHRAE 140 Case 960 (BESTEST)", vent: { en: "Sunspace vent", fa: "بازشوی گلخانه" } },
} as const;

const scenarioText: Record<Locale, Omit<ScenarioLabels, "lang">> = {
  en: {
    switches: { label: "Greenhouse Lab parts", barrels: "Water barrels", shade: "Shade", vent: "Summer vent", exchange: "Winter exchange" },
    presets: { custom: "Custom", optimized: "Optimized" },
    profile: { label: "Settings", tutorial: "Tutorial settings", optimized: "Optimized settings" },
    panel: {
      title: "What the switches do, in numbers",
      thisSeason: "This season",
      wholeYear: "Whole year",
      winterMonths: "Dec–Feb",
      summerMonths: "Jun–Aug",
      rows: {
        hot: "Sunspace hours above {n} °C",
        cold: "Sunspace hours below {n} °C",
        band: "Hours in the {a}–{b} °C plant band",
        peak: "Sunspace peak temperature",
        min: "Sunspace lowest temperature",
        heat: "Studio heating",
        cool: "Studio cooling",
      },
      vsDrawn: "change from As drawn",
      baseline: "As drawn",
      noChange: "no change",
      allNumbers: "All numbers →",
      allNumbersHref: localePath("en", "/docs/quickstart"),
      sizes: "What each part is",
      details: "Details",
      tradeoffs: "Trade-offs",
      finePrint:
        "Simulated for Studio 01 with TMYx 2011–2025 Rasht (OpenStudio 3.11 / EnergyPlus 25.2). Winter = Dec–Feb, summer = Jun–Aug. Each combination is a separate annual run. All changes are against As drawn.",
      findHref: localePath("en", "/docs/recommended-settings"),
      find: "How these settings were found →",
    },
    tpl: {
      unitH: "h",
      seasonWinter: "Winter",
      seasonSummer: "Summer",
      yearSub: "Jan–Dec",
      and: "and",
      part_barrels: "water barrels",
      part_shade: "shade",
      part_vent: "summer vent",
      part_exchange: "winter exchange",
      biggestSummer: "This summer, the {part} makes the biggest difference: {off} {arrow} {on} hours above {high} °C.",
      biggestWinter: "This winter, the {part} makes the biggest difference: {off} {arrow} {on} kWh of Studio heating.",
      tradeoff: "{part}: whole-year {metric} {from} {arrow} {to} {unit}. {why}",
      metric_heat: "Studio heating",
      metric_cool: "Studio cooling",
      tradeoffNet: "But {metric} {other} kWh, so {net} kWh heating + cooling in total.",
      metric_hot: "sunspace hours above {high} °C",
      metric_cold: "sunspace hours below {low} °C",
      why_shade_heat: "It also shades in spring and autumn, when the sun was helping.",
      why_shade_heat_temp: "It still blocks sun in spring and autumn whenever the sunspace is above {setpoint} °C, and that sun was helping.",
      why_shade_heat_auto: "It also closes whenever the sunspace is above {setpoint} °C and the room is already warm enough, so some winter and shoulder-season sun is blocked.",
      vsTutorial: "vs tutorial settings:",
      cmpHot: "{from} {arrow} {to} h above {high} °C",
      cmpEnergy: "{from} {arrow} {to} kWh Studio heating + cooling",
      allYear: "all year",
      allDay: "all day",
      datesRange: "{from}–{to}",
      hoursRange: "{h0}–{h1}",
      sizeBarrels: "{count} × {liters} L water, Ø {diam} m, along the back wall",
      sizeShade: "Covers {area} m² of glass ({sides}). Lets {pct}% of the sun through. {dates}, {hours}",
      sizeShadeTemp: "Covers {area} m² of glass ({sides}). Lets {pct}% of the sun through. Comes down only when the sunspace is above {setpoint} °C: {dates}, {hours}",
      sizeShadeAuto: "Covers {area} m² of glass ({sides}). Lets {pct}% of the sun through. Automatic, all year: it closes when the sunspace is above {setpoint} °C and the room does not need the heat (room at or above {need} °C), and always above {hard} °C.",
      sizeVent: "{name}, {area} m² clear opening. Opens above {above} °C when outdoors is at least {delta} °C cooler. {dates}, {hours}.",
      sizeVentMin: "Stays shut when outdoors is below {min} °C.",
      sizeVentKeep: "Also stays shut while the room is below {need} °C, unless the sunspace is above 32 °C.",
      sizeExchange: "{flow} m³/s each way when the sunspace is {delta} °C warmer, until the room reaches {max} °C. {when}. Hours it ran this season: {hours}",
    },
    months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    sides: { south: "south", west: "west", east: "east", north: "north", roof: "roof" },
  },
  fa: {
    switches: { label: "اجزای Greenhouse Lab", barrels: "بشکه‌های آب", shade: "سایه‌بان", vent: "دریچهٔ تابستانی", exchange: "تبادل زمستانی" },
    presets: { custom: "سفارشی", optimized: "بهینه" },
    profile: { label: "تنظیمات", tutorial: "تنظیمات آموزش", optimized: "تنظیمات بهینه" },
    panel: {
      title: "کلیدها چه می‌کنند، با عدد",
      thisSeason: "این فصل",
      wholeYear: "کل سال",
      winterMonths: "دسامبر–فوریه",
      summerMonths: "ژوئن–اوت",
      rows: {
        hot: "ساعت‌های گلخانه بالای ⁦{n} °C⁩",
        cold: "ساعت‌های گلخانه زیر ⁦{n} °C⁩",
        band: "ساعت‌ها در بازهٔ مناسب گیاه، {a} تا ⁦{b} °C⁩",
        peak: "بیشینهٔ دمای گلخانه",
        min: "کمینهٔ دمای گلخانه",
        heat: "گرمایش اتاق",
        cool: "سرمایش اتاق",
      },
      vsDrawn: "تغییر نسبت به «بدون تغییر»",
      baseline: "بدون تغییر",
      noChange: "بدون تغییر در عدد",
      allNumbers: "همهٔ اعداد ←",
      allNumbersHref: localePath("fa", "/docs/quickstart"),
      sizes: "هر جزء چیست",
      details: "جزئیات",
      tradeoffs: "بده‌بستان‌ها",
      finePrint:
        "شبیه‌سازی برای استودیو ۰۱ با فایل اقلیم TMYx 2011–2025 رشت (OpenStudio 3.11 / EnergyPlus 25.2). زمستان = دسامبر تا فوریه، تابستان = ژوئن تا اوت. هر ترکیب یک اجرای سالانهٔ جداست. همهٔ تغییرها نسبت به «بدون تغییر» است.",
      findHref: localePath("fa", "/docs/recommended-settings"),
      find: "این تنظیمات چگونه پیدا شد ←",
    },
    tpl: {
      unitH: "ساعت",
      seasonWinter: "زمستان",
      seasonSummer: "تابستان",
      yearSub: "ژانویه–دسامبر",
      and: "و",
      part_barrels: "بشکه‌های آب",
      part_shade: "سایه‌بان",
      part_vent: "دریچهٔ تابستانی",
      part_exchange: "تبادل زمستانی",
      biggestSummer: "در این تابستان، {part} بیشترین تفاوت را می‌سازد: {off} {arrow} {on} ساعت بالای ⁦{high} °C⁩.",
      biggestWinter: "در این زمستان، {part} بیشترین تفاوت را می‌سازد: {off} {arrow} ⁦{on} kWh⁩ گرمایش اتاق.",
      tradeoff: "{part}: {metric} در کل سال {from} {arrow} {to} {unit}. {why}",
      metric_heat: "گرمایش اتاق",
      metric_cool: "سرمایش اتاق",
      tradeoffNet: "اما {metric} ⁦{other} kWh⁩ تغییر می‌کند، پس در مجموع ⁦{net} kWh⁩ گرمایش + سرمایش.",
      metric_hot: "ساعت‌های گلخانه بالای ⁦{high} °C⁩",
      metric_cold: "ساعت‌های گلخانه زیر ⁦{low} °C⁩",
      why_shade_heat: "سایه‌بان در بهار و پاییز هم سایه می‌اندازد، وقتی آفتاب کمک می‌کرد.",
      why_shade_heat_temp: "سایه‌بان در بهار و پاییز هم، هر وقت گلخانه از ⁦{setpoint} °C⁩ گرم‌تر شود، آفتاب را می‌گیرد، در حالی که آن آفتاب کمک می‌کرد.",
      why_shade_heat_auto: "سایه‌بان هر وقت گلخانه از ⁦{setpoint} °C⁩ گرم‌تر باشد و اتاق به اندازهٔ کافی گرم باشد هم بسته می‌شود، پس بخشی از آفتاب زمستان و فصل‌های میانی را می‌گیرد.",
      vsTutorial: "نسبت به تنظیمات آموزش:",
      cmpHot: "{from} {arrow} {to} ساعت بالای ⁦{high} °C⁩",
      cmpEnergy: "{from} {arrow} ⁦{to} kWh⁩ گرمایش و سرمایش اتاق",
      allYear: "تمام سال",
      allDay: "تمام شبانه‌روز",
      datesRange: "{from} تا {to}",
      hoursRange: "ساعت {h0} تا {h1}",
      sizeBarrels: "{count} × {liters} لیتر آب، قطر {diam} متر، کنار دیوار پشتی",
      sizeShade: "{area} مترمربع از شیشه را می‌پوشاند ({sides}). {pct}٪ آفتاب را عبور می‌دهد. {dates}، {hours}",
      sizeShadeTemp: "{area} مترمربع از شیشه را می‌پوشاند ({sides}). {pct}٪ آفتاب را عبور می‌دهد. فقط وقتی گلخانه از ⁦{setpoint} °C⁩ گرم‌تر باشد پایین می‌آید: {dates}، {hours}",
      sizeShadeAuto: "{area} مترمربع از شیشه را می‌پوشاند ({sides}). {pct}٪ آفتاب را عبور می‌دهد. خودکار و در تمام سال: وقتی گلخانه از ⁦{setpoint} °C⁩ گرم‌تر است و اتاق به گرما نیاز ندارد (اتاق ⁦{need} °C⁩ یا بیشتر) بسته می‌شود، و بالاتر از ⁦{hard} °C⁩ همیشه بسته است.",
      sizeVent: "{name}، {area} مترمربع بازشوی خالص. وقتی هوای بیرون دست‌کم ⁦{delta} °C⁩ خنک‌تر باشد، بالای ⁦{above} °C⁩ باز می‌شود. {dates}، {hours}.",
      sizeVentMin: "وقتی هوای بیرون زیر ⁦{min} °C⁩ باشد بسته می‌ماند.",
      sizeVentKeep: "تا وقتی اتاق زیر ⁦{need} °C⁩ است هم بسته می‌ماند، مگر گلخانه از ⁦۳۲ °C⁩ گرم‌تر شود.",
      sizeExchange: "{flow} مترمکعب بر ثانیه در هر جهت، وقتی گلخانه ⁦{delta} °C⁩ گرم‌تر است، تا وقتی اتاق به ⁦{max} °C⁩ برسد. {when}. ساعت‌هایی که در این فصل کار کرد: {hours}",
    },
    months: ["ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"],
    sides: { south: "جنوب", west: "غرب", east: "شرق", north: "شمال", roof: "بام" },
  },
};

const text = {
  en: {
    without: "As drawn",
    with: "With Greenhouse Lab",
    roof: "Roof",
    drag: "Drag to turn the model",
    barrels: "",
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
      barrels: { name: "Water barrels", desc: "" },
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
    barrels: "",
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
      barrels: { name: "بشکه‌های آب", desc: "" },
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
export function ModelView({ model, lang = "en", exchange = false, compact = false }: { model: keyof typeof models; lang?: Locale; exchange?: boolean; compact?: boolean }) {
  const dir = join(process.cwd(), "data", "models");
  const data = JSON.parse(readFileSync(join(dir, `${model}.json`), "utf8")) as ModelData;
  const scPath = join(dir, `${model}-scenarios.json`);
  const scenarios = existsSync(scPath) ? (JSON.parse(readFileSync(scPath, "utf8")) as ScenarioData) : undefined;
  const optPath = join(dir, `${model}-optimized.json`);
  const optimized = scenarios && existsSync(optPath) ? (JSON.parse(readFileSync(optPath, "utf8")) as ScenarioData) : undefined;
  const t = text[lang];
  const fa = lang === "fa";
  // The barrel count and volume come from the simulated runs when there are any (the drawing then matches them).
  const nb = scenarios?.parts.barrels;
  const count = nb?.count ?? 4;
  const liters = nb?.liters_each ?? 200;
  const n = (v: number) => (fa ? fmtNum(v, 0, true) : String(v));
  const barrelsLabel = fa ? `${n(count)} × ${n(liters)} لیتر آب` : `${count} × ${liters} L water`;
  const barrelsDesc = fa
    ? `${n(count)} بشکهٔ ${n(liters)} لیتری کنار دیوار پشتی، گرمای روز را به‌صورت جرم حرارتی ذخیره می‌کنند.`
    : `${count} × ${liters} L water barrels along the back wall store the day's heat as thermal mass.`;
  const ob = optimized?.parts.barrels;
  const optLabel = ob ? (fa ? `${n(ob.count)} × ${n(ob.liters_each)} لیتر آب` : `${ob.count} × ${ob.liters_each} L water`) : "";
  const optDesc = ob
    ? fa
      ? `${n(ob.count)} بشکهٔ ${n(ob.liters_each)} لیتری در دو ردیف کنار دیوار پشتی، گرمای روز را به‌صورت جرم حرارتی ذخیره می‌کنند.`
      : `${ob.count} × ${ob.liters_each} L water barrels in two rows by the back wall store the day's heat as thermal mass.`
    : "";
  // Automatic controls of the optimized profile: the numbers come from its JSON.
  const os = optimized?.parts.shade;
  const ov = optimized?.parts.vent;
  const auto = os?.control === "automatic" && os.setpoint_c !== undefined;
  const shadeOptDesc = auto
    ? fa
      ? `پردهٔ غلتکی خودکار بیرون شیشهٔ ثابت، در تمام سال و بدون تاریخ: وقتی گلخانه از ⁦${n(os.setpoint_c ?? 0)} °C⁩ گرم‌تر است و اتاق به گرمای آفتاب نیاز ندارد (اتاق ⁦${n(os.room_heat_need_c ?? 0)} °C⁩ یا بیشتر) پایین می‌آید، و بالاتر از ⁦${n(os.hard_limit_c ?? 0)} °C⁩ همیشه پایین است. روزهای زمستان به‌ندرت آن را فعال می‌کنند، برای همین در تصویر در تابستان پایین و در زمستان بالاست.`
      : `Automatic roller screen outside the fixed glass, all year, no dates: it closes when the sunspace is above ${os.setpoint_c} °C and the room does not need the heat (room at or above ${os.room_heat_need_c} °C), and always above ${os.hard_limit_c} °C. Winter days rarely trigger it, so the scene shows it down in summer and up in winter.`
    : undefined;
  const ventOptDesc =
    ov && ov.season_mode === "all_year"
      ? fa
        ? `بازشو بدون تاریخ و در تمام سال خودکار باز می‌شود: بالاتر از ⁦${n(ov.threshold_c)} °C⁩ و وقتی بیرون دست‌کم ⁦${n(ov.delta_c)} °C⁩ خنک‌تر است${ov.keep_heat_for_room ? ` و تا وقتی اتاق زیر ⁦${n(ov.keep_heat_below_c ?? 0)} °C⁩ است بسته می‌ماند` : ""}. در تصویر هر دو فصل باز نشان داده می‌شود، چون در زمستان فقط روزهای گرم آن را باز می‌کنند.`
        : `Opens by itself all year, no dates: above ${ov.threshold_c} °C when outdoors is at least ${ov.delta_c} °C cooler${ov.keep_heat_for_room ? `, and stays shut while the room is below ${ov.keep_heat_below_c} °C` : ""}. The scene shows it opening in both seasons, since only warm winter days open it.`
      : undefined;
  const labels: ViewerLabels = {
    ...t,
    barrels: barrelsLabel,
    shadeOptimized: shadeOptDesc ? { desc: shadeOptDesc } : undefined,
    ventOptimized: ventOptDesc ? { desc: ventOptDesc } : undefined,
    barrelsOptimized: ob ? { label: optLabel, desc: optDesc } : undefined,
    sc: scenarios ? { lang, ...scenarioText[lang] } : undefined,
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
      barrels: { name: t.parts.barrels.name, desc: barrelsDesc },
      shade: { ...t.parts.shade },
      transfer: { ...t.parts.transfer },
      sun: { ...t.parts.sun },
      sunSummer: { ...t.parts.sunSummer },
    },
  };
  return <ModelViewer model={data} labels={labels} exchange={exchange} scenarios={scenarios} optimized={optimized} compact={compact} />;
}
