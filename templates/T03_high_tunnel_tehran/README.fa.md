# T03 · تونل بلند بدون گرمایش (کوانست)

تونلی ۹ متری با قوس گرد و پوشش تک‌لایهٔ پلی‌اتیلن، با کناره‌های بالارونده و بدون گرمایش، برای افزایش فصل کشت سبزی‌های برگی. پلی‌اتیلن تک‌لایه تابش گرمایی را عبور می‌دهد، پس در شب‌های صاف داخل تونل گاهی از بیرون سردتر می‌شود.

![پیش‌نمایش](preview.svg)

| مورد | مقدار |
| --- | --- |
| برای | گلخانه‌داران تجاری، پژوهشگران و دانشجویان |
| فرم | کوانست (قوس گرد) |
| ابعاد | ۹٫۰ × ۲۹٫۳ متر، ارتفاع ناودان ۱٫۲۲ و تیزه ۳٫۲۵ متر |
| پوشش | فیلم پلی‌اتیلن تک‌لایه ۰٫۱۵ میلی‌متری |
| محصول | سبزی‌های برگی فصل سرد (اسفناج، چغندر برگی) (گرمایش روز ۱۰٫۰ و شب ۷٫۲ درجه) |
| نشت هوا | فیلم پلاستیکی دولایهٔ نو (۱٫۱۲ ACH) |
| دریچه | ۳۲٫۱ متر مربع بازشوی آزاد در هر زون (۱۲ درصد کف آن؛ EP406 برای هر ردیف دریچه ۱۵ تا ۲۰ درصد می‌خواهد) |
| اقلیم | تهران، ایران |
| مژرها | Greenhouse Preset، Summer Window، Performance Report |
| کف | خاک روی زمین Kiva |
| گرمایش | ندارد (بدون گرمایش و سرمایش) |

## نتایج اصلی

شبیه‌سازی سالانه با آب‌وهوای TMYx تهران، ایران، اپن‌استودیو ۳٫۱۱٫۰ (انرژی‌پلاس ۲۵٫۲٫۰).

| نتیجه | مقدار |
| --- | --- |
| بیشینهٔ دمای هوای گلخانه | ۴۴٫۰ °C |
| کمینهٔ دمای هوای گلخانه | -۵٫۷ °C |
| ساعت‌های بالای ۳۵ درجه | ۷۶۰ h |
| ساعت‌های زیر ۵ درجه | ۱٬۲۳۲ h |
| گرمایش به ازای مساحت کف | ۰٫۰ kWh/m² |
| گرمایش کل گلخانه | ۰ kWh |
| نفوذ هوا، میانگین | ۱٫۱۳ ACH |
| تهویهٔ پنجره، میانگین | ۱۷٫۴ ACH |
| تهویهٔ پنجره، میانهٔ ساعت‌های باز | ۲۹٫۵ ACH |
| تهویهٔ پنجره، صدک ۹۵ ساعت‌های باز | ۱۳۹٫۹ ACH |
| تهویهٔ پنجره، بیشینهٔ ساعتی (باد شدید) | ۲۷۸٫۹ ACH |

انرژی‌پلاس برای پوشش U برابر ۶٫۳۵ وات بر متر مربع کلوین، SHGC برابر ۰٫۸۷ و عبور نور ۰٫۸۷ محاسبه می‌کند.

## فرض‌های مدل

- مقادیر و منبع هر عدد در `template.json` (فهرست choices، به انگلیسی) آمده است.
- مدل نشده: تعرق گیاه (گرمای نهان)، پس بیشینه‌های تابستان مربوط به گلخانهٔ خالی یا گیاه جوان است؛ و سرمایش تبخیری (پد و فن یا مه‌پاش).

## باز کردن و اجرا

۱. فایل آب‌وهوا [IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.epw](https://climate.onebuilding.org/WMO_Region_2_Asia/IRN_Iran/TE_Tehran/IRN_TE_Tehran-Mehrabad.Intl.AP.407540_TMYx.2011-2025.zip) را (ZIP از climate.onebuilding.org) دانلود و از حالت فشرده خارج کنید.
۲. در OpenStudio Application نسخهٔ ۱٫۱۰ یا بالاتر، فایل `T03_high_tunnel_tehran.osm` را باز کنید. در زبانهٔ Site فایل آب‌وهوا را انتخاب کنید. مژرها با ورودی‌هایشان از پیش در گردش کار (زبانهٔ Measures) هستند.
۳. اجرا کنید. گزارش عملکرد گلخانه در بخش Results باز می‌شود.

یا در خط فرمان، پس از کپی فایل EPW در پوشهٔ `T03_high_tunnel_tehran/files/`:

```sh
openstudio run -w T03_high_tunnel_tehran/workflow.osw
```

## منابع

- [von Elsner et al. (2000) Review of structural and functional characteristics of greenhouses in European Union countries, part II](https://www.ceac.arizona.edu/sites/default/files/REVIEW%20PART%202.pdf)
- [Cornell High Tunnels: Structures](https://blogs.cornell.edu/hightunnels/structures)
- [University of Kentucky CCD-SP-01: Greenhouse structures](https://ccd.uky.edu/sites/default/files/2025-09/updated_ccd-sp-01_greenhouse-structures.pdf)
- [Farm Energy (extension.org): Natural ventilation in high tunnels](https://farm-energy.extension.org/natural-ventilation-in-high-tunnels/)
- مقادیر پوشش، محصول، پرده، نفوذ هوا و مصالح: پوشهٔ `templates/data/` در مخزن، هر کدام با منبعش.

ساخته‌شده با [Greenhouse Lab](https://openstudio-greenhouse-lab.vercel.app/fa/docs/templates)، با مجوز MIT.
