"""Narration of the two films, in English and Persian.

Each line has `sub` (the subtitle, as written) and optionally `say` (the text
sent to the voice, when it should be read differently: web addresses,
"Ctrl+S", "Studio 01"). `python video/narration.py <work-dir>` voices every
line with ElevenLabs into <work-dir>/voice/<film>-<lang>-<id>.mp3, skipping
lines already voiced with the same text.
"""

import hashlib
import json
import pathlib
import sys

VOICES = {"en": "Xb7hH8MSUJpSbSDYk0k2", "fa": "C2wYIMnQQbFDm3qaosBN"}  # Alice; haftkhan-amitis
MODEL = "eleven_v4"

GETTING_STARTED = {
    "intro": {
        "en": {"sub": "From installing to your first greenhouse report, step by step."},
        "fa": {"sub": "از نصب تا اولین گزارش گلخانه را قدم‌به‌قدم با هم انجام می‌دهیم."},
    },
    "install": {
        "en": {"sub": "First, close OpenStudio. Open a terminal and run this one command. It finds OpenStudio, copies the six Greenhouse Lab measures into your library and checks them. Six of six verified means you are ready."},
        "fa": {"sub": "اول OpenStudio را ببندید. یک ترمینال باز کنید و همین یک دستور را اجرا کنید. نصب‌کننده OpenStudio را پیدا می‌کند، شش مژر Greenhouse Lab را در کتابخانهٔ شما کپی می‌کند و بررسی‌شان می‌کند. پیام شش از شش یعنی همه‌چیز آماده است."},
    },
    "open": {
        "en": {"sub": "Now open OpenStudio Application. Choose File, then Open, and pick the practice model, Studio 01.", "say": "Now open OpenStudio Application. Choose File, then Open, and pick the practice model, Studio zero one."},
        "fa": {"sub": "حالا OpenStudio Application را باز کنید. از منوی File گزینهٔ Open را بزنید و مدل تمرینی استودیو ۰۱ را انتخاب کنید.", "say": "حالا OpenStudio Application را باز کنید. از منوی File گزینهٔ Open را بزنید و مدل تمرینی استودیو صفر یک را انتخاب کنید."},
    },
    "weather": {
        "en": {"sub": "In the Site tab, click Set Weather File and choose the weather file for your city. Its name and location appear."},
        "fa": {"sub": "در تب Site روی Set Weather File بزنید و فایل اقلیم شهرتان را انتخاب کنید. نام و موقعیت شهر نمایش داده می‌شود."},
    },
    "library": {
        "en": {"sub": "Open the Measures tab. On the right is the Library, and your Greenhouse Lab measures are in it, marked My. Drag the divider to read their names."},
        "fa": {"sub": "تب Measures را باز کنید. سمت راست کتابخانه است و مژرهای Greenhouse Lab با برچسب My در آن هستند. جداکننده را بکشید تا نامشان کامل دیده شود."},
    },
    "report": {
        "en": {"sub": "Drag Performance Report into Reporting Measures."},
        "fa": {"sub": "مژر گزارش عملکرد را به ردیف Reporting Measures بکشید."},
    },
    "report-inputs": {
        "en": {"sub": "Click it. On the right, type Sunspace as the greenhouse zone, and Studio as the room."},
        "fa": {"sub": "روی آن کلیک کنید. در سمت راست، زون گلخانه را Sunspace و اتاق را Studio بنویسید."},
    },
    "mass": {
        "en": {"sub": "Next, drag Thermal Mass and Shade into OpenStudio Measures. Choose the Sunspace zone and two water barrels."},
        "fa": {"sub": "حالا مژر جرم حرارتی و سایه‌بان را به ردیف OpenStudio Measures بکشید. زون Sunspace و دو بشکهٔ آب را انتخاب کنید."},
    },
    "vent": {
        "en": {"sub": "Then add Summer Window. Pick East Vent and a free area of 0.25.", "say": "Then add Summer Window. Pick East Vent and a free area of zero point two five."},
        "fa": {"sub": "بعد مژر پنجرهٔ تابستانی را اضافه کنید. East Vent را انتخاب کنید و سطح آزاد را ۰٫۲۵ بگذارید.", "say": "بعد مژر پنجرهٔ تابستانی را اضافه کنید. East Vent را انتخاب کنید و سطح آزاد را صفر و بیست‌وپنج صدم بگذارید."},
    },
    "run": {
        "en": {"sub": "Save with Ctrl+S. Open Run Simulation and click Run. A whole year takes only a few seconds here.", "say": "Save with Control S. Open Run Simulation and click Run. A whole year takes only a few seconds here."},
        "fa": {"sub": "با Ctrl+S ذخیره کنید، تب Run Simulation را باز کنید و Run را بزنید. اجرای یک سال کامل این‌جا فقط چند ثانیه طول می‌کشد.", "say": "با کنترل و اس ذخیره کنید، تب Run Simulation را باز کنید و Run را بزنید. اجرای یک سال کامل این‌جا فقط چند ثانیه طول می‌کشد."},
    },
    "results": {
        "en": {"sub": "Open Results Summary and choose the Greenhouse Lab report. The summary names the main risk, and each card says what to try next."},
        "fa": {"sub": "تب Results Summary را باز کنید و گزارش Greenhouse Lab را انتخاب کنید. جمع‌بندی، خطر اصلی را می‌گوید و هر کارت می‌گوید قدم بعدی چیست."},
    },
    "chart": {
        "en": {"sub": "Open the hourly chart and click any hour to see what happened then. And with one click, the report speaks Persian."},
        "fa": {"sub": "نمودار ساعتی را باز کنید و روی هر ساعتی کلیک کنید تا ببینید آن ساعت چه گذشت. با یک کلیک هم گزارش فارسی می‌شود."},
    },
    "end": {
        "en": {"sub": "That's it. The full tutorial is at greenhouselab.dev.", "say": "That's it. The full tutorial is at greenhouse lab dot dev."},
        "fa": {"sub": "همین! آموزش کامل در سایت greenhouselab.dev است.", "say": "همین! آموزش کامل در سایت گرین‌هاوس لب دات دِو است."},
    },
}

WHAT_YOU_GET = {
    "title": {
        "en": {"sub": "Greenhouse Lab is free and open source, and it works inside OpenStudio Application."},
        "fa": {"sub": "Greenhouse Lab رایگان و متن‌باز است و داخل OpenStudio Application کار می‌کند."},
    },
    "measures": {
        "en": {"sub": "You get six measures. Two build or set up a greenhouse, two test thermal mass, shade and a summer vent, one checks your model before a run, and one writes the report."},
        "fa": {"sub": "شش مژر می‌گیرید. دو مژر گلخانه را می‌سازند یا تنظیم می‌کنند، دو مژر جرم حرارتی، سایه‌بان و دریچهٔ تابستانی را آزمایش می‌کنند، یکی مدل را پیش از اجرا بررسی می‌کند و یکی گزارش می‌نویسد."},
    },
    "report": {
        "en": {"sub": "The report does not just show a peak. It explains it, hour by hour, in English or Persian."},
        "fa": {"sub": "گزارش فقط اوج دما را نشان نمی‌دهد؛ ساعت‌به‌ساعت علتش را توضیح می‌دهد، به فارسی یا انگلیسی."},
    },
    "chart": {
        "en": {"sub": "Pick any hour to see the readings and settings behind it."},
        "fa": {"sub": "هر ساعتی را انتخاب کنید تا داده‌ها و تنظیمات پشت آن را ببینید."},
    },
    "templates": {
        "en": {"sub": "Start from Studio 01 or from eleven ready greenhouse models, with their measures already set up.", "say": "Start from Studio zero one, or from eleven ready greenhouse models, with their measures already set up."},
        "fa": {"sub": "از مدل تمرینی استودیو ۰۱ یا یازده مدل آمادهٔ گلخانه شروع کنید که مژرهایشان از قبل تنظیم شده است.", "say": "از مدل تمرینی استودیو صفر یک یا یازده مدل آمادهٔ گلخانه شروع کنید که مژرهایشان از قبل تنظیم شده است."},
    },
    "app": {
        "en": {"sub": "An optional desktop app walks you through a study and compares up to six designs."},
        "fa": {"sub": "یک برنامهٔ دسکتاپ اختیاری هم هست که مطالعه را قدم‌به‌قدم پیش می‌برد و تا شش طرح را مقایسه می‌کند."},
    },
    "tools": {
        "en": {"sub": "And the website has free tools: weather files, sample reports, a CSV viewer and an error explainer."},
        "fa": {"sub": "سایت ابزارهای رایگان هم دارد: فایل‌های اقلیم، گزارش‌های نمونه، نمایشگر CSV و توضیح‌دهندهٔ خطا."},
    },
    "flow": {
        "en": {"sub": "Using it takes four steps: install, add to your model, run, and read the report."},
        "fa": {"sub": "استفاده از آن چهار قدم دارد: نصب، افزودن به مدل، اجرا و خواندن گزارش."},
    },
    "end": {
        "en": {"sub": "Start with the tutorial at greenhouselab.dev.", "say": "Start with the tutorial at greenhouse lab dot dev."},
        "fa": {"sub": "از آموزش در سایت greenhouselab.dev شروع کنید.", "say": "از آموزش در سایت گرین‌هاوس لب دات دِو شروع کنید."},
    },
}

FILMS = {"getting-started": GETTING_STARTED, "what-you-get": WHAT_YOU_GET}


def voice_all(work: pathlib.Path) -> dict:
    sys.path.insert(0, str(pathlib.Path(__file__).parent))
    import eleven

    out = work / "voice"
    out.mkdir(parents=True, exist_ok=True)
    index_path = out / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    for film, lines in FILMS.items():
        for key, langs in lines.items():
            for lang, line in langs.items():
                text = line.get("say", line["sub"])
                digest = hashlib.sha1(f"{MODEL}|{VOICES[lang]}|{text}".encode()).hexdigest()[:12]
                name = f"{film}-{lang}-{key}.mp3"
                if index.get(name) == digest and (out / name).exists():
                    continue
                print("voicing", name)
                eleven.speak(text, VOICES[lang], MODEL, str(out / name), lang)
                index[name] = digest
                index_path.write_text(json.dumps(index, indent=1), encoding="utf-8")
    return index


if __name__ == "__main__":
    voice_all(pathlib.Path(sys.argv[1]))
