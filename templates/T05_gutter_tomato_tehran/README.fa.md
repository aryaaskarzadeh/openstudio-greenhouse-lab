# T05 · گلخانهٔ چنددهانهٔ گوجه‌فرنگی، ۴ دهانه

چهار دهانهٔ گوتیک ۸٫۲ در ۳۶٫۶ متر با پوشش دولایهٔ پلی‌اتیلن که با دمای مناسب گوجه‌فرنگی گرم می‌شود؛ هر دهانه یک زون محدب جداست و با مرز هوایی به بقیه وصل است. نشان می‌دهد سقف چنددهانه چطور برای توزیع تابش خورشید معتبر می‌ماند.

![پیش‌نمایش](preview.svg)

| مورد | مقدار |
| --- | --- |
| برای | گلخانه‌داران تجاری، پژوهشگران و دانشجویان |
| فرم | قوس گوتیک |
| ابعاد | ۴ دهانهٔ ۸٫۲ × ۳۶٫۶ متر، ارتفاع ناودان ۳٫۰۵ و تیزه ۵٫۱ متر |
| پوشش | فیلم پلی‌اتیلن دولایهٔ بادشده |
| محصول | گوجه‌فرنگی (گرمایش روز ۲۳٫۹ و شب ۱۶٫۷ درجه) |
| نشت هوا | فیلم پلاستیکی دولایهٔ نو (۱٫۱۲ ACH) |
| دریچه | ۳۷٫۹ متر مربع بازشوی آزاد در هر زون (۱۳ درصد کف آن؛ EP406 برای هر ردیف دریچه ۱۵ تا ۲۰ درصد می‌خواهد) |
| اقلیم | تهران، ایران |
| مژرها | Greenhouse Preset، Summer Window، Performance Report |
| کف | خاک روی زمین Kiva |
| گرمایش | گرمایش ایدئال بدون سرمایش؛ دریچه‌ها خنک می‌کنند |

## نتایج اصلی

شبیه‌سازی سالانه با آب‌وهوای TMYx تهران، ایران، اپن‌استودیو ۳٫۱۱٫۰ (انرژی‌پلاس ۲۵٫۲٫۰).

| نتیجه | مقدار |
| --- | --- |
| بیشینهٔ دمای هوای گلخانه | ۴۹٫۵ °C |
| کمینهٔ دمای هوای گلخانه | ۱۶٫۷ °C |
| ساعت‌های بالای ۳۵ درجه | ۱٬۴۳۸ h |
| ساعت‌های زیر ۵ درجه | ۰ h |
| گرمایش به ازای مساحت کف | ۱۰۲٫۱ kWh/m² |
| گرمایش کل گلخانه | ۱۲۲٬۶۱۹ kWh |
| نفوذ هوا، میانگین | ۱٫۱۶ ACH |
| تهویهٔ پنجره، میانگین | ۸٫۶۳ ACH |
| تهویهٔ پنجره، میانهٔ ساعت‌های باز | ۱۱٫۳ ACH |
| تهویهٔ پنجره، صدک ۹۵ ساعت‌های باز | ۴۷٫۶ ACH |
| تهویهٔ پنجره، بیشینهٔ ساعتی (باد شدید) | ۱۱۶٫۳ ACH |

انرژی‌پلاس برای پوشش U برابر ۳٫۱۳ وات بر متر مربع کلوین، SHGC برابر ۰٫۷۸ و عبور نور ۰٫۷۷ محاسبه می‌کند.

## فرض‌های مدل

- مقادیر و منبع هر عدد در `template.json` (فهرست choices، به انگلیسی) آمده است.
- مدل نشده: تعرق گیاه (گرمای نهان)، پس بیشینه‌های تابستان مربوط به گلخانهٔ خالی یا گیاه جوان است؛ و سرمایش تبخیری (پد و فن یا مه‌پاش).

## باز کردن و اجرا

۱. فایل آب‌وهوا [IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/TE_Tehran/IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.zip) را (ZIP از climate.onebuilding.org) دانلود و از حالت فشرده خارج کنید.
۲. در OpenStudio Application نسخهٔ ۱٫۱۰ یا بالاتر، فایل `T05_gutter_tomato_tehran.osm` را باز کنید. در زبانهٔ Site فایل آب‌وهوا را انتخاب کنید. مژرها با ورودی‌هایشان از پیش در گردش کار (زبانهٔ Measures) هستند.
۳. اجرا کنید. گزارش عملکرد گلخانه در بخش Results باز می‌شود.

یا در خط فرمان، پس از کپی فایل EPW در پوشهٔ `T05_gutter_tomato_tehran/files/`:

```sh
openstudio run -w T05_gutter_tomato_tehran/workflow.osw
```

## منابع

- [Frantz et al. (2010) Virtual Grower, HortTechnology 20(4)](https://ars.usda.gov/ARSUserFiles/50820500/GPRG/2010PublicationsandSummaries/VirtualGrowerSoftware%5BArticle%5D.pdf)
- [UMass Extension: Selecting and building a commercial greenhouse](https://www.umass.edu/agriculture-food-environment/greenhouse-floriculture/fact-sheets/selecting-building-commercial-greenhouse)
- [Oklahoma State HLA-6705: Hobby greenhouses](https://pods.okstate.edu/fact-sheets/HLA-6705pod2013.pdf)
- مقادیر پوشش، محصول، پرده، نفوذ هوا و مصالح: پوشهٔ `templates/data/` در مخزن، هر کدام با منبعش.

ساخته‌شده با [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/fa/docs/templates)، با مجوز MIT.
