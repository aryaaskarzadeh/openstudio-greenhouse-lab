// The two tutorial films, in English and Persian. Coordinates are in each
// screenshot's own pixels; `target` names a box measured on a page of the
// website by render.py (see CAPTURES there).

const APP = { w: 1586, h: 953 };

const t = (en, fa) => ({ en, fa });

function gettingStarted() {
  return [
    { type: "title", dur: 4.6, title: t("From zero to your first report", "از صفر تا اولین گزارش"), subtitle: t("Greenhouse Lab for OpenStudio · Studio 01 tutorial", "Greenhouse Lab برای OpenStudio · آموزش استودیو ۰۱") },
    {
      type: "list",
      dur: 5.6,
      title: t("In about 20 minutes you will:", "در حدود ۲۰ دقیقه:"),
      items: [
        t("Install OpenStudio Application", "OpenStudio Application را نصب می‌کنید"),
        t("Install the Greenhouse Lab measures", "مژرهای Greenhouse Lab را نصب می‌کنید"),
        t("Add them to the practice model", "آن‌ها را به مدل تمرینی اضافه می‌کنید"),
        t("Run a simulation", "شبیه‌سازی را اجرا می‌کنید"),
        t("Read the report", "گزارش را می‌خوانید"),
      ],
    },
    {
      type: "shot", frame: "browser", image: "web:downloads", url: "greenhouselab.dev/docs/downloads", step: 1,
      caption: t("Install OpenStudio Application, the desktop app. The SDK alone is not enough.", "OpenStudio Application را نصب کنید؛ خود برنامه لازم است، نصب SDK به‌تنهایی کافی نیست."),
      actions: [{ target: "openstudio", label: t("Download OpenStudio Application", "دانلود OpenStudio Application"), zoom: 1.35 }],
    },
    {
      type: "terminal", dur: 8.4, step: 2,
      caption: t("Install the measures with one command, then restart OpenStudio.", "مژرها را با یک دستور نصب کنید و OpenStudio را دوباره باز کنید."),
      command: "uv run https://greenhouselab.dev/install.py",
      output: [
        { text: "Greenhouse Lab measure installer" },
        { text: "OpenStudio Application found" },
        { text: "Installing 6 measures into My Measures" },
        { text: "6/6 verified", ok: true },
      ],
    },
    {
      type: "shot", frame: "browser", image: "web:weather", url: "greenhouselab.dev/docs/weather-files", step: 3,
      caption: t("Get your city's weather file (.epw), and Studio-01.osm from the measures ZIP.", "فایل اقلیم شهرتان (.epw) و فایل Studio-01.osm را از بستهٔ ZIP مژرها بگیرید."),
      actions: [{ target: "search", label: t("Search your city", "شهرتان را جست‌وجو کنید"), zoom: 1.4 }],
    },
    {
      type: "shot", image: "site-weather", size: APP, step: 4,
      caption: t("Open Studio-01.osm in OpenStudio and set the weather file.", "Studio-01.osm را در OpenStudio باز کنید و فایل اقلیم را تنظیم کنید."),
      actions: [
        { x: 22, y: 101, label: t("Site tab", "تب Site") },
        { x: 209, y: 105, label: t("Set Weather File", "Set Weather File را بزنید") },
        { x: 160, y: 133, click: false, label: t("Your city appears", "نام شهر ظاهر می‌شود") },
      ],
    },
    {
      type: "shot", image: "library", size: APP, step: 5,
      caption: t("In the Measures tab, drag Performance Report under Reporting Measures.", "در تب Measures، گزارش عملکرد (Performance Report) را به ردیف Reporting Measures بکشید."),
      actions: [
        { x: 22, y: 605, label: t("Measures tab", "تب Measures") },
        { x: 1150, y: 73, click: false, label: t("The library is on the right", "کتابخانه سمت راست است") },
        { x: 1264, y: 806, drag: { x: 230, y: 326 }, item: "Greenhouse Lab - Performance Report", label: t("Drag and drop", "بکشید و رها کنید") },
      ],
    },
    {
      type: "shot", image: "report-inputs", size: APP, step: 6,
      caption: t("Click it and type the zones: Sunspace and Studio.", "روی آن کلیک کنید و نام زون‌ها را بنویسید: Sunspace و Studio."),
      actions: [
        { x: 200, y: 319, label: t("Click the report", "روی گزارش کلیک کنید") },
        { x: 1300, y: 565, label: t("Zone: Sunspace", "زون: Sunspace") },
        { x: 1300, y: 638, label: t("Room: Studio", "اتاق: Studio") },
      ],
    },
    {
      type: "shot", image: "thermal-mass-inputs", size: APP, step: 7,
      caption: t("Add Thermal Mass and Shade: Sunspace, water, 2 barrels of 200 L.", "مژر جرم حرارتی و سایه‌بان: Sunspace، آب، ۲ بشکهٔ ۲۰۰ لیتری."),
      actions: [
        { x: 470, y: 139, label: t("Click the measure", "روی مژر کلیک کنید") },
        { x: 1295, y: 418, label: t("Sunspace", "Sunspace") },
        { x: 1295, y: 488, label: t("water", "آب (water)") },
        { x: 1295, y: 559, label: t("2 barrels", "۲ بشکه") },
        { x: 1295, y: 632, label: t("200 litres each", "هر کدام ۲۰۰ لیتر") },
      ],
    },
    {
      type: "shot", image: "summer-window-inputs", size: APP, step: 8,
      caption: t("Add Summer Window: East Vent, free area 0.25, open above 26 °C.", "مژر پنجرهٔ تابستانی: East Vent، سطح آزاد ۰٫۲۵، باز شدن بالای ۲۶ درجه."),
      actions: [
        { x: 470, y: 169, label: t("Click the measure", "روی مژر کلیک کنید") },
        { x: 1295, y: 418, label: t("East Vent", "East Vent") },
        { x: 1295, y: 489, label: t("Free area 0.25", "سطح آزاد ۰٫۲۵") },
        { x: 1295, y: 562, label: t("Open above 26 °C", "باز شدن بالای ۲۶ درجه") },
      ],
    },
    {
      type: "shot", image: "run", size: APP, step: 9,
      caption: t("Save with Ctrl+S, open Run Simulation and click Run. It takes about a minute.", "با Ctrl+S ذخیره کنید، تب Run Simulation را باز کنید و Run را بزنید. حدود یک دقیقه طول می‌کشد."),
      actions: [
        { x: 22, y: 648, label: t("Run Simulation", "تب Run Simulation") },
        { x: 112, y: 110, label: t("Run", "Run را بزنید") },
        { x: 150, y: 887, click: false, label: t("Step Result: Success", "Step Result: Success یعنی تمام شد") },
      ],
    },
    {
      type: "shot", image: "results-summary", size: APP, step: 10,
      caption: t("Open Results Summary and choose the Greenhouse Lab report.", "تب Results Summary را باز کنید و گزارش Greenhouse Lab را انتخاب کنید."),
      actions: [
        { x: 22, y: 691, label: t("Results Summary", "تب Results Summary") },
        { x: 231, y: 107, label: t("Reports list", "فهرست گزارش‌ها") },
        { x: 231, y: 163, label: t("Greenhouse Lab report", "گزارش Greenhouse Lab") },
      ],
    },
    {
      type: "shot", image: "report-overview", size: { w: 2240, h: 2284 }, pan: true, still: 6.5, step: 11,
      caption: t("Start with the verdict: each card says what the number means and what to try next.", "از جمع‌بندی شروع کنید: هر کارت می‌گوید عدد چه معنایی دارد و قدم بعدی چیست."),
    },
    {
      type: "shot", image: "report-chart", size: { w: 2240, h: 1019 }, step: 12,
      caption: t("Click a hot hour on the chart to see what happened in that hour.", "روی یک ساعت گرم در نمودار کلیک کنید تا ببینید در آن ساعت چه گذشت."),
      actions: [
        { x: 1220, y: 284, label: t("The hottest hour", "گرم‌ترین ساعت"), zoom: 1.5 },
        { x: 350, y: 870, click: false, label: t("58.7 °C inside, 25.9 °C outside", "۵۸٫۷ درجه داخل، ۲۵٫۹ درجه بیرون"), zoom: 1.5, hold: 0.6 },
      ],
    },
    { type: "end", dur: 5.2, title: t("You're ready", "آماده‌اید"), subtitle: t("The full tutorial, with every detail:", "آموزش کامل با همهٔ جزئیات:"), url: t("greenhouselab.dev/docs/quickstart", "greenhouselab.dev/fa/docs/quickstart") },
  ];
}

function whatYouGet() {
  return [
    { type: "title", dur: 4.6, title: t("What you get with Greenhouse Lab", "Greenhouse Lab چه چیزهایی به شما می‌دهد"), subtitle: t("Free and open source (MIT) · for OpenStudio Application", "رایگان و متن‌باز (MIT) · برای OpenStudio Application") },
    {
      type: "cards",
      dur: 9.5,
      title: t("Six measures for OpenStudio", "شش مژر برای OpenStudio"),
      cards: [
        { t: t("Greenhouse Geometry", "هندسهٔ گلخانه"), d: t("Draws a new greenhouse: lean-to, gable, Quonset, gothic or Venlo.", "یک گلخانهٔ تازه می‌سازد: یک‌طرفه، شیروانی، قوسی، گوتیک یا ونلو.") },
        { t: t("Greenhouse Preset", "پیش‌تنظیم گلخانه"), d: t("Sets up your own model: cover, crop setpoints, air leakage, night screen.", "مدل خودتان را تنظیم می‌کند: پوشش، دمای کشت، نشت هوا و پردهٔ شبانه.") },
        { t: t("Thermal Mass and Shade", "جرم حرارتی و سایه‌بان"), d: t("Tests water barrels, concrete, brick or stone, and a seasonal shade.", "بشکهٔ آب، بتن، آجر یا سنگ و سایه‌بان فصلی را می‌آزماید.") },
        { t: t("Summer Window", "پنجرهٔ تابستانی"), d: t("Opens a real vent only when the air outside is cooler.", "دریچهٔ واقعی را فقط وقتی هوای بیرون خنک‌تر است باز می‌کند.") },
        { t: t("Model Doctor", "دکتر مدل"), d: t("Checks weather, zones and glazing before you run.", "اقلیم، زون‌ها و شیشه‌ها را پیش از اجرا بررسی می‌کند.") },
        { t: t("Performance Report", "گزارش عملکرد"), d: t("Shows why a zone overheated, hour by hour.", "ساعت‌به‌ساعت نشان می‌دهد چرا یک زون داغ شد.") },
      ],
    },
    {
      type: "shot", image: "report-overview", size: { w: 2240, h: 2284 }, pan: true, still: 5,
      caption: t("A report that explains a peak, not only shows it, in English or Persian.", "گزارشی که علت اوج دما را توضیح می‌دهد، نه فقط خود آن را؛ به فارسی یا انگلیسی."),
    },
    {
      type: "shot", image: "report-chart", size: { w: 2240, h: 1019 },
      caption: t("Pick any hour to see the readings and settings behind it.", "هر ساعتی را انتخاب کنید تا داده‌ها و تنظیمات پشت آن را ببینید."),
      actions: [{ x: 1220, y: 284, label: t("Click an hour", "روی یک ساعت کلیک کنید"), zoom: 1.5 }],
    },
    {
      type: "shot", frame: "browser", image: "web:templates", url: "greenhouselab.dev/docs/templates",
      caption: t("Studio 01 and eleven ready greenhouse models, with their measures set up.", "مدل تمرینی استودیو ۰۱ و یازده مدل آمادهٔ گلخانه، با مژرهای تنظیم‌شده."),
      still: 4.5,
    },
    {
      type: "shot", image: "app-home", size: { w: 1280, h: 828 },
      caption: t("An optional desktop app: a guided study, the report, and up to six designs compared.", "یک برنامهٔ دسکتاپ اختیاری: مطالعهٔ گام‌به‌گام، گزارش و مقایسهٔ تا شش طرح."),
      still: 5,
    },
    {
      type: "list",
      dur: 6.2,
      title: t("Free tools on the website", "ابزارهای رایگان در سایت"),
      items: [
        t("Weather files for your city", "فایل اقلیم شهر شما"),
        t("Sample reports to explore", "گزارش‌های نمونه برای آشنایی"),
        t("CSV viewer for hourly results", "نمایشگر CSV برای نتایج ساعتی"),
        t("Error explainer for OpenStudio messages", "توضیح‌دهندهٔ خطاهای OpenStudio"),
      ],
    },
    {
      type: "flow",
      dur: 6.4,
      title: t("How to use it", "روش استفاده"),
      items: [t("Install", "نصب"), t("Add to your model", "افزودن به مدل"), t("Run", "اجرا"), t("Read the report", "خواندن گزارش")],
    },
    { type: "end", dur: 5.2, title: t("Start here", "از این‌جا شروع کنید"), subtitle: t("A step-by-step tutorial on a practice model:", "آموزش قدم‌به‌قدم روی یک مدل تمرینی:"), url: t("greenhouselab.dev/docs/quickstart", "greenhouselab.dev/fa/docs/quickstart") },
  ];
}

/** Resolve the language and the website boxes into plain scenes. */
export function film(name, lang, captures) {
  const pick = (v) => (v && typeof v === "object" && "en" in v ? v[lang] : v);
  const scenes = name === "getting-started" ? gettingStarted() : whatYouGet();
  return scenes.map((s) => {
    const out = {};
    for (const [k, v] of Object.entries(s)) out[k] = Array.isArray(v) ? v : pick(v);
    if (out.items) out.items = out.items.map(pick);
    if (out.cards) out.cards = out.cards.map((c) => ({ t: pick(c.t), d: pick(c.d) }));
    if (out.image === "app-home") out.image = `app-home-${lang}`;
    if (out.image && out.image.startsWith("web:")) {
      const cap = captures[`${out.image.slice(4)}-${lang}`];
      out.image = `${out.image}-${lang}`;
      out.size = { w: cap.w, h: cap.h };
      if (lang === "fa") out.url = out.url.replace("greenhouselab.dev/", "greenhouselab.dev/fa/");
      out.actions = (s.actions || []).map((a) => {
        const box = cap.targets[a.target];
        return { ...a, x: box.x, y: box.y, label: pick(a.label) };
      });
    } else if (s.actions) {
      out.actions = s.actions.map((a) => ({ ...a, label: pick(a.label) }));
    }
    return out;
  });
}
