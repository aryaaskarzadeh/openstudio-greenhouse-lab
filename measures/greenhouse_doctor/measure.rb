# encoding: utf-8
require 'json'
require 'cgi'

# Greenhouse Lab - Model Doctor. Reads the model and the weather file, reports problems that make an
# EnergyPlus run fail or give meaningless results, and never changes the model: only optional getters
# are used (never get<Unique> methods that create objects).
class GreenhouseDoctor < OpenStudio::Measure::ModelMeasure
  VERSION = '0.7.1'
  TITLE = 'Greenhouse Lab Model Doctor'
  SEVERITIES = %w[error warning info].freeze
  FENESTRATION = %w[FixedWindow OperableWindow GlassDoor Skylight TubularDaylightDome TubularDaylightDiffuser].freeze
  FIXED_GLAZING = %w[FixedWindow GlassDoor Skylight].freeze
  # Sub-surfaces Summer Window can open through (it adds an equivalent opening, so fixed glazing works too),
  # and the value prefix of its one-choice-per-zone (all exterior windows of the zone).
  VENT_GLAZING = %w[OperableWindow FixedWindow GlassDoor Skylight].freeze
  VENT_ZONE_CHOICE = 'All windows in '
  SHADE_NAME = 'Persian Toolkit Seasonal Exterior Shade'
  EXCHANGE_PREFIX = 'Persian Toolkit Winter Exchange '
  VENT_PREFIX = 'Greenhouse Lab Natural Ventilation '
  MASS_PREFIX = 'Persian Toolkit '
  WARM_SUFFIX = ' Warm Air To Room'
  COOL_SUFFIX = ' Cool Air Return'
  REF_WIND = 2.0   # m/s, reference wind for the ventilation estimate
  REF_DELTA = 10.0 # K, reference indoor-outdoor temperature difference
  # Thresholds of the checks. Each is also passed to its message, so code and text cannot disagree.
  LOCATION_TOLERANCE_KM = 50.0     # model Site to EPW station distance still treated as the same place
  TIMEZONE_TOLERANCE_H = 0.5       # smaller than any real time-zone step, so any difference is reported
  ELEVATION_TOLERANCE_M = 300.0    # about 2 K of air temperature at the standard lapse rate of 6.5 K/km
  CONVEXITY_MAX_PLANES = 400       # the convexity test is O(n^2) in surface planes
  INFILTRATION_ACH_HIGH = 4.0      # ACH; a glass greenhouse is typically 0.5 to 2
  INFILTRATION_ACH_EXTREME = 20.0  # ACH; usually a unit mix-up
  VENTILATION_ACH_HIGH = 100.0     # ACH at the reference wind and temperature difference
  VENTILATION_ACH_EXTREME = 300.0
  MIXING_ACH_HIGH = 30.0           # ACH received through ZoneMixing
  FILM_U_MIN = 6.2                 # W/m2-K; a single-layer Simple Glazing above this is treated as a film
  # EnergyPlus ZoneVentilation:WindandStackOpenArea autocalculated coefficients: the opening effectiveness
  # for a wind normal to the opening, and the discharge coefficient 0.40 + 0.0045 * dT at REF_DELTA.
  AUTO_OPENING_EFFECTIVENESS = 0.55
  AUTO_DISCHARGE_COEFFICIENT = 0.45
  GRAVITY = 9.81                   # m/s2
  STACK_REFERENCE_K = 293.0        # absolute air temperature in the stack-flow estimate
  LANGUAGES = %w[English Persian].freeze
  # A message detail written in both languages; add() puts the matching one into each language.
  Text = Struct.new(:en, :fa)
  # Persian names of the conditioning_reasons tokens (English shows the tokens themselves).
  REASONS_FA = { 'thermostat' => 'ترموستات (thermostat)', 'ideal_air_loads' => 'سیستم ideal air loads',
                 'air_loop' => 'حلقهٔ هوا (air loop)', 'equipment' => 'تجهیزات زون (equipment)' }.freeze

  def self.t(sev, en, fa)
    { severity: sev,
      en: { title: en[0], explain: en[1], fix: en[2] },
      fa: { title: fa[0], explain: fa[1], fix: fa[2] } }
  end

  NONE_EN = 'No action needed.'
  NONE_FA = 'کاری لازم نیست.'

  # id => severity + en/fa templates (title, explain = one sentence, fix = one action). %{name} is replaced by
  # the finding details; %{object} is the zone, surface or object name.
  CATALOG = {
    # --- weather file
    'weather-ok' => t('info',
      ['Weather file found', 'EnergyPlus will read %{city}, %{country} (latitude %{lat}, longitude %{lon}) from %{file}.', NONE_EN],
      ['فایل آب‌وهوا پیدا شد', 'EnergyPlus داده‌های %{city}، %{country} (عرض %{lat}، طول %{lon}) را از %{file} می‌خواند.', NONE_FA]),
    'weather-missing' => t('error',
      ['No weather file', 'The model has no EPW weather file, so EnergyPlus cannot run a weather-file simulation.',
       'In the OpenStudio App open the Site tab, Weather File & Design Days, and click Change Weather File to choose an EPW file.'],
      ['فایل آب‌وهوا انتخاب نشده', 'مدل فایل EPW ندارد و EnergyPlus نمی‌تواند شبیه‌سازی سالانه را اجرا کند.',
       'در OpenStudio App به تب Site و بخش Weather File & Design Days بروید و با Change Weather File یک فایل EPW انتخاب کنید.']),
    'weather-not-needed' => t('info',
      ['No weather file needed', 'The weather-file run period is switched off, so the model runs sizing days only.',
       'No action needed. To simulate a whole year, turn on Run Simulation for Weather File Run Periods in the Simulation Settings tab.'],
      ['فایل آب‌وهوا لازم نیست', 'دورهٔ اجرای با فایل آب‌وهوا خاموش است و مدل فقط روزهای طراحی را اجرا می‌کند.',
       'کاری لازم نیست. برای شبیه‌سازی یک سال کامل، در تب Simulation Settings گزینهٔ Run Simulation for Weather File Run Periods را روشن کنید.']),
    'weather-not-found' => t('error',
      ['Weather file not found', 'The model points to %{file}, but that file does not exist.',
       'In the Site tab, Weather File & Design Days, click Change Weather File and pick an EPW file that exists on this computer.'],
      ['فایل آب‌وهوا پیدا نشد', 'مدل به %{file} اشاره می‌کند، ولی این فایل وجود ندارد.',
       'در تب Site و بخش Weather File & Design Days روی Change Weather File بزنید و یک فایل EPW را که روی این رایانه هست انتخاب کنید.']),
    'epw-unreadable' => t('info',
      ['EPW header not readable', 'The first line of %{file} is not a standard LOCATION line, so the location checks were skipped.',
       'Open the EPW in a text editor and check that line 1 starts with LOCATION and has 10 comma-separated fields, or download the file again.'],
      ['سرفایل EPW خوانده نشد', 'خط اول %{file} یک خط استاندارد LOCATION نیست و بررسی‌های مکان انجام نشد.',
       'فایل EPW را با یک ویرایشگر متن باز کنید و ببینید خط اول با LOCATION شروع می‌شود و ۱۰ فیلد جداشده با ویرگول دارد؛ در غیر این صورت فایل را دوباره دانلود کنید.']),
    # --- site location against the EPW
    'location-ok' => t('info',
      ['Site matches the weather file', 'The model Site is %{km} km from the EPW location (%{city}), inside the %{limit} km tolerance.', NONE_EN],
      ['مکان مدل با فایل آب‌وهوا می‌خواند', 'مکان Site مدل %{km} کیلومتر با مکان EPW (%{city}) فاصله دارد، یعنی در حد مجاز %{limit} کیلومتر است.', NONE_FA]),
    'location-mismatch' => t('warning',
      ['Site location differs from the weather file', 'The model Site is %{km} km away from the EPW location (%{city}), so sun angles and design days may belong to another place.',
       'In the Site tab, Location, set Latitude and Longitude to %{epw_lat} and %{epw_lon} to match the EPW, or choose the right weather file.'],
      ['مکان مدل با فایل آب‌وهوا فرق دارد', 'مکان Site مدل %{km} کیلومتر از مکان EPW (%{city}) دور است و زاویهٔ خورشید و روزهای طراحی ممکن است مال جای دیگری باشند.',
       'در تب Site و بخش Location مقدار Latitude و Longitude را برابر %{epw_lat} و %{epw_lon} بگذارید تا با EPW یکی شود، یا فایل آب‌وهوای درست را انتخاب کنید.']),
    'timezone-mismatch' => t('warning',
      ['Time zone differs from the weather file', 'The model Site time zone is %{model_tz} h but the EPW says %{epw_tz} h, which shifts the sun position by the difference.',
       'In the Site tab, Location, set Time Zone to %{epw_tz}.'],
      ['منطقهٔ زمانی با فایل آب‌وهوا فرق دارد', 'منطقهٔ زمانی Site مدل %{model_tz} ساعت است ولی EPW مقدار %{epw_tz} را می‌گوید و موقعیت خورشید به‌اندازهٔ این اختلاف جابه‌جا می‌شود.',
       'در تب Site و بخش Location مقدار Time Zone را برابر %{epw_tz} بگذارید.']),
    'elevation-differs' => t('info',
      ['Elevation differs from the weather file', 'The model Site elevation is %{model_elev} m and the EPW says %{epw_elev} m.',
       'In the Site tab, Location, set Elevation to %{epw_elev} if you want the two to agree.'],
      ['ارتفاع با فایل آب‌وهوا فرق دارد', 'ارتفاع Site مدل %{model_elev} متر است و EPW مقدار %{epw_elev} متر را می‌گوید.',
       'اگر می‌خواهید این دو یکی باشند، در تب Site و بخش Location مقدار Elevation را برابر %{epw_elev} بگذارید.']),
    'site-not-set' => t('info',
      ['No Site location in the model', 'The model has no Site location set, so OpenStudio takes the location from the EPW.', NONE_EN],
      ['در مدل مکان Site تعیین نشده', 'مدل مکان Site ندارد و OpenStudio مکان را از فایل EPW برمی‌دارد.', NONE_FA]),
    # --- design days
    'design-days-ok' => t('info',
      ['Design days present', 'The model has %{count} design days for sizing.', NONE_EN],
      ['روزهای طراحی موجودند', 'مدل %{count} روز طراحی برای تعیین ظرفیت دارد.', NONE_FA]),
    'design-days-none' => t('info',
      ['No design days', 'The model has no design days, which is fine because it has no HVAC equipment that needs sizing.',
       'No action needed. To size equipment later, import the DDY file in the Site tab, Weather File & Design Days.'],
      ['روز طراحی وجود ندارد', 'مدل روز طراحی ندارد و این مشکلی نیست چون تجهیزات HVAC که به تعیین ظرفیت نیاز داشته باشند در آن نیست.',
       'کاری لازم نیست. برای تعیین ظرفیت تجهیزات بعداً فایل DDY را در تب Site و بخش Weather File & Design Days وارد کنید.']),
    'design-days-missing' => t('warning',
      ['Design days are missing', 'The model has air loops, plant loops or zone equipment but no design days, so autosizing will fail.',
       'In the Site tab, Weather File & Design Days, import the DDY file for your location.'],
      ['روزهای طراحی نیست', 'مدل حلقهٔ هوا، حلقهٔ آب یا تجهیزات زون دارد ولی روز طراحی ندارد و autosize شکست می‌خورد.',
       'در تب Site و بخش Weather File & Design Days فایل DDY مربوط به مکان خود را وارد کنید.']),
    'design-days-elsewhere' => t('info',
      ['Design days may be for another place', 'None of the %{count} design day names contains %{city}, the city of the weather file.',
       'If this is not intended, import the DDY file of %{city} in the Site tab, Weather File & Design Days.'],
      ['روزهای طراحی ممکن است مال جای دیگری باشند', 'نام هیچ‌یک از %{count} روز طراحی شامل %{city}، شهر فایل آب‌وهوا، نیست.',
       'اگر این عمدی نیست، فایل DDY شهر %{city} را در تب Site و بخش Weather File & Design Days وارد کنید.']),
    # --- geometry
    'convexity-ok' => t('info',
      ['Zone shapes are fine', '%{count} zones were checked and all are convex, so any Solar Distribution setting works.', NONE_EN],
      ['شکل زون‌ها مناسب است', '%{count} زون بررسی شد و همه محدب هستند، پس هر تنظیم Solar Distribution درست کار می‌کند.', NONE_FA]),
    'convexity-skipped' => t('info',
      ['Zone shape not checked', '%{count} zones (for example %{object}) have more than %{limit} surface planes, so their convexity was not checked.',
       'If Solar Distribution is an Interior option, check these zones yourself or set Solar Distribution to FullExterior (this applies to the whole model), or split them into smaller convex zones.'],
      ['شکل زون بررسی نشد', '%{count} زون (مثلاً %{object}) بیش از %{limit} صفحهٔ سطح دارند و محدب بودن آنها بررسی نشد.',
       'اگر Solar Distribution روی یکی از گزینه‌های Interior است، این زون‌ها را خودتان بررسی کنید یا Solar Distribution را روی FullExterior بگذارید (این تنظیم برای کل مدل اعمال می‌شود)، یا آنها را به زون‌های محدب کوچک‌تر تقسیم کنید.']),
    'nonconvex-zone' => t('warning',
      ['Zone is not convex', 'Solar Distribution is %{distribution}, which assumes convex zones, but %{object} is not convex. EnergyPlus does not switch this zone to FullExterior by itself; it stops with a severe error.',
       'In the Simulation Settings tab set Solar Distribution to FullExterior (this applies to the whole model), or split %{object} into convex zones.'],
      ['زون محدب نیست', 'Solar Distribution برابر %{distribution} است که زون محدب فرض می‌کند، ولی %{object} محدب نیست. EnergyPlus این زون را خودش به FullExterior تغییر نمی‌دهد و با خطای Severe متوقف می‌شود.',
       'در تب Simulation Settings مقدار Solar Distribution را FullExterior بگذارید (این تنظیم برای کل مدل اعمال می‌شود)، یا %{object} را به چند زون محدب تقسیم کنید.']),
    'nonconvex-zone-info' => t('info',
      ['Zone is not convex', 'Zone %{object} is not convex, which is acceptable with Solar Distribution %{distribution} and shadow calculation method %{method}, because the sun is not traced against the zone shape.',
       'No action needed unless you switch to an Interior Solar Distribution with a shadow calculation method other than PixelCounting.'],
      ['زون محدب نیست', 'زون %{object} محدب نیست و با Solar Distribution برابر %{distribution} و روش محاسبهٔ سایهٔ %{method} مشکلی ندارد، چون مسیر خورشید روی شکل زون دنبال نمی‌شود.',
       'کاری لازم نیست، مگر اینکه Solar Distribution را به یکی از گزینه‌های Interior تغییر دهید و روش محاسبهٔ سایه چیزی غیر از PixelCounting باشد.']),
    'nonconvex-surface' => t('info',
      ['Surfaces with non-convex outlines', '%{count} surfaces (for example %{object}) have a non-convex outline, which EnergyPlus accepts but may hide sliver or overlapping shapes.',
       'In the Geometry tab check those surfaces and split them into convex pieces if you see shading warnings.'],
      ['سطح‌هایی با پیرامون غیرمحدب', '%{count} سطح (مثلاً %{object}) پیرامون غیرمحدب دارند که EnergyPlus می‌پذیرد، ولی ممکن است شکل‌های باریک یا همپوشان را پنهان کند.',
       'در تب Geometry این سطح‌ها را بررسی کنید و اگر هشدار سایه‌اندازی دیدید آنها را به تکه‌های محدب تقسیم کنید.']),
    # --- greenhouse zone choice
    'sunspace-selected' => t('info',
      ['Greenhouse zone for the checks', 'The zone-specific checks use %{object}, which has %{ratio} m2 of exterior glazing per m2 of floor.',
       'To check another zone, set the check_zone argument of this measure to its name.'],
      ['زون گلخانه برای بررسی‌ها', 'بررسی‌های مخصوص زون دربارهٔ %{object} انجام شد که %{ratio} مترمربع شیشهٔ بیرونی به‌ازای هر مترمربع کف دارد.',
       'برای بررسی زون دیگر، آرگومان check_zone این مژر را برابر نام آن زون بگذارید.']),
    'check-zone-missing' => t('warning',
      ['Chosen greenhouse zone not found', 'The check_zone argument names %{requested}, but the model has no zone with that name (it may have been renamed or deleted). The zone-specific checks use the automatic choice instead.',
       'Set the check_zone argument of this measure to an existing zone, or to auto.'],
      ['زون انتخاب‌شده پیدا نشد', 'آرگومان check_zone زون %{requested} را نام برده، ولی مدل زونی با این نام ندارد (شاید نامش عوض شده یا حذف شده است). بررسی‌های مخصوص زون به‌جای آن با انتخاب خودکار انجام شد.',
       'آرگومان check_zone این مژر را برابر یکی از زون‌های موجود یا auto بگذارید.']),
    'sunspace-none' => t('info',
      ['No greenhouse zone found', 'No zone has exterior glazing, so the zone-specific checks were skipped.',
       'Add glazing in the Geometry tab, or set the check_zone argument of this measure to the zone you want checked.'],
      ['زون گلخانه پیدا نشد', 'هیچ زونی شیشهٔ بیرونی ندارد و بررسی‌های مخصوص زون انجام نشد.',
       'در تب Geometry شیشه اضافه کنید، یا آرگومان check_zone این مژر را برابر زونی بگذارید که می‌خواهید بررسی شود.']),
    # --- ground
    'ground-temperature-default' => t('warning',
      ['No ground temperature set', 'The floor of %{object} touches the ground but the model has no Site Ground Temperature object, so EnergyPlus uses 18 C all year.',
       'In the Site tab, Ground Temperature, enter monthly Building Surface ground temperatures close to the yearly mean air temperature of your site.'],
      ['دمای زمین تعیین نشده', 'کف %{object} با زمین تماس دارد ولی مدل شیء Site Ground Temperature ندارد و EnergyPlus تمام سال ۱۸ درجه سانتی‌گراد می‌گیرد.',
       'در تب Site و بخش Ground Temperature دمای ماهانهٔ Building Surface را نزدیک به میانگین سالانهٔ دمای هوای محل خود وارد کنید.']),
    'ground-temperature-set' => t('info',
      ['Ground temperature set', 'The monthly ground temperature under %{object} runs from %{min} C to %{max} C.', NONE_EN],
      ['دمای زمین تعیین شده', 'دمای ماهانهٔ زمین زیر %{object} از %{min} تا %{max} درجه سانتی‌گراد است.', NONE_FA]),
    'floor-adiabatic' => t('warning',
      ['Greenhouse floor is adiabatic', 'The floor of %{object} has no heat flow to the ground, so the soil heat store is ignored.',
       'In the Spaces tab, Surfaces, set Outside Boundary Condition of that floor to Ground.'],
      ['کف گلخانه آدیاباتیک است', 'کف %{object} هیچ تبادل گرمایی با زمین ندارد و ذخیرهٔ گرمایی خاک نادیده گرفته می‌شود.',
       'در تب Spaces و بخش Surfaces مقدار Outside Boundary Condition آن کف را Ground بگذارید.']),
    'ground-foundation' => t('info',
      ['Floor uses a ground model', 'The floor of %{object} uses %{condition}, so the simple ground temperature is not used for it.', NONE_EN],
      ['کف از مدل زمین دیگری استفاده می‌کند', 'کف %{object} از %{condition} استفاده می‌کند و دمای سادهٔ زمین برای آن به کار نمی‌رود.', NONE_FA]),
    # --- free running
    'sunspace-conditioned' => t('warning',
      ['Greenhouse is conditioned', '%{object} has %{reasons}, but a free-running greenhouse should have no thermostat and no conditioning equipment.',
       'In the Thermal Zones tab remove the thermostat and the equipment of %{object}, or set the expect_free_running argument of this measure to false.'],
      ['گلخانه کنترل دما دارد', '%{object} این موارد را دارد: %{reasons}، در حالی که گلخانهٔ بدون تأسیسات (free running) نباید ترموستات یا تجهیزات گرمایش و سرمایش داشته باشد.',
       'در تب Thermal Zones ترموستات و تجهیزات %{object} را حذف کنید، یا آرگومان expect_free_running این مژر را false بگذارید.']),
    'sunspace-free-running' => t('info',
      ['Greenhouse is free running', '%{object} has no thermostat and no conditioning equipment, so its temperature follows the weather.', NONE_EN],
      ['گلخانه بدون تأسیسات (free running) است', '%{object} ترموستات و تجهیزات گرمایش و سرمایش ندارد و دمایش از آب‌وهوا پیروی می‌کند.', NONE_FA]),
    # --- glazing
    'simple-glazing-ir' => t('warning',
      ['Simple glazing used for a film cover', 'Construction %{object} (U %{u}) uses Simple Glazing System, which treats the cover as opaque to long-wave radiation, but polyethylene and similar films transmit infrared, so night losses are under-estimated.',
       'In the Constructions tab build a layered construction from a Glazing material, set its Infrared Transmittance at Normal Incidence, and assign it to these windows.'],
      ['برای پوشش پلاستیکی از شیشهٔ ساده استفاده شده', 'سازهٔ %{object} (U برابر %{u}) از Simple Glazing System استفاده می‌کند که پوشش را برای تابش بلندموج کدر می‌گیرد، در حالی که پلی‌اتیلن و فیلم‌های مشابه فروسرخ را عبور می‌دهند و اتلاف شب کمتر از واقعیت برآورد می‌شود.',
       'در تب Constructions یک سازهٔ لایه‌ای از مادهٔ Glazing بسازید، مقدار Infrared Transmittance at Normal Incidence را بدهید و آن را به این پنجره‌ها نسبت دهید.']),
    'simple-glazing-info' => t('info',
      ['Simple glazing system', 'Construction %{object} (U %{u}) uses Simple Glazing System on %{count} windows, which is fine for glass.',
       'No action needed for glass; for plastic film use a layered construction instead.'],
      ['شیشهٔ ساده (Simple Glazing)', 'سازهٔ %{object} (U برابر %{u}) روی %{count} پنجره از Simple Glazing System استفاده می‌کند که برای شیشه مناسب است.',
       'برای شیشه کاری لازم نیست؛ برای پوشش پلاستیکی به‌جای آن از سازهٔ لایه‌ای استفاده کنید.']),
    # --- air change rates
    'infiltration-ach-extreme' => t('error',
      ['Infiltration is extreme', 'Zone %{object} gets %{ach} air changes per hour from infiltration (at %{delta_k} K and %{wind} m/s reference conditions), far above %{limit}, which is usually a unit mix-up.',
       'In the Loads tab check the Infiltration of %{object}; a glass greenhouse is typically 0.5 to 2 ACH.'],
      ['نفوذ هوا بسیار زیاد است', 'زون %{object} از نفوذ هوا %{ach} تعویض هوا در ساعت (ACH) در شرایط مرجع %{delta_k} کلوین و %{wind} متر بر ثانیه می‌گیرد که خیلی بیشتر از %{limit} است و معمولاً اشتباه در واحد است.',
       'در تب Loads مقدار Infiltration زون %{object} را بررسی کنید؛ گلخانهٔ شیشه‌ای معمولاً ۰٫۵ تا ۲ ACH دارد.']),
    'infiltration-ach-high' => t('warning',
      ['Infiltration is high', 'Zone %{object} gets %{ach} air changes per hour from infiltration (at %{delta_k} K and %{wind} m/s reference conditions), while a typical glass greenhouse has 0.5 to 2.',
       'In the Loads tab lower the Infiltration of %{object} unless you have measured this leakage.'],
      ['نفوذ هوا زیاد است', 'زون %{object} از نفوذ هوا %{ach} تعویض هوا در ساعت در شرایط مرجع %{delta_k} کلوین و %{wind} متر بر ثانیه می‌گیرد، در حالی که گلخانهٔ شیشه‌ای معمولی ۰٫۵ تا ۲ دارد.',
       'در تب Loads مقدار Infiltration زون %{object} را کم کنید، مگر اینکه این نشتی را اندازه گرفته باشید.']),
    'infiltration-none' => t('warning',
      ['No infiltration in the greenhouse', 'Zone %{object} has no infiltration (evaluated at %{delta_k} K and %{wind} m/s reference conditions), and an airtight greenhouse overheats.',
       'In the Loads tab add an Infiltration object to the spaces of %{object}, for example 0.5 to 2 air changes per hour.'],
      ['گلخانه نفوذ هوا ندارد', 'زون %{object} نفوذ هوا ندارد (در شرایط مرجع %{delta_k} کلوین و %{wind} متر بر ثانیه) و گلخانهٔ کاملاً آب‌بندشده بیش از حد گرم می‌شود.',
       'در تب Loads برای فضاهای %{object} یک شیء Infiltration اضافه کنید، مثلاً ۰٫۵ تا ۲ تعویض هوا در ساعت.']),
    'infiltration-unconverted' => t('info',
      ['Leakage objects not converted', '%{count} infiltration objects use effective leakage area or flow coefficients, which this check does not convert to air changes.',
       'Check those objects by hand in the Loads tab.'],
      ['اشیای نشتی تبدیل نشدند', '%{count} شیء نفوذ هوا از سطح نشتی مؤثر یا ضرایب جریان استفاده می‌کنند و این بررسی آنها را به تعویض هوا تبدیل نمی‌کند.',
       'این اشیا را در تب Loads دستی بررسی کنید.']),
    'ventilation-ach-extreme' => t('error',
      ['Natural ventilation is extreme', 'Zone %{object} could reach %{ach} air changes per hour from ventilation (reference wind %{wind} m/s, indoor-outdoor difference %{delta_k} K), far above %{limit}.',
       'Check the opening area and units of the ventilation object, for example the clear_area_m2 argument of Summer Window.'],
      ['تهویهٔ طبیعی بسیار زیاد است', 'زون %{object} می‌تواند از تهویه به %{ach} تعویض هوا در ساعت برسد (با باد مرجع %{wind} متر بر ثانیه و اختلاف دمای %{delta_k} کلوین) که خیلی بیشتر از %{limit} است.',
       'مساحت بازشو و واحد شیء تهویه را بررسی کنید، مثلاً آرگومان clear_area_m2 در Summer Window.']),
    'ventilation-ach-high' => t('warning',
      ['Natural ventilation is very high', 'Zone %{object} could reach %{ach} air changes per hour from ventilation (reference wind %{wind} m/s, indoor-outdoor difference %{delta_k} K), above %{limit}.',
       'Check the opening area of the ventilation object, or the clear_area_m2 and fraction arguments of Summer Window.'],
      ['تهویهٔ طبیعی خیلی زیاد است', 'زون %{object} می‌تواند از تهویه به %{ach} تعویض هوا در ساعت برسد (با باد مرجع %{wind} متر بر ثانیه و اختلاف دمای %{delta_k} کلوین) که بیشتر از %{limit} است.',
       'مساحت بازشوی شیء تهویه را بررسی کنید، یا آرگومان‌های clear_area_m2 و fraction در Summer Window را.']),
    'mixing-ach-high' => t('warning',
      ['Zone mixing is high', 'Zone %{object} receives %{ach} air changes per hour through ZoneMixing, above %{limit}.',
       'Check the flow rate of the ZoneMixing objects into %{object}; for the Winter Exchange it is the exchange_flow_m3s argument of Thermal Mass and Shade.'],
      ['اختلاط هوای زون زیاد است', 'زون %{object} از راه ZoneMixing %{ach} تعویض هوا در ساعت دریافت می‌کند که بیشتر از %{limit} است.',
       'دبی اشیای ZoneMixing را که وارد %{object} می‌شوند بررسی کنید؛ برای Winter Exchange همان آرگومان exchange_flow_m3s در Thermal Mass and Shade است.']),
    'airflow-ok' => t('info',
      ['Air change rates look reasonable', 'Infiltration, ventilation and mixing are within the usual limits (air changes per hour: %{zones}).', NONE_EN],
      ['نرخ تعویض هوا معقول است', 'نفوذ هوا، تهویه و اختلاط در حد معمول هستند (تعویض هوا در ساعت: %{zones}).', NONE_FA]),
    # --- toolkit objects
    'shade-on-operable' => t('warning',
      ['Shade on an operable window', 'The toolkit shading control is on %{object}, which is not fixed glazing, so a window that should open is covered.',
       'In the Spaces tab, Sub Surfaces, remove the shading control from that window, or re-run Thermal Mass and Shade, which shades fixed glazing only.'],
      ['سایه‌بان روی پنجرهٔ بازشو', 'کنترل سایه‌بان Greenhouse Lab روی %{object} است که شیشهٔ ثابت نیست و پنجره‌ای که باید باز شود پوشانده شده است.',
       'در تب Spaces و بخش Sub Surfaces کنترل سایه‌بان را از آن پنجره بردارید، یا Thermal Mass and Shade را دوباره اجرا کنید که فقط شیشهٔ ثابت را سایه می‌اندازد.']),
    'shade-not-exterior' => t('error',
      ['Shade on an interior window', 'The toolkit exterior shade is on %{object}, whose surface does not face outdoors, so it cannot work.',
       'In the Spaces tab, Sub Surfaces, remove the shading control from that window, or re-run Thermal Mass and Shade.'],
      ['سایه‌بان روی پنجرهٔ داخلی', 'سایه‌بان بیرونی Greenhouse Lab روی %{object} است که سطح آن رو به بیرون نیست و نمی‌تواند کار کند.',
       'در تب Spaces و بخش Sub Surfaces کنترل سایه‌بان را از آن پنجره بردارید، یا Thermal Mass and Shade را دوباره اجرا کنید.']),
    'shade-ok' => t('info',
      ['Seasonal shade is placed correctly', 'The toolkit shade covers %{count} exterior fixed windows.', NONE_EN],
      ['سایه‌بان فصلی درست قرار گرفته', 'سایه‌بان Greenhouse Lab %{count} پنجرهٔ ثابت بیرونی را می‌پوشاند.', NONE_FA]),
    'vent-no-window' => t('warning',
      ['Vent without a window', 'Vent %{object} is in a zone with no exterior window, glass door or skylight, so it opens something that is not in the model.',
       'Add a window to that zone in the Geometry tab, or re-run Summer Window with a valid window.'],
      ['دریچه بدون پنجره', 'دریچهٔ %{object} در زونی است که پنجره، درِ شیشه‌ای یا نورگیر بیرونی ندارد و چیزی را باز می‌کند که در مدل نیست.',
       'در تب Geometry به آن زون پنجره اضافه کنید، یا Summer Window را با پنجرهٔ معتبر دوباره اجرا کنید.']),
    'vent-area-too-large' => t('warning',
      ['Vent larger than its windows', 'Vent %{object} opens %{area} m2 but the zone has only %{window_area} m2 of exterior windows, glass doors and skylights.',
       'Lower the clear_area_m2 argument of Summer Window, or add window area in the Geometry tab.'],
      ['دریچه از پنجره‌هایش بزرگ‌تر است', 'دریچهٔ %{object} %{area} مترمربع باز می‌شود ولی زون فقط %{window_area} مترمربع پنجره، درِ شیشه‌ای و نورگیر بیرونی دارد.',
       'آرگومان clear_area_m2 در Summer Window را کمتر کنید، یا در تب Geometry پنجرهٔ بیشتری اضافه کنید.']),
    'vent-ok' => t('info',
      ['Vent matches its window', 'Vent %{object} opens %{area} m2 against %{window_area} m2 of exterior operable windows.', NONE_EN],
      ['دریچه با پنجره‌اش می‌خواند', 'دریچهٔ %{object} %{area} مترمربع باز می‌شود و زون %{window_area} مترمربع پنجرهٔ بازشوی بیرونی دارد.', NONE_FA]),
    'exchange-one-way' => t('warning',
      ['Winter exchange runs one way', 'The exchange %{object} has only one of its two airflows (warm air to the room, cool air return), so the air is not balanced.',
       'Run Thermal Mass and Shade again with the winter_exchange argument on.'],
      ['تبادل زمستانی یک‌طرفه است', 'تبادل %{object} فقط یکی از دو جریان خود را دارد (هوای گرم به اتاق، بازگشت هوای خنک) و هوا متعادل نیست.',
       'Thermal Mass and Shade را دوباره با روشن بودن آرگومان winter_exchange اجرا کنید.']),
    'exchange-not-adjacent' => t('warning',
      ['Exchange zones are not adjacent', 'Zones %{object} do not share an interior wall, so air cannot really pass between them.',
       'Name an adjoining zone in the exchange_zone argument of Thermal Mass and Shade, or add the shared wall in the Geometry tab.'],
      ['زون‌های تبادل مجاور نیستند', 'زون‌های %{object} دیوار داخلی مشترک ندارند و هوا نمی‌تواند واقعاً بین آنها جابه‌جا شود.',
       'در آرگومان exchange_zone مربوط به Thermal Mass and Shade یک زون مجاور را نام ببرید، یا دیوار مشترک را در تب Geometry اضافه کنید.']),
    'exchange-ok' => t('info',
      ['Winter exchange is balanced', 'The exchange %{object} has both airflows and the two zones share a wall.', NONE_EN],
      ['تبادل زمستانی متعادل است', 'تبادل %{object} هر دو جریان را دارد و دو زون دیوار مشترک دارند.', NONE_FA]),
    'mass-summary' => t('info',
      ['Thermal mass present', 'The model has %{count} toolkit thermal mass objects with %{area} m2 of surface in total.', NONE_EN],
      ['جرم حرارتی وجود دارد', 'مدل %{count} شیء جرم حرارتی Greenhouse Lab با مجموع %{area} مترمربع سطح دارد.', NONE_FA]),
    # --- arguments of measures in the workflow
    'arg-zone-missing' => t('error',
      ['Zone in a measure argument does not exist', 'The measure %{measure} names the zone %{object}, but the model has no such thermal zone.',
       'Set the %{argument} argument of %{measure} to the exact name of an existing thermal zone.'],
      ['زونِ آرگومان یک مژر وجود ندارد', 'مژر %{measure} زون %{object} را نام برده، ولی مدل چنین زونی ندارد.',
       'آرگومان %{argument} در %{measure} را برابر نام دقیق یک زون موجود بگذارید.']),
    'arg-report-zone-missing' => t('warning',
      ['Report zone does not exist', 'The Performance Report names the zone %{object} in %{argument}, but the model has no such thermal zone.',
       'Set the %{argument} argument of the Performance Report to an existing zone name, or to Auto or None.'],
      ['زون گزارش وجود ندارد', 'گزارش عملکرد در %{argument} زون %{object} را نام برده، ولی مدل چنین زونی ندارد.',
       'آرگومان %{argument} در گزارش عملکرد را برابر نام یک زون موجود، یا Auto یا None بگذارید.']),
    'arg-window-missing' => t('error',
      ['Window in a measure argument does not exist', 'The Summer Window argument window is %{object}, but the model has no such window.',
       'Set the window argument of Summer Window to an exterior window of a thermal zone, or to all windows of a zone (choose from its list).'],
      ['پنجرهٔ آرگومان وجود ندارد', 'آرگومان window در Summer Window برابر %{object} است ولی مدل چنین پنجره‌ای ندارد.',
       'آرگومان window در Summer Window را برابر یک پنجرهٔ بیرونی یک زون حرارتی، یا همهٔ پنجره‌های یک زون بگذارید (از فهرست آن انتخاب کنید).']),
    'arg-window-not-operable' => t('error',
      ['Window cannot be vented', 'The Summer Window argument window is %{object}, which is not an exterior window, glass door or skylight of a thermal zone (or a zone with such windows).',
       'Pick a window on an outdoor surface of a thermal zone, or all windows of a zone, from the list of Summer Window.'],
      ['پنجره قابل تهویه نیست', 'پنجرهٔ %{object} در آرگومان window از Summer Window پنجره، درِ شیشه‌ای یا نورگیر بیرونیِ یک زون حرارتی (یا زونی با چنین پنجره‌هایی) نیست.',
       'از فهرست Summer Window پنجره‌ای روی سطح بیرونی یک زون حرارتی، یا همهٔ پنجره‌های یک زون را انتخاب کنید.']),
    'arg-no-fixed-glass' => t('error',
      ['No fixed glazing to shade', 'Thermal Mass and Shade has seasonal_shade on, but zone %{object} has no exterior fixed window, glass door or skylight.',
       'Switch the seasonal_shade argument off, or set the Sub Surface Type of the glazing to FixedWindow in the Spaces tab.'],
      ['شیشهٔ ثابتی برای سایه‌انداختن نیست', 'در Thermal Mass and Shade آرگومان seasonal_shade روشن است ولی زون %{object} پنجرهٔ ثابت، در شیشه‌ای یا نورگیر بیرونی ندارد.',
       'آرگومان seasonal_shade را خاموش کنید، یا در تب Spaces مقدار Sub Surface Type شیشه‌ها را FixedWindow بگذارید.']),
    'arg-exchange-zone' => t('error',
      ['Winter exchange has no room to send air to', 'Thermal Mass and Shade has winter_exchange on, but %{detail}.',
       'Set the exchange_zone argument to the name of an existing zone next to %{object}, or leave it blank only when a conditioned zone shares a wall with it.'],
      ['تبادل زمستانی اتاقی برای فرستادن هوا ندارد', 'در Thermal Mass and Shade آرگومان winter_exchange روشن است ولی %{detail}.',
       'آرگومان exchange_zone را برابر نام یک زون موجود کنار %{object} بگذارید، و فقط وقتی آن را خالی بگذارید که یک زونِ دارای کنترل دما با آن دیوار مشترک دارد.']),
    'arg-exchange-not-adjacent' => t('warning',
      ['Exchange zone is not adjacent', 'The exchange_zone %{object} does not share an interior wall with the greenhouse zone %{sunspace}.',
       'Pick a zone that shares a wall with %{sunspace} in the exchange_zone argument.'],
      ['زون تبادل مجاور نیست', 'زون %{object} در exchange_zone با زون گلخانه %{sunspace} دیوار داخلی مشترک ندارد.',
       'در آرگومان exchange_zone زونی را انتخاب کنید که با %{sunspace} دیوار مشترک دارد.']),
    'args-ok' => t('info',
      ['Measure arguments match the model', 'The arguments of %{measures} in the workflow point to objects that exist in the model.', NONE_EN],
      ['آرگومان‌های مژرها با مدل می‌خوانند', 'آرگومان‌های %{measures} در workflow به اشیایی اشاره می‌کنند که در مدل هستند.', NONE_FA]),
    # --- EMS
    'ems-sensor-key' => t('error',
      ['EMS sensor points to a missing zone', 'Sensor %{object} reads the zone \'%{key}\', which does not exist, so the control cannot run (a zone was probably renamed after the measure ran).',
       'Re-run the measure that created the sensor after the final zone names are set.'],
      ['حسگر EMS به زونی اشاره می‌کند که نیست', 'حسگر %{object} زون \'%{key}\' را می‌خواند که وجود ندارد و کنترل کار نمی‌کند (احتمالاً بعد از اجرای مژر نام زون عوض شده).',
       'بعد از نهایی شدن نام زون‌ها، مژری را که این حسگر را ساخته دوباره اجرا کنید.']),
    'ems-autoshade-incomplete' => t('error',
      ['Automatic shade is incomplete', 'The automatic shade is missing these parts: %{missing}.',
       'Re-run Thermal Mass and Shade with shade_control set to automatic to rebuild all its parts.'],
      ['سایه‌بان خودکار ناقص است', 'این بخش‌ها از سایه‌بان خودکار کم است: %{missing}.',
       'Thermal Mass and Shade را با shade_control برابر automatic دوباره اجرا کنید تا همهٔ بخش‌ها دوباره ساخته شوند.']),
    'ems-autoshade-control-type' => t('warning',
      ['Shade control type was changed', 'The toolkit shading control %{object} is type %{type}, but the automatic shade needs OnIfScheduleAllows so that EMS can drive it.',
       'Re-run Thermal Mass and Shade with shade_control set to automatic.'],
      ['نوع کنترل سایه‌بان تغییر کرده', 'کنترل سایه‌بان Greenhouse Lab با نام %{object} از نوع %{type} است، ولی سایه‌بان خودکار نوع OnIfScheduleAllows می‌خواهد تا EMS بتواند آن را فرمان دهد.',
       'Thermal Mass and Shade را با shade_control برابر automatic دوباره اجرا کنید.']),
    'ems-ventguard-incomplete' => t('error',
      ['Vent guard is incomplete', 'The vent guard is missing these parts: %{missing}.',
       'Re-run Summer Window with keep_heat_for_room on, after Thermal Mass and Shade has added the Winter Exchange.'],
      ['نگهبان دریچه ناقص است', 'این بخش‌ها از نگهبان دریچه کم است: %{missing}.',
       'Summer Window را با روشن بودن keep_heat_for_room دوباره اجرا کنید، پس از آنکه Thermal Mass and Shade تبادل زمستانی را ساخته است.']),
    'ems-orphans' => t('warning',
      ['EMS objects without a program', 'The toolkit EMS objects of %{object} have no program, so they do nothing.',
       'Re-run the measure that created them, or delete these PTK_ objects.'],
      ['اشیای EMS بدون برنامه', 'اشیای EMS از Greenhouse Lab با نام %{object} برنامه ندارند و کاری نمی‌کنند.',
       'مژری را که آنها را ساخته دوباره اجرا کنید، یا این اشیای PTK_ را پاک کنید.']),
    'ems-ok' => t('info',
      ['Toolkit EMS is complete', 'The %{count} toolkit EMS objects are all connected (%{groups}).', NONE_EN],
      ['EMS از Greenhouse Lab کامل است', 'همهٔ %{count} شیء EMS از Greenhouse Lab به هم وصل هستند (%{groups}).', NONE_FA]),
    # --- the doctor itself
    'check-failed' => t('warning',
      ['A check could not run', 'The check %{object} stopped with an error: %{message}',
       'If this keeps happening, send the model to the Greenhouse Lab maintainers.'],
      ['یکی از بررسی‌ها اجرا نشد', 'بررسی %{object} با این خطا متوقف شد: %{message}',
       'اگر این مشکل تکرار شد، مدل را برای نگهدارندگان Greenhouse Lab بفرستید.'])
  }.freeze

  UI = {
    'en' => { initial: 'Checked the weather file, site location, design days, zone shapes, ground, free-running state, glazing, air change rates, toolkit objects, measure arguments and EMS.',
              final: '%{error} errors, %{warning} warnings, %{info} info.',
              sev: { 'error' => 'Error', 'warning' => 'Warning', 'info' => 'Info' },
              cols: %w[Severity Id Object Finding Why What\ to\ do Details],
              heading: 'Greenhouse Lab Model Doctor', model: 'Model', zone: 'Greenhouse zone', counts: 'Counts', none: 'none' },
    'fa' => { initial: 'فایل آب‌وهوا، مکان Site، روزهای طراحی، شکل زون‌ها، زمین، حالت بدون تأسیسات (free running)، شیشه‌ها، نرخ تعویض هوا، اشیای Greenhouse Lab، آرگومان مژرها و EMS بررسی شد.',
              final: '%{error} خطا، %{warning} هشدار، %{info} اطلاع.',
              sev: { 'error' => 'خطا', 'warning' => 'هشدار', 'info' => 'اطلاع' },
              cols: ['شدت', 'شناسه', 'شیء', 'یافته', 'چرا', 'چه کنم', 'جزئیات'],
              heading: 'دکتر مدل Greenhouse Lab', model: 'مدل', zone: 'زون گلخانه', counts: 'شمار', none: 'هیچ' }
  }.freeze

  def name; 'Greenhouse Lab - Model Doctor'; end

  def description
    'Check a greenhouse model for the mistakes that make an EnergyPlus run fail or give meaningless results, and say in plain words how to fix each one. It only reports and never changes the model.'
  end

  def modeler_description
    'Reads the model with optional getters only and writes doctor.json and report.html to the run folder. Checks the weather file and its location against the Site, design days, zone convexity against Solar Distribution, ground temperature and floor boundary, free-running state, glazing type for plastic films, infiltration, natural ventilation and zone mixing air changes per hour, the objects made by the other Greenhouse Lab measures, the arguments of those measures in the workflow, and the toolkit EMS objects (PTK_ prefix). Ventilation from ZoneVentilationWindandStackOpenArea is estimated at a reference 2 m/s wind and a 10 K indoor-outdoor difference. Error-level findings are reported as warnings prefixed ERROR: unless stop_on_errors is true, so a run is never blocked by default.'
  end

  # ------------------------------------------------------------------ arguments
  OUTPUTS = [
    ['doctor_errors', :integer, 'Errors', nil,
     'Number of error findings: problems that make the results wrong or the run fail.'],
    ['doctor_warnings', :integer, 'Warnings', nil,
     'Number of warning findings: results may be misleading; review them.'],
    ['doctor_info', :integer, 'Info', nil,
     'Number of info findings: notes and the checks that passed.']
  ].freeze

  # Values this measure registers with runner.registerValue. OpenStudio copies them into the
  # <outputs> of measure.xml (openstudio measure -u), so PAT and analysis tools can find them.
  def outputs
    result = OpenStudio::Measure::OSOutputVector.new
    OUTPUTS.each do |id, type, label, units, text|
      o = case type
          when :integer then OpenStudio::Measure::OSOutput.makeIntegerOutput(id)
          when :string then OpenStudio::Measure::OSOutput.makeStringOutput(id)
          else OpenStudio::Measure::OSOutput.makeDoubleOutput(id)
          end
      o.setDisplayName(label)
      o.setShortName(id)
      o.setDescription(text)
      o.setUnits(units) if units
      result << o
    end
    result
  end

  def arguments(model)
    args = OpenStudio::Measure::OSArgumentVector.new
    zones = OpenStudio::StringVector.new
    zones << 'auto'
    model.getThermalZones.map(&:nameString).sort.each { |n| zones << n }
    x = OpenStudio::Measure::OSArgument.makeChoiceArgument('check_zone', zones, false, true)
    x.setDisplayName('Greenhouse or sunspace zone to check')
    x.setDefaultValue('auto')
    args << x
    x = OpenStudio::Measure::OSArgument.makeBoolArgument('expect_free_running', true)
    x.setDisplayName('Greenhouse should be free running')
    x.setDefaultValue(true)
    args << x
    x = OpenStudio::Measure::OSArgument.makeBoolArgument('stop_on_errors', true)
    x.setDisplayName('Stop the run when an error is found')
    x.setDefaultValue(false)
    args << x
    choices = OpenStudio::StringVector.new
    LANGUAGES.each { |v| choices << v }
    x = OpenStudio::Measure::OSArgument.makeChoiceArgument('message_language', choices, true)
    x.setDisplayName('Language of the messages')
    x.setDefaultValue('English')
    args << x
    help = {
      'check_zone' => 'Zone for the greenhouse-specific checks. auto picks the zone with the most exterior glazing per floor area; if no zone has exterior glazing those checks are skipped.',
      'expect_free_running' => 'On (default), report a warning when the greenhouse zone has a thermostat or conditioning equipment, because a free-running greenhouse should have none.',
      'stop_on_errors' => 'Off (default): errors are reported as warnings starting with ERROR: and the run continues. On: errors stop the run.',
      'message_language' => 'Language of the messages shown in the run log. The JSON and HTML reports always carry both English and Persian.'
    }
    described = OpenStudio::Measure::OSArgumentVector.new
    args.each do |arg|
      arg.setDescription(help.fetch(arg.name))
      described << arg
    end
    described
  end

  # ------------------------------------------------------------------ helpers
  # Value of an OpenStudio optional (nil when empty) or the plain value.
  def opt(x)
    return x unless x.respond_to?(:is_initialized)
    x.is_initialized ? x.get : nil
  end

  def num(x)
    v = opt(x)
    v.nil? ? nil : v.to_f
  end

  def fmt(v)
    case v
    when Float
      return v.to_s unless v.finite?
      r = v.round(2)
      r == r.to_i ? r.to_i.to_s : r.to_s
    when Array then v.map { |e| fmt(e) }.join(', ')
    else v.to_s
    end
  end

  # A placeholder without a value raises (KeyError), so a wrong add() call shows up as check-failed
  # instead of a message with a silent gap.
  def render(template, vars)
    template.gsub(/%\{(\w+)\}/) { fmt(vars.fetch(Regexp.last_match(1).to_sym)) }
  end

  # Joins a list of details, each a String (the same in both languages) or a Text, into one Text.
  def join_text(items)
    pick = ->(i, lang) { i.is_a?(Text) ? i[lang] : i.to_s }
    Text.new(items.map { |i| pick.call(i, :en) }.join('; '), items.map { |i| pick.call(i, :fa) }.join('؛ '))
  end

  def add(id, object = '', details = {})
    entry = CATALOG.fetch(id)
    vars = details.merge(object: object.to_s)
    finding = { 'id' => id, 'severity' => entry[:severity], 'object' => object.to_s }
    %i[en fa].each do |lang|
      lang_vars = vars.transform_values { |v| v.is_a?(Text) ? v[lang] : v }
      finding[lang.to_s] = %i[title explain fix].each_with_object({}) { |k, h| h[k.to_s] = render(entry[lang][k], lang_vars) }
    end
    finding['details'] = details.each_with_object({}) do |(k, v), h|
      h[k.to_s] = v.is_a?(Text) ? v.en : v.is_a?(Float) ? (v.finite? ? v.round(3) : v.to_s) : v
    end
    @findings << finding
    finding
  end

  def guard(check)
    yield
  rescue StandardError => e
    add('check-failed', check, message: "#{e.class}: #{e.message}"[0, 200])
    @runner&.registerInfo("Doctor check '#{check}' failed: #{e.class}: #{e.message} at #{(e.backtrace || []).first(5).join(' < ')}")
  end

  def type_name(obj)
    obj.iddObjectType.valueName
  end

  def vent_object?(e)
    e.to_ZoneVentilationDesignFlowRate.is_initialized || e.to_ZoneVentilationWindandStackOpenArea.is_initialized
  end

  def ideal_loads_object?(e)
    type_name(e) == 'OS_ZoneHVAC_IdealLoadsAirSystem'
  end

  def conditioning_reasons(zone)
    reasons = []
    thermostat = zone.thermostatSetpointDualSetpoint.is_initialized
    thermostat ||= zone.respond_to?(:thermostat) && zone.thermostat.is_initialized
    reasons << 'thermostat' if thermostat
    reasons << 'ideal_air_loads' if zone.useIdealAirLoads
    reasons << 'air_loop' if zone.respond_to?(:airLoopHVAC) && zone.airLoopHVAC.is_initialized
    reasons << 'equipment' if zone.equipment.any? { |e| !vent_object?(e) }
    reasons
  end

  def zone_surfaces(zone)
    zone.spaces.flat_map { |sp| sp.surfaces.to_a }
  end

  def exterior_fenestration(zone)
    zone.spaces.flat_map { |sp| sp.surfaces.flat_map { |f| f.subSurfaces.to_a } }.select do |s|
      FENESTRATION.include?(s.subSurfaceType) && (p = opt(s.surface)) && p.outsideBoundaryCondition == 'Outdoors'
    end
  end

  def zone_floor_area(zone)
    zone.spaces.sum(&:floorArea)
  end

  def zone_volume(zone)
    zone.spaces.sum(&:volume)
  end

  def zone_of_surface(surface)
    sp = opt(surface.space)
    sp && opt(sp.thermalZone)
  end

  # Zones that share a Surface-boundary surface with the zone, as handle string => zone.
  def adjacent_zones(zone)
    found = {}
    zone_surfaces(zone).each do |f|
      next unless f.outsideBoundaryCondition == 'Surface'
      adj = opt(f.adjacentSurface)
      next unless adj
      other = zone_of_surface(adj)
      next if other.nil? || other.handle.to_s == zone.handle.to_s
      found[other.handle.to_s] = other
    end
    found
  end

  def find_zone(name)
    @zones.find { |z| z.nameString.casecmp(name.to_s.strip).zero? }
  end

  # ------------------------------------------------------------------ geometry math (arrays [x, y, z])
  def newell_normal(vs)
    nx = ny = nz = 0.0
    vs.each_with_index do |a, i|
      b = vs[(i + 1) % vs.size]
      nx += (a[1] - b[1]) * (a[2] + b[2])
      ny += (a[2] - b[2]) * (a[0] + b[0])
      nz += (a[0] - b[0]) * (a[1] + b[1])
    end
    len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    len < 1e-9 ? nil : [nx / len, ny / len, nz / len]
  end

  def vsub(a, b) = [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  def dot(a, b) = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  def cross(a, b) = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

  def building_vertices(surface, space)
    t = space.transformation
    surface.vertices.map { |v| p = t * v; [p.x, p.y, p.z] }
  end

  def polygon_convex?(vs)
    return true if vs.size < 4
    n = newell_normal(vs)
    return true unless n
    pos = neg = false
    vs.each_index do |i|
      a, b, c = vs[i], vs[(i + 1) % vs.size], vs[(i + 2) % vs.size]
      d = dot(cross(vsub(b, a), vsub(c, b)), n)
      pos = true if d > 1e-6
      neg = true if d < -1e-6
    end
    !(pos && neg)
  end

  def zone_convex?(zone)
    planes = []
    verts = []
    zone.spaces.each do |sp|
      sp.surfaces.each do |f|
        if f.outsideBoundaryCondition == 'Surface'
          adj = opt(f.adjacentSurface)
          other = adj && zone_of_surface(adj)
          next if other && other.handle.to_s == zone.handle.to_s # wall between two spaces of the same zone
        end
        vs = building_vertices(f, sp)
        verts.concat(vs)
        n = newell_normal(vs)
        planes << [n, vs.first] if n
      end
    end
    return nil if planes.size > CONVEXITY_MAX_PLANES # too big to test cheaply
    planes.all? { |n, p0| verts.all? { |v| dot(n, vsub(v, p0)) <= 0.01 } }
  end

  def distance_km(lat1, lon1, lat2, lon2)
    r = Math::PI / 180
    dlat = (lat2 - lat1) * r
    dlon = (lon2 - lon1) * r
    a = Math.sin(dlat / 2)**2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dlon / 2)**2
    2 * 6371.0 * Math.asin(Math.sqrt([a, 1.0].min))
  end

  # ------------------------------------------------------------------ the checks
  def choose_sunspace(model, requested)
    best = nil
    @zones.each do |z|
      fa = zone_floor_area(z)
      next unless fa > 0.01
      glass = exterior_fenestration(z).sum(&:grossArea)
      next unless glass > 0
      ratio = glass / fa
      best = [z, ratio] if best.nil? || ratio > best[1] + 1e-9
    end
    if requested != 'auto'
      z = find_zone(requested)
      unless z
        add('check-zone-missing', requested, requested: requested)
        return best
      end
      fa = zone_floor_area(z)
      ratio = fa > 0.01 ? exterior_fenestration(z).sum(&:grossArea) / fa : 0.0
      return [z, ratio]
    end
    best
  end

  def real_hvac?(model)
    return true unless model.getAirLoopHVACs.empty? && model.getPlantLoops.empty?
    @zones.any? { |z| z.equipment.any? { |e| !vent_object?(e) && !ideal_loads_object?(e) } }
  end

  def locate_weather(model, runner)
    candidates = []
    wf = model.weatherFile
    if wf.is_initialized
      pth = opt(wf.get.path)
      candidates << pth.to_s if pth
    end
    wpath = opt(runner.workflow.weatherFile)
    candidates << wpath.to_s if wpath
    candidates.reject!(&:empty?)
    return [:none, nil] if candidates.empty?
    candidates.each do |c|
      return [:found, c] if File.file?(c)
      begin
        hit = opt(runner.workflow.findFile(c)) || opt(runner.workflow.findFile(File.basename(c)))
        return [:found, hit.to_s] if hit && File.file?(hit.to_s)
      rescue StandardError
        nil
      end
    end
    [:not_found, candidates.first]
  end

  def read_epw_location(path)
    line = File.open(path, 'rb') { |f| f.read(4096) }.to_s
    line = line.force_encoding('UTF-8').scrub('?').lines.first.to_s.strip
    f = line.split(',').map(&:strip)
    return nil unless f.size >= 10 && f[0].casecmp('LOCATION').zero?
    lat, lon, tz, elev = f[6..9].map { |v| Float(v) }
    return nil unless lat.between?(-90, 90) && lon.between?(-180, 180)
    { city: f[1], state: f[2], country: f[3], lat: lat, lon: lon, tz: tz, elev: elev }
  rescue StandardError
    nil
  end

  def check_weather(model, runner)
    sc = model.simulationControl
    weather_run = sc.is_initialized ? sc.get.runSimulationforWeatherFileRunPeriods : true
    status, path = locate_weather(model, runner)
    case status
    when :none
      weather_run ? add('weather-missing') : add('weather-not-needed')
      return
    when :not_found
      add('weather-not-found', '', file: path)
      return
    end
    epw = read_epw_location(path)
    unless epw
      add('epw-unreadable', '', file: path)
      return
    end
    @epw = epw
    add('weather-ok', epw[:city], file: path, city: epw[:city], country: epw[:country], lat: epw[:lat], lon: epw[:lon], tz: epw[:tz], elev: epw[:elev])
    check_location(model, epw)
  end

  def check_location(model, epw)
    site = model.site
    unless site.is_initialized
      add('site-not-set')
      return
    end
    s = site.get
    if s.isLatitudeDefaulted && s.isLongitudeDefaulted
      add('site-not-set')
      return
    end
    km = distance_km(s.latitude, s.longitude, epw[:lat], epw[:lon])
    problems = 0
    if km > LOCATION_TOLERANCE_KM
      problems += 1
      add('location-mismatch', epw[:city], km: km, city: epw[:city], model_lat: s.latitude, model_lon: s.longitude, epw_lat: epw[:lat], epw_lon: epw[:lon])
    end
    unless s.isTimeZoneDefaulted
      if (s.timeZone - epw[:tz]).abs >= TIMEZONE_TOLERANCE_H
        problems += 1
        add('timezone-mismatch', epw[:city], model_tz: s.timeZone, epw_tz: epw[:tz])
      end
    end
    unless s.isElevationDefaulted
      add('elevation-differs', epw[:city], model_elev: s.elevation, epw_elev: epw[:elev]) if (s.elevation - epw[:elev]).abs > ELEVATION_TOLERANCE_M
    end
    add('location-ok', epw[:city], km: km, city: epw[:city], limit: LOCATION_TOLERANCE_KM) if problems.zero?
  end

  def check_design_days(model)
    days = model.getDesignDays.to_a
    if days.empty?
      real_hvac?(model) ? add('design-days-missing') : add('design-days-none')
      return
    end
    city = @epw ? @epw[:city].to_s.split(/[\s\-_,]+/).first.to_s.gsub(/[^[:alpha:]]/, '') : ''
    if city.length >= 3 && days.none? { |d| d.nameString.downcase.include?(city.downcase) }
      add('design-days-elsewhere', city, count: days.size, city: @epw[:city])
    else
      add('design-days-ok', '', count: days.size)
    end
  end

  def check_geometry(model)
    sc = model.simulationControl
    dist = sc.is_initialized ? sc.get.solarDistribution : 'FullExterior'
    interior = dist.include?('Interior')
    sd = opt(model.shadowCalculation)
    method = sd ? sd.shadingCalculationMethod.to_s : 'PolygonClipping'
    pixel = method == 'PixelCounting'
    strict = interior && !pixel
    nonconvex = []
    skipped = []
    checked = 0
    @zones.each do |z|
      next if zone_surfaces(z).empty?
      r = zone_convex?(z)
      if r.nil? then skipped << z
      else
        checked += 1
        nonconvex << z unless r
      end
    end
    nonconvex.each do |z|
      strict ? add('nonconvex-zone', z.nameString, distribution: dist) : add('nonconvex-zone-info', z.nameString, distribution: dist, method: method)
    end
    add('convexity-skipped', skipped.first(3).map(&:nameString).join(', '), count: skipped.size, limit: CONVEXITY_MAX_PLANES) unless skipped.empty?
    add('convexity-ok', '', count: checked) if nonconvex.empty? && checked > 0
    odd = model.getSurfaces.select { |f| !polygon_convex?(f.vertices.map { |v| [v.x, v.y, v.z] }) }
    add('nonconvex-surface', odd.first(3).map(&:nameString).join(', '), count: odd.size) unless odd.empty?
  end

  def check_ground(model)
    return unless @sunspace
    floors = zone_surfaces(@sunspace).select { |f| f.surfaceType == 'Floor' }
    name = @sunspace.nameString
    conditions = floors.map(&:outsideBoundaryCondition).uniq
    if conditions.include?('Ground')
      gt = model.siteGroundTemperatureBuildingSurface
      if gt.is_initialized
        g = gt.get
        t = %w[january february march april may june july august september october november december].map { |m| g.send("#{m}GroundTemperature") }
        add('ground-temperature-set', name, min: t.min.to_f, max: t.max.to_f)
      else
        add('ground-temperature-default', name)
      end
    end
    add('floor-adiabatic', name) if conditions.include?('Adiabatic')
    conditions.select { |c| c == 'Foundation' || c == 'GroundFCfactorMethod' || c.start_with?('GroundSlabPreprocessor') }.each do |c|
      add('ground-foundation', name, condition: c)
    end
  end

  def check_free_running(expect)
    return unless @sunspace
    reasons = conditioning_reasons(@sunspace)
    if reasons.empty?
      add('sunspace-free-running', @sunspace.nameString)
    elsif expect
      add('sunspace-conditioned', @sunspace.nameString, reasons: Text.new(reasons.join(', '), reasons.map { |x| REASONS_FA.fetch(x, x) }.join('، ')))
    end
  end

  def check_glazing(model)
    groups = Hash.new { |h, k| h[k] = [] }
    model.getSubSurfaces.each do |s|
      next unless FENESTRATION.include?(s.subSurfaceType)
      par = opt(s.surface)
      next unless par && par.outsideBoundaryCondition == 'Outdoors'
      c = opt(s.construction)
      next unless c
      groups[c.handle.to_s] << [s, c]
    end
    groups.each_value do |list|
      c = list.first[1]
      cons = opt(c.to_LayeredConstruction)
      next unless cons && cons.numLayers == 1
      simple = opt(cons.getLayer(0).to_SimpleGlazing)
      next unless simple
      u = simple.uFactor
      pattern = /polyethylene|poly[\s_-]?ethylene|\bPE\b|\bLDPE\b|film|ETFE|foil|plastic/i
      film = [cons.nameString, simple.nameString].any? { |n| n.match?(pattern) } || u > FILM_U_MIN
      add(film ? 'simple-glazing-ir' : 'simple-glazing-info', cons.nameString, u: u, count: list.size)
    end
  end

  def peak_ventilation_flow(v)
    area = v.openingArea.to_f
    cw = v.isOpeningEffectivenessAutocalculated ? AUTO_OPENING_EFFECTIVENESS : num(v.openingEffectiveness).to_f
    cd = v.isDischargeCoefficientforOpeningAutocalculated ? AUTO_DISCHARGE_COEFFICIENT : num(v.dischargeCoefficientforOpening).to_f
    dh = v.heightDifference.to_f
    qw = cw * area * REF_WIND
    qs = cd * area * Math.sqrt(2 * GRAVITY * dh * REF_DELTA / STACK_REFERENCE_K)
    Math.sqrt(qw * qw + qs * qs)
  end

  def design_flow_ach(o, zone, volume)
    case o.designFlowRateCalculationMethod
    when 'Flow/Zone' then num(o.designFlowRate).to_f * 3600.0 / volume
    when 'Flow/Area' then num(o.flowRateperZoneFloorArea).to_f * zone_floor_area(zone) * 3600.0 / volume
    when 'Flow/Person' then num(o.flowRateperPerson).to_f * zone.numberOfPeople * 3600.0 / volume
    when 'AirChanges/Hour' then num(o.airChangesperHour).to_f
    else 0.0
    end
  end

  def infiltration_flow(sp)
    objects = sp.spaceInfiltrationDesignFlowRates.to_a
    st = opt(sp.spaceType)
    objects += st.spaceInfiltrationDesignFlowRates.to_a if st
    objects.sum do |o|
      value = case o.designFlowRateCalculationMethod
              when 'Flow/Space' then num(o.designFlowRate)
              when 'Flow/Area' then num(o.flowperSpaceFloorArea).to_f * sp.floorArea
              when 'Flow/ExteriorArea' then num(o.flowperExteriorSurfaceArea).to_f * sp.exteriorArea
              when 'Flow/ExteriorWallArea' then num(o.flowperExteriorWallArea).to_f * sp.exteriorWallArea
              when 'AirChanges/Hour' then num(o.airChangesperHour).to_f * sp.volume / 3600.0
              end
      # EnergyPlus scales the design flow by A + B*|dT| + C*wind + D*wind^2
      factor = (num(o.constantTermCoefficient) || 1.0) +
               (num(o.temperatureTermCoefficient) || 0.0) * REF_DELTA +
               (num(o.velocityTermCoefficient) || 0.0) * REF_WIND +
               (num(o.velocitySquaredTermCoefficient) || 0.0) * REF_WIND**2
      value.to_f * factor
    end
  end

  # True when the zone has leakage-area or flow-coefficient infiltration, which infiltration_flow does not convert:
  # such a zone does have infiltration, so it must not be reported as having none.
  def other_infiltration?(zone)
    zone.spaces.any? do |sp|
      st = opt(sp.spaceType)
      [sp, st].compact.any? do |o|
        !o.spaceInfiltrationEffectiveLeakageAreas.empty? || !o.spaceInfiltrationFlowCoefficients.empty?
      end
    end
  end

  def check_airflow(model)
    unconverted = model.getSpaceInfiltrationEffectiveLeakageAreas.size + model.getSpaceInfiltrationFlowCoefficients.size
    summary = []
    problems = 0
    mixings = model.getZoneMixings.to_a
    @zones.each do |z|
      vol = zone_volume(z)
      next if vol < 0.1
      inf = z.spaces.sum { |sp| infiltration_flow(sp) } * 3600.0 / vol
      if inf > INFILTRATION_ACH_EXTREME
        problems += 1
        add('infiltration-ach-extreme', z.nameString, ach: inf, wind: REF_WIND, delta_k: REF_DELTA, limit: INFILTRATION_ACH_EXTREME)
      elsif inf > INFILTRATION_ACH_HIGH
        problems += 1
        add('infiltration-ach-high', z.nameString, ach: inf, wind: REF_WIND, delta_k: REF_DELTA)
      elsif inf <= 0 && @sunspace && z.handle.to_s == @sunspace.handle.to_s && !other_infiltration?(z)
        problems += 1
        add('infiltration-none', z.nameString, ach: 0.0, wind: REF_WIND, delta_k: REF_DELTA)
      end
      vent = 0.0
      z.equipment.each do |e|
        if (o = opt(e.to_ZoneVentilationDesignFlowRate))
          vent += design_flow_ach(o, z, vol)
        elsif (o = opt(e.to_ZoneVentilationWindandStackOpenArea))
          vent += peak_ventilation_flow(o) * 3600.0 / vol
        end
      end
      if vent > VENTILATION_ACH_EXTREME
        problems += 1
        add('ventilation-ach-extreme', z.nameString, ach: vent, wind: REF_WIND, delta_k: REF_DELTA, limit: VENTILATION_ACH_EXTREME)
      elsif vent > VENTILATION_ACH_HIGH
        problems += 1
        add('ventilation-ach-high', z.nameString, ach: vent, wind: REF_WIND, delta_k: REF_DELTA, limit: VENTILATION_ACH_HIGH)
      end
      mix = mixings.select { |m| (zz = opt(m.zone)) && zz.handle.to_s == z.handle.to_s }.sum { |m| design_flow_ach(m, z, vol) }
      if mix > MIXING_ACH_HIGH
        problems += 1
        add('mixing-ach-high', z.nameString, ach: mix, limit: MIXING_ACH_HIGH)
      end
      summary << "#{z.nameString} inf #{fmt(inf)} / vent #{fmt(vent)} / mix #{fmt(mix)}"
    end
    add('infiltration-unconverted', '', count: unconverted) if unconverted > 0
    add('airflow-ok', '', zones: summary.join('; ')) if problems.zero? && !summary.empty?
  end

  def toolkit_shading_controls(model)
    model.getShadingControls.select { |c| c.nameString.start_with?(SHADE_NAME) }
  end

  def check_toolkit_objects(model)
    bad = 0
    shaded = 0
    toolkit_shading_controls(model).each do |c|
      c.subSurfaces.each do |s|
        shaded += 1
        par = opt(s.surface)
        if !par || par.outsideBoundaryCondition != 'Outdoors'
          bad += 1
          add('shade-not-exterior', s.nameString)
        elsif !FIXED_GLAZING.include?(s.subSurfaceType)
          bad += 1
          add('shade-on-operable', s.nameString)
        end
      end
    end
    add('shade-ok', '', count: shaded) if shaded > 0 && bad.zero?
    model.getZoneVentilationWindandStackOpenAreas.select { |v| v.nameString.start_with?(VENT_PREFIX) }.each do |v|
      z = opt(v.thermalZone)
      windows = z ? exterior_fenestration(z).select { |s| VENT_GLAZING.include?(s.subSurfaceType) } : []
      area = v.openingArea.to_f
      window_area = windows.sum(&:grossArea)
      if windows.empty?
        add('vent-no-window', v.nameString, area: area)
      elsif area > window_area + 1e-6
        add('vent-area-too-large', v.nameString, area: area, window_area: window_area)
      else
        add('vent-ok', v.nameString, area: area, window_area: window_area)
      end
    end
    check_exchange(model)
    masses = model.getInternalMasss.select { |m| m.nameString.start_with?(MASS_PREFIX) }
    unless masses.empty?
      area = masses.sum { |m| m.surfaceArea.to_f * m.multiplier } rescue 0.0
      add('mass-summary', '', count: masses.size, area: area)
    end
  end

  def check_exchange(model)
    pairs = Hash.new { |h, k| h[k] = {} }
    model.getZoneMixings.select { |m| m.nameString.start_with?(EXCHANGE_PREFIX) }.each do |m|
      n = m.nameString
      if n.end_with?(WARM_SUFFIX) then pairs[n.delete_suffix(WARM_SUFFIX)][:warm] = m
      elsif n.end_with?(COOL_SUFFIX) then pairs[n.delete_suffix(COOL_SUFFIX)][:cool] = m
      else pairs[n][:other] = m
      end
    end
    pairs.each do |label, p|
      unless p[:warm] && p[:cool]
        add('exchange-one-way', label)
        next
      end
      room = opt(p[:warm].zone)
      sun = opt(p[:warm].sourceZone)
      if room && sun && adjacent_zones(sun).key?(room.handle.to_s)
        add('exchange-ok', label)
      else
        add('exchange-not-adjacent', [sun, room].compact.map(&:nameString).join(' / '))
      end
    end
  end

  # Arguments of one measure step as a plain hash.
  def variant_value(v)
    case v.variantType.valueName
    when 'String' then v.valueAsString
    when 'Boolean' then v.valueAsBoolean
    when 'Double' then v.valueAsDouble
    when 'Integer' then v.valueAsInteger
    end
  rescue StandardError
    nil
  end

  def step_arguments(step)
    h = {}
    step.arguments.each { |k, v| h[k.to_s] = variant_value(v) }
    h
  rescue StandardError
    {}
  end

  def truthy?(v)
    v == true || v.to_s.strip.casecmp('true').zero?
  end

  def check_workflow(model, runner)
    steps = runner.workflow.workflowSteps.map { |s| opt(s.to_MeasureStep) }.compact
    checked = []
    problems = 0
    steps.each do |step|
      dir = File.basename(step.measureDirName.to_s).downcase
      a = step_arguments(step)
      next if truthy?(a['__SKIP__']) # the workflow skips this step, so its arguments do not matter
      case dir
      when 'persian_sunspace_retrofit'
        checked << dir
        problems += check_retrofit_args(model, dir, a)
      when 'greenhouse_window_control'
        checked << dir
        problems += check_window_args(model, a)
      when 'greenhouse_performance_report'
        checked << dir
        %w[focus_zone room_zone].each do |key|
          v = a[key].to_s.strip
          next if v.empty? || %w[auto none].include?(v.downcase)
          next if find_zone(v)
          problems += 1
          add('arg-report-zone-missing', v, measure: dir, argument: key)
        end
      end
    end
    add('args-ok', '', measures: checked.uniq.join(', ')) if problems.zero? && !checked.empty?
  end

  def check_retrofit_args(model, dir, a)
    name = a['sunspace_zone'].to_s.strip
    zone = find_zone(name)
    unless zone
      add('arg-zone-missing', name, measure: dir, argument: 'sunspace_zone')
      return 1
    end
    problems = 0
    if truthy?(a['seasonal_shade']) && exterior_fenestration(zone).none? { |s| FIXED_GLAZING.include?(s.subSurfaceType) }
      problems += 1
      add('arg-no-fixed-glass', zone.nameString)
    end
    if truthy?(a['winter_exchange'])
      named = a['exchange_zone'].to_s.strip
      adjacent = adjacent_zones(zone)
      if named.empty?
        unless adjacent.values.any? { |z| !conditioning_reasons(z).empty? }
          problems += 1
          add('arg-exchange-zone', zone.nameString, detail: Text.new('exchange_zone is blank and no conditioned zone shares a wall with the greenhouse',
                                                                     'exchange_zone خالی است و هیچ زونِ دارای کنترل دما با گلخانه دیوار مشترک ندارد'))
        end
      else
        other = find_zone(named)
        if other.nil? || other.handle.to_s == zone.handle.to_s
          problems += 1
          detail = other ? Text.new('exchange_zone is the greenhouse itself', 'exchange_zone خودِ گلخانه است') :
                           Text.new("exchange_zone '#{named}' does not exist", "زون '#{named}' که در exchange_zone آمده وجود ندارد")
          add('arg-exchange-zone', zone.nameString, detail: detail)
        elsif !adjacent.key?(other.handle.to_s)
          problems += 1
          add('arg-exchange-not-adjacent', other.nameString, sunspace: zone.nameString)
        end
      end
    end
    problems
  end

  def check_window_args(model, a)
    name = a['window'].to_s.strip
    window = model.getSubSurfaces.find { |s| s.nameString == name }
    if window.nil? && name.start_with?(VENT_ZONE_CHOICE)
      zone = find_zone(name.delete_prefix(VENT_ZONE_CHOICE))
      return 0 if zone && exterior_fenestration(zone).any? { |s| VENT_GLAZING.include?(s.subSurfaceType) }
      add(zone ? 'arg-window-not-operable' : 'arg-window-missing', name)
      return 1
    end
    unless window
      add('arg-window-missing', name)
      return 1
    end
    par = opt(window.surface)
    sp = opt(window.space)
    ok = VENT_GLAZING.include?(window.subSurfaceType) && par && par.outsideBoundaryCondition == 'Outdoors' && sp && opt(sp.thermalZone)
    return 0 if ok
    add('arg-window-not-operable', name)
    1
  end

  def ptk_objects(model)
    {
      sensors: model.getEnergyManagementSystemSensors,
      actuators: model.getEnergyManagementSystemActuators,
      programs: model.getEnergyManagementSystemPrograms,
      managers: model.getEnergyManagementSystemProgramCallingManagers,
      globals: model.getEnergyManagementSystemGlobalVariables
    }.transform_values { |list| list.select { |o| o.nameString.start_with?('PTK_') } }
  end

  def component_of(actuator)
    opt(actuator.actuatedComponent)
  rescue StandardError
    nil
  end

  def window_zone_name(sub)
    space = opt(sub.space)
    zone = space && opt(space.thermalZone)
    zone && zone.nameString
  end

  def manager_ok?(mgr, point, program_name)
    return false unless mgr && mgr.callingPoint == point
    mgr.respond_to?(:programs) ? mgr.programs.any? { |p| p.nameString == program_name } : true
  end

  def check_ems(model)
    ems = ptk_objects(model)
    all = ems.values.flatten
    return if all.empty?
    flagged = false
    zone_names = @zones.map { |z| z.nameString.downcase }
    ems[:sensors].each do |s|
      next if zone_names.include?(s.keyName.to_s.strip.downcase)
      flagged = true
      add('ems-sensor-key', s.nameString, key: s.keyName.to_s)
    end
    named = lambda do |kind, n|
      ems[kind].find { |o| o.nameString == n }
    end
    # Every automatic shade is a group PTK_AutoShade_<zone>_*; the fixed PTK_AutoShade_* names are an
    # earlier version's single group. Each group must be complete on its own.
    auto = all.select { |o| o.nameString.start_with?('PTK_AutoShade') }
    unless auto.empty?
      shaded = toolkit_shading_controls(model).flat_map { |c| c.subSurfaces.to_a }
      shaded_handles = shaded.map { |s| s.handle.to_s }
      auto_actuators = ems[:actuators].select { |o| o.nameString.start_with?('PTK_AutoShade') && o.nameString.match?(/_Window\d+\z/) }
      auto_groups = auto.group_by { |o| (m = /\A(.+?)_(Tsun|Troom|State|Hold|Program|Init|Manager|InitManager|Window\d+)\z/.match(o.nameString)) ? m[1] : o.nameString }
      actuated = [] # handles of the windows an automatic shade actuator drives
      missing = []
      auto_groups.each do |g, objs|
        gm = []
        acts = objs & auto_actuators
        subs = acts.map { |a| (comp = component_of(a)) && opt(comp.to_SubSurface) }
        actuated.concat(subs.compact.map { |s| s.handle.to_s })
        stray = subs.count { |sub| !(sub && shaded_handles.include?(sub.handle.to_s)) }
        gm << Text.new("#{stray} actuator(s) not on a toolkit shaded window", "#{stray} عملگر (actuator) روی پنجرهٔ سایه‌دار Greenhouse Lab نیست") unless stray.zero?
        gm << Text.new('actuators (none found)', 'عملگرها (actuator): هیچ‌کدام پیدا نشد') if acts.empty?
        # Each group drives the toolkit-shaded windows of the zone its sunspace sensor reads, and no others.
        tsun = named.call(:sensors, "#{g}_Tsun")
        if tsun
          key = tsun.keyName.to_s.strip.downcase
          zone_windows = shaded.count { |s| (zn = window_zone_name(s)) && zn.downcase == key }
          if !acts.empty? && acts.size != zone_windows
            gm << Text.new("actuators (#{acts.size} found, #{zone_windows} shaded windows in zone #{tsun.keyName})",
                           "عملگرها (actuator): #{acts.size} پیدا شد، ولی زون #{tsun.keyName} #{zone_windows} پنجرهٔ سایه‌دار دارد")
          end
        else
          gm << "#{g}_Tsun"
        end
        gm << "#{g}_Program" unless named.call(:programs, "#{g}_Program")
        gm << "#{g}_Init" unless named.call(:programs, "#{g}_Init")
        gm << "#{g}_Manager (BeginZoneTimestepBeforeInitHeatBalance)" unless manager_ok?(named.call(:managers, "#{g}_Manager"), 'BeginZoneTimestepBeforeInitHeatBalance', "#{g}_Program")
        gm << "#{g}_InitManager (BeginNewEnvironment)" unless manager_ok?(named.call(:managers, "#{g}_InitManager"), 'BeginNewEnvironment', "#{g}_Init")
        %w[State Hold].each { |v| gm << "#{g}_#{v}" unless named.call(:globals, "#{g}_#{v}") }
        missing.concat(gm)
      end
      unless missing.empty?
        flagged = true
        add('ems-autoshade-incomplete', 'PTK_AutoShade', missing: join_text(missing))
      end
      # Only the controls EMS drives must be OnIfScheduleAllows; a temperature-controlled shade in
      # another zone is OnIfHighZoneAirTemperature on purpose.
      toolkit_shading_controls(model).each do |c|
        next unless c.subSurfaces.any? { |s| actuated.include?(s.handle.to_s) }
        next if c.shadingControlType == 'OnIfScheduleAllows'
        flagged = true
        add('ems-autoshade-control-type', c.nameString, type: c.shadingControlType)
      end
    end
    # vent guard: one group PTK_VentGuard_<zone>_* per zone (PTK_VentGuard_* is an earlier version's single group)
    guard_objects = all.select { |o| o.nameString.start_with?('PTK_VentGuard') }
    unless guard_objects.empty?
      missing = []
      vent_schedules = model.getZoneVentilationWindandStackOpenAreas.select { |v| v.nameString.start_with?(VENT_PREFIX) }
                            .map { |v| opt(v.minimumIndoorTemperatureSchedule) }.compact.map { |s| s.handle.to_s }
      guard_groups = guard_objects.group_by { |o| (m = /\A(.+?)_(Tsun|Troom|MinIndoor|Program|Manager)\z/.match(o.nameString)) ? m[1] : o.nameString }
      guard_groups.each_key do |g|
        act = named.call(:actuators, "#{g}_MinIndoor")
        comp = act && component_of(act)
        missing << Text.new("#{g}_MinIndoor (acting on the vent minimum indoor temperature schedule)", "#{g}_MinIndoor (روی برنامهٔ کمینهٔ دمای داخل دریچه)") unless comp && vent_schedules.include?(comp.handle.to_s)
        missing << "#{g}_Program" unless named.call(:programs, "#{g}_Program")
        missing << "#{g}_Manager (BeginZoneTimestepBeforeInitHeatBalance)" unless manager_ok?(named.call(:managers, "#{g}_Manager"), 'BeginZoneTimestepBeforeInitHeatBalance', "#{g}_Program")
      end
      unless missing.empty?
        flagged = true
        add('ems-ventguard-incomplete', 'PTK_VentGuard', missing: join_text(missing))
      end
    end
    # groups with no program at all
    groups = all.group_by { |o| o.nameString.split('_')[0, 2].join('_') }
    groups.each do |g, objs|
      next if ems[:programs].any? { |p| p.nameString.start_with?(g + '_') || p.nameString == g }
      flagged = true
      add('ems-orphans', g, count: objs.size)
    end
    add('ems-ok', '', count: all.size, groups: groups.keys.join(', ')) unless flagged
  end

  # ------------------------------------------------------------------ report files
  def table_html(findings, lang, ui)
    rows = findings.map do |f|
      t = f[lang]
      details = f['details'].map { |k, v| "#{k}: #{fmt(v)}" }.join('; ')
      cells = [ui[:sev][f['severity']], f['id'], f['object'], t['title'], t['explain'], t['fix'], details]
      "<tr class=\"#{f['severity']}\">" + cells.map { |c| "<td>#{CGI.escapeHTML(c.to_s)}</td>" }.join + '</tr>'
    end
    head = ui[:cols].map { |c| "<th>#{CGI.escapeHTML(c)}</th>" }.join
    "<table><thead><tr>#{head}</tr></thead><tbody>#{rows.join}</tbody></table>"
  end

  def section_html(doc, lang, ui)
    c = doc['counts']
    summary = "#{ui[:model]}: #{doc['model'].to_s.empty? ? '-' : doc['model']}. #{ui[:zone]}: #{doc['sunspace_zone'].to_s.empty? ? '-' : doc['sunspace_zone']}. " \
              "#{ui[:counts]}: #{render(ui[:final], error: c['error'], warning: c['warning'], info: c['info'])}"
    "<h2>#{CGI.escapeHTML(ui[:heading])}</h2><p>#{CGI.escapeHTML(summary)}</p>" + table_html(doc['findings'], lang, ui)
  end

  def report_html(doc)
    css = 'body{font-family:Segoe UI,Tahoma,Arial,sans-serif;margin:1.5em;color:#222}' \
          'table{border-collapse:collapse;width:100%;margin-bottom:2em}th,td{border:1px solid #ccc;padding:4px 8px;vertical-align:top;font-size:90%}' \
          'th{background:#eee}tr.error td{background:#fde2e2}tr.warning td{background:#fff3cd}tr.info td{background:#f4faf4}'
    en = UI['en'].merge(heading: TITLE)
    <<~HTML
      <!DOCTYPE html>
      <html xmlns="http://www.w3.org/1999/xhtml" lang="en">
      <head>
      <meta charset="utf-8" />
      <title>#{TITLE}</title>
      <style type="text/css">#{css}</style>
      </head>
      <body>
      <div dir="ltr" lang="en">#{section_html(doc, 'en', en)}</div>
      <div dir="rtl" lang="fa">#{section_html(doc, 'fa', UI['fa'])}</div>
      </body>
      </html>
    HTML
  end

  def write_reports(doc, runner)
    File.write(File.join(Dir.pwd, 'doctor.json'), JSON.pretty_generate(doc), mode: 'w', encoding: 'UTF-8')
    File.write(File.join(Dir.pwd, 'report.html'), report_html(doc), mode: 'w', encoding: 'UTF-8')
  rescue StandardError => e
    runner.registerWarning("Doctor reports could not be written: #{e.message}")
  end

  # ------------------------------------------------------------------ run
  def run(model, runner, args)
    super(model, runner, args)
    return false unless runner.validateUserArguments(arguments(model), args)
    requested = runner.getStringArgumentValue('check_zone', args).to_s.strip
    requested = 'auto' if requested.empty? || requested.casecmp('auto').zero?
    expect = runner.getBoolArgumentValue('expect_free_running', args)
    stop = runner.getBoolArgumentValue('stop_on_errors', args)
    lang = runner.getStringArgumentValue('message_language', args) == 'Persian' ? 'fa' : 'en'
    ui = UI[lang]

    @findings = []
    @epw = nil
    @zones = model.getThermalZones.to_a
    @sunspace = nil
    @runner = runner
    runner.registerInitialCondition(ui[:initial])

    guard('weather') { check_weather(model, runner) }
    guard('design days') { check_design_days(model) }
    guard('geometry') { check_geometry(model) }
    guard('greenhouse zone') do
      pick = choose_sunspace(model, requested)
      if pick
        @sunspace = pick[0]
        add('sunspace-selected', @sunspace.nameString, ratio: pick[1])
      else
        add('sunspace-none')
      end
    end
    guard('ground') { check_ground(model) }
    guard('free running') { check_free_running(expect) }
    guard('glazing') { check_glazing(model) }
    guard('air change rates') { check_airflow(model) }
    guard('toolkit objects') { check_toolkit_objects(model) }
    guard('workflow arguments') { check_workflow(model, runner) }
    guard('EMS') { check_ems(model) }

    findings = @findings.each_with_index.sort_by { |f, i| [SEVERITIES.index(f['severity']), i] }.map(&:first)
    counts = SEVERITIES.each_with_object({}) { |s, h| h[s] = findings.count { |f| f['severity'] == s } }
    building = model.building
    doc = { 'tool' => 'greenhouse_doctor', 'version' => VERSION,
            'model' => building.is_initialized ? building.get.nameString : '',
            'sunspace_zone' => @sunspace ? @sunspace.nameString : '',
            'counts' => counts, 'findings' => findings }
    write_reports(doc, runner)

    findings.each do |f|
      t = f[lang]
      msg = "[#{f['id']}] #{t['title']}. #{t['explain']} #{lang == 'fa' ? 'راه‌حل' : 'Fix'}: #{t['fix']}"
      case f['severity']
      when 'info' then runner.registerInfo(msg)
      when 'warning' then runner.registerWarning(msg)
      else stop ? runner.registerError(msg) : runner.registerWarning("ERROR: #{msg}")
      end
    end
    runner.registerValue('doctor_errors', counts['error'])
    runner.registerValue('doctor_warnings', counts['warning'])
    runner.registerValue('doctor_info', counts['info'])
    runner.registerFinalCondition(render(ui[:final], error: counts['error'], warning: counts['warning'], info: counts['info']))
    !(stop && counts['error'] > 0)
  end
end
GreenhouseDoctor.new.registerWithApplication
