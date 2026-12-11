import type { Locale } from "./i18n";

/**
 * Interface copy for the landing page and site chrome, per language. The docs
 * themselves are MDX in `content/docs` (`<page>.mdx` and `<page>.fa.mdx`).
 * Every language has every key: a missing one is a type error.
 */
const en = {
  nav: { docs: "Docs", report: "Report", annual: "Annual report" },
  hero: {
    hook: "Studio 01 · Sample model included",
    tagline: "Greenhouse measures for OpenStudio",
    highlight: "Greenhouse",
    breakBefore: " for ",
    slogan: "Trace a temperature spike to the hour.",
    body: "Test how shading, thermal mass and window controls change heating and cooling in your model.",
    start: "Get started",
  },
  window: {
    title: "Studio 01 · Rasht",
    preview: "Simulation preview",
    when: "March 6 · 13:00",
    sunspace: "Sunspace",
    outdoor: "Outdoor",
    limit: "35 °C limit",
    ventilation: "Ventilation",
    hoursAbove: "Annual hours above 35 °C",
    june: "Vent from June",
    march: "Vent from March",
    note: "Two saved Rasht runs. Moving the vent start from June 1 to March 1 cut the hours above 35 °C. Both runs still exceed it.",
    chartLabel:
      "Hourly air temperature of the sunspace and outdoors, March 5 to 7, Rasht teaching run. The sunspace peaks at 55.1 °C on March 6 at 13:00.",
  },
  install: {
    eyebrow: "Install",
    title: "Three measures, one command",
    body: "Run it in a terminal with uv. After the 3/3 message, reopen OpenStudio and search My Measures for Greenhouse Lab. Existing models stay unchanged.",
    python: "Save install.py, then run in that folder (Python 3.10+)",
    zip: "Extract the ZIP and copy only the three measure folders into My Measures.",
    guide: "Setup guide",
    downloadInstaller: "install.py",
    checksum: "SHA-256",
    downloadZip: "Download ZIP",
    counted: "Recorded GitHub downloads",
    countedNote: "Measures kit and Windows bundle. Repeat downloads are counted.",
  },
  story: {
    eyebrow: "Why Greenhouse Lab",
    quoteMuted: "A hot zone does not tell you whether ventilation was available or the window was already open.",
    quote: "Performance Report lines up hourly temperature, airflow, schedules and loads, and points to the next test to run.",
    role: "Creator of Greenhouse Lab",
    more: "Read the introduction",
  },
  diagnosis: {
    eyebrow: "Performance Report",
    title: "Why was the greenhouse hot at 13:00?",
    body: "A temperature peak tells you when to look. In a standard workflow you still need to find the matching zone, schedule and airflow outputs. Performance Report requests these series and aligns them by hour.",
    finding: "On March 6 in the Rasht teaching run, outdoor air was cooler but the vent schedule was off. The first setting to test was the opening date.",
    open: "Open the report",
    annual: "Annual view",
  },
  measures: {
    eyebrow: "Measures",
    title: "Change one setting at a time",
    items: [
      {
        name: "Thermal Mass and Shade",
        body: "Choose the glazed zone, test water barrels, and set shade dates and hours for fixed glass.",
        href: "/docs/measures/thermal-mass-and-shade",
      },
      {
        name: "Summer Window",
        body: "Set the real opening area, season and daily hours. Vent only when outdoor air is cooler and wind permits.",
        href: "/docs/measures/summer-window",
      },
      {
        name: "Performance Report",
        body: "Give the room and the sunspace separate limits. Inspect an event and check the matching airflow.",
        href: "/docs/measures/performance-report",
      },
    ],
    inputs: "See inputs",
  },
  principles: {
    eyebrow: "Principles",
    title: "Built on a few rules",
    items: [
      {
        title: "Native OpenStudio measures",
        body: "Ruby measures for OpenStudio Application, tested with SDK 3.11 and EnergyPlus 25.2. No extra app or account.",
        href: "/docs",
      },
      {
        title: "Your model, your weather",
        body: "Bring your own OSM, EPW and limits. The installer never opens a project, and nothing is uploaded.",
        href: "/docs/installation",
      },
      {
        title: "One hour, every series",
        body: "Temperature, airflow, schedules and loads, aligned by hour for each zone of the run.",
        href: "/docs/measures/performance-report",
      },
      {
        title: "Evidence, not verdicts",
        body: "Suggestions are rule-based checks and controlled reruns. A correlation is never shown as proof.",
        href: "/docs/validation",
      },
      {
        title: "Bilingual reports",
        body: "English and Persian reports with right-to-left layout, switchable without running again.",
        href: "/docs/measures/performance-report",
      },
      {
        title: "Ready for coding agents",
        body: "llms.txt, Markdown guides and a JSON reference of every input, default and teaching value.",
        href: "/docs/agents",
      },
    ],
  },
  lessons: {
    eyebrow: "Studio 01 / OpenStudio 3.11",
    title: "Start with one clean model",
    body: "One room, one sunspace and one operable window. Open the included OSM, select your local EPW and run the first report. No CSV required.",
    follow: "Follow the guide",
    items: [
      "Baseline run",
      "Mass and shade",
      "Window controls",
      "Room limits",
      "Read the chart",
      "Compare designs",
    ],
  },
  start: {
    eyebrow: "Get started",
    title: "Install, then open Studio 01",
    more: "Other ways to install",
  },
  footer: {
    license: "MIT License",
    by: "By",
    links: {
      docs: "Docs",
      report: "Sample report",
      github: "GitHub",
      issues: "Report an issue",
      credits: "Credits",
    },
  },
  notFound: {
    title: "Page not found",
    body: "This page may have moved when the site moved to the new docs.",
    home: "Back to home",
    docs: "Open the docs",
  },
};

export type Dictionary = typeof en;

const fa: Dictionary = {
  nav: { docs: "مستندات", report: "گزارش", annual: "گزارش سالانه" },
  hero: {
    hook: "استودیو ۰۱ · همراه با مدل تمرینی",
    tagline: "شبیه‌سازی گلخانه در OpenStudio",
    highlight: "گلخانه",
    breakBefore: " در ",
    slogan: "ساعت اوج دمای گلخانه را پیدا کنید.",
    body: "اثر سایه‌بان، جرم حرارتی و بازشوی پنجره را بر گرمایش و سرمایش مدل خودتان بسنجید.",
    start: "شروع کنید",
  },
  window: {
    title: "استودیو ۰۱ · رشت",
    preview: "پیش‌نمایش شبیه‌سازی",
    when: "۶ مارس · ساعت ۱۳",
    sunspace: "گلخانه",
    outdoor: "بیرون",
    limit: "حد ۳۵ درجه",
    ventilation: "تهویه",
    hoursAbove: "ساعات سال بالای ۳۵ درجه",
    june: "تهویه از ژوئن",
    march: "تهویه از مارس",
    note: "دو اجرای ذخیره‌شدهٔ رشت. با جابه‌جایی شروع تهویه از ۱ ژوئن به ۱ مارس، ساعات بالای ۳۵ درجه کم شد. در هر دو اجرا دما هنوز از این حد عبور می‌کند.",
    chartLabel:
      "دمای ساعتی هوای گلخانه و بیرون، ۵ تا ۷ مارس، اجرای تمرینی رشت. اوج دمای گلخانه ۵۵٫۱ درجه در ۶ مارس ساعت ۱۳ است.",
  },
  install: {
    eyebrow: "نصب",
    title: "سه مژر با یک دستور",
    body: "با uv، این دستور را در ترمینال اجرا کنید. پس از پیام 3/3، OpenStudio را دوباره باز کنید و Greenhouse Lab را در My Measures پیدا کنید. مدل‌های موجود تغییر نمی‌کنند.",
    python: "فایل install.py را ذخیره کنید و در همان پوشه اجرا کنید (Python نسخهٔ ۳٫۱۰ یا جدیدتر)",
    zip: "بستهٔ ZIP را باز کنید و فقط سه پوشهٔ مژر را در My Measures بگذارید.",
    guide: "راهنمای نصب",
    downloadInstaller: "install.py",
    checksum: "SHA-256",
    downloadZip: "دانلود بستهٔ ZIP",
    counted: "دانلودهای ثبت‌شدهٔ گیت‌هاب",
    countedNote: "بستهٔ مژرها و نسخهٔ ویندوز. دانلودهای تکراری هم شمرده می‌شوند.",
  },
  story: {
    eyebrow: "چرا Greenhouse Lab",
    quoteMuted: "بالا رفتن دمای یک زون نمی‌گوید تهویه ممکن بوده یا پنجره از قبل باز بوده است.",
    quote: "مژر گزارش عملکرد، دما، دبی هوا، برنامه‌ها و بارهای هر ساعت را کنار هم می‌گذارد و آزمون بعدی را پیشنهاد می‌کند.",
    role: "سازندهٔ Greenhouse Lab",
    more: "خواندن معرفی",
  },
  diagnosis: {
    eyebrow: "گزارش عملکرد",
    title: "چرا گلخانه ساعت ۱۳ داغ شد؟",
    body: "نمودار دما زمان اوج را نشان می‌دهد. برای بررسی علت در OpenStudio معمولاً باید خروجی‌های دما، دبی و برنامهٔ بازشو را جداگانه پیدا کنید. مژر Performance Report این خروجی‌ها را درخواست می‌کند و اعداد همان ساعت را کنار هم می‌گذارد.",
    finding: "در اجرای تمرینی رشت، ۶ مارس هوای بیرون خنک‌تر بود، ولی برنامهٔ بازشو اجازهٔ تهویه نمی‌داد. اولین تنظیمی که آزمایش شد، تاریخ شروع تهویه بود.",
    open: "مشاهدهٔ گزارش",
    annual: "نمای سالانه",
  },
  measures: {
    eyebrow: "مژرها",
    title: "هر بار یک تنظیم را تغییر دهید",
    items: [
      {
        name: "Thermal Mass and Shade",
        body: "زون شیشه‌ای و بشکه‌های آب را انتخاب کنید و تاریخ و ساعت سایه‌اندازی روی شیشهٔ ثابت را بسنجید.",
        href: "/docs/measures/thermal-mass-and-shade",
      },
      {
        name: "Summer Window",
        body: "سطح آزاد، فصل و ساعت مجاز را وارد کنید. بازشو فقط وقتی هوای بیرون خنک‌تر است و باد اجازه می‌دهد باز می‌شود.",
        href: "/docs/measures/summer-window",
      },
      {
        name: "Performance Report",
        body: "برای اتاق و گلخانه حد جدا بگذارید و دبی هوا را در ساعت رخداد ببینید.",
        href: "/docs/measures/performance-report",
      },
    ],
    inputs: "ورودی‌ها",
  },
  principles: {
    eyebrow: "اصول",
    title: "بر پایهٔ چند قاعدهٔ ساده",
    items: [
      {
        title: "مژرهای بومی OpenStudio",
        body: "مژرهای Ruby برای OpenStudio Application، آزموده با SDK 3.11 و EnergyPlus 25.2. بدون برنامه یا حساب کاربری اضافه.",
        href: "/docs",
      },
      {
        title: "مدل و اقلیم خودتان",
        body: "فایل OSM، EPW و حدود دمای پروژهٔ خودتان را بیاورید. نصب‌کننده پروژه را باز نمی‌کند و چیزی بارگذاری نمی‌شود.",
        href: "/docs/installation",
      },
      {
        title: "یک ساعت، همهٔ داده‌ها",
        body: "دما، دبی هوا، برنامه‌ها و بارهای هر زون، ساعت‌به‌ساعت کنار هم.",
        href: "/docs/measures/performance-report",
      },
      {
        title: "شواهد، نه حکم قطعی",
        body: "پیشنهادها بررسی‌های قاعده‌مند و اجراهای کنترل‌شده‌اند. همبستگی هیچ‌وقت به‌عنوان اثبات نشان داده نمی‌شود.",
        href: "/docs/validation",
      },
      {
        title: "گزارش دوزبانه",
        body: "گزارش فارسی و انگلیسی با چینش راست‌به‌چپ، بدون نیاز به اجرای دوباره.",
        href: "/docs/measures/performance-report",
      },
      {
        title: "آماده برای ایجنت‌ها",
        body: "فایل llms.txt، راهنمای مارک‌داون و مرجع JSON همهٔ ورودی‌ها، پیش‌فرض‌ها و مقادیر تمرینی.",
        href: "/docs/agents",
      },
    ],
  },
  lessons: {
    eyebrow: "استودیو ۰۱ / اپن‌استودیو ۳٫۱۱",
    title: "با یک مدل ساده شروع کنید",
    body: "یک اتاق، یک گلخانه و یک بازشو. فایل Studio-01.osm داخل بسته را باز کنید، فایل اقلیمی EPW شهرتان را بدهید و اولین گزارش را بگیرید. نیازی به CSV ندارید.",
    follow: "شروع آموزش",
    items: [
      "اجرای مدل پایه",
      "جرم و سایه‌بان",
      "تنظیم بازشو",
      "حدود دمای اتاق",
      "خواندن نمودار",
      "مقایسهٔ طرح‌ها",
    ],
  },
  start: {
    eyebrow: "شروع",
    title: "نصب کنید و استودیو ۰۱ را باز کنید",
    more: "روش‌های دیگر نصب",
  },
  footer: {
    license: "مجوز MIT",
    by: "ساختهٔ",
    links: {
      docs: "مستندات",
      report: "گزارش نمونه",
      github: "گیت‌هاب",
      issues: "گزارش اشکال",
      credits: "اعتبارها",
    },
  },
  notFound: {
    title: "صفحه پیدا نشد",
    body: "ممکن است این صفحه هنگام انتقال سایت به مستندات جدید جابه‌جا شده باشد.",
    home: "بازگشت به خانه",
    docs: "مستندات",
  },
};

const dictionaries: Record<Locale, Dictionary> = { en, fa };

export function getDictionary(lang: Locale): Dictionary {
  return dictionaries[lang];
}
