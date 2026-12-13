"""Build the weather-file index for the site's Weather files page.

Usage:
    python -I tools/weather/build_index.py [--cache DIR] [--out FILE]

For every curated station below, the script reads the country listing on
climate.onebuilding.org, finds every TMYx ZIP of that station, checks that each
URL answers 200, downloads the newest one into a cache outside the repository
and reads its EPW and STAT headers (location, elevation, ASHRAE climate zone,
Koppen class, design temperatures, degree days, files in the ZIP).

It writes web/data/weather/stations.json. No weather file is copied into the
repository: Climate.OneBuilding publishes no licence for redistribution, so the
site links to the official files.
"""
from __future__ import annotations

import argparse
import datetime as dt
import http.client
import json
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

BASE = "https://climate.onebuilding.org"
UA = {"User-Agent": "greenhouse-lab-weather-index/1.0"}
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web" / "data" / "weather" / "stations.json"

# Newest first. "all" is the undated TMYx file built from every year available.
PERIODS = ["2011-2025", "2009-2023", "2007-2021", "2004-2018", "all"]

REGIONS = {
    "WMO_Region_1_Africa": "africa",
    "WMO_Region_2_Asia": "asia",
    "WMO_Region_3_South_America": "south-america",
    "WMO_Region_4_North_and_Central_America": "north-america",
    "WMO_Region_5_Southwest_Pacific": "pacific",
    "WMO_Region_6_Europe": "europe",
}

COUNTRIES = {
    "IRN": ("Iran", "ایران"),
    "AFG": ("Afghanistan", "افغانستان"),
    "TJK": ("Tajikistan", "تاجیکستان"),
    "AZE": ("Azerbaijan", "جمهوری آذربایجان"),
    "IRQ": ("Iraq", "عراق"),
    "TUR": ("Türkiye", "ترکیه"),
    "ARE": ("United Arab Emirates", "امارات"),
    "EGY": ("Egypt", "مصر"),
    "MAR": ("Morocco", "مراکش"),
    "KEN": ("Kenya", "کنیا"),
    "IND": ("India", "هند"),
    "CHN": ("China", "چین"),
    "RUS": ("Russia", "روسیه"),
    "NLD": ("Netherlands", "هلند"),
    "GBR": ("United Kingdom", "بریتانیا"),
    "ESP": ("Spain", "اسپانیا"),
    "USA": ("United States", "آمریکا"),
    "CAN": ("Canada", "کانادا"),
    "BRA": ("Brazil", "برزیل"),
    "AUS": ("Australia", "استرالیا"),
}

# Iranian provinces by the two-letter code of the station files.
IRAN_PROVINCES = {
    "AL": ("Alborz", "البرز"), "AR": ("Ardabil", "اردبیل"), "BK": ("Kermanshah", "کرمانشاه"),
    "BS": ("Bushehr", "بوشهر"), "CM": ("Chaharmahal and Bakhtiari", "چهارمحال و بختیاری"),
    "EA": ("East Azerbaijan", "آذربایجان شرقی"), "ES": ("Isfahan", "اصفهان"), "FA": ("Fars", "فارس"),
    "GI": ("Gilan", "گیلان"), "GO": ("Golestan", "گلستان"), "HD": ("Hamadan", "همدان"),
    "HG": ("Hormozgan", "هرمزگان"), "IL": ("Ilam", "ایلام"), "KB": ("Kohgiluyeh and Boyer-Ahmad", "کهگیلویه و بویراحمد"),
    "KD": ("Kurdistan", "کردستان"), "KE": ("Kerman", "کرمان"), "KJ": ("South Khorasan", "خراسان جنوبی"),
    "KS": ("North Khorasan", "خراسان شمالی"), "KV": ("Razavi Khorasan", "خراسان رضوی"), "KZ": ("Khuzestan", "خوزستان"),
    "LO": ("Lorestan", "لرستان"), "MK": ("Markazi", "مرکزی"), "MN": ("Mazandaran", "مازندران"),
    "QM": ("Qom", "قم"), "QZ": ("Qazvin", "قزوین"), "SB": ("Sistan and Baluchestan", "سیستان و بلوچستان"),
    "SM": ("Semnan", "سمنان"), "TE": ("Tehran", "تهران"), "WA": ("West Azerbaijan", "آذربایجان غربی"),
    "YA": ("Yazd", "یزد"), "ZA": ("Zanjan", "زنجان"),
}

# id, English name, Persian name, region dir, country dir, station file stem,
# key in the climate explorer (web/data/world) or None.
ASIA = "WMO_Region_2_Asia"
IRN = "IRN_Iran"
STATIONS = [
    # Iran: every provincial capital, the explorer's cities and main growing areas.
    ("tehran", "Tehran (Mehrabad)", "تهران (مهرآباد)", ASIA, IRN, "IRN_TE_Tehran-Mehrabad.Intl.AP.407540", "tehran"),
    ("tehran-ika", "Tehran (Imam Khomeini Airport)", "تهران (فرودگاه امام خمینی)", ASIA, IRN, "IRN_TE_Tehran-Khomeini.Intl.AP.407300", None),
    ("karaj", "Karaj (Payam Airport)", "کرج (فرودگاه پیام)", ASIA, IRN, "IRN_AL_Payam.Intl.AP.407807", None),
    ("rasht", "Rasht", "رشت", ASIA, IRN, "IRN_GI_Rasht.Intl.AP.407190", "rasht"),
    ("bandar-anzali", "Bandar Anzali", "بندر انزلی", ASIA, IRN, "IRN_GI_Bandar.Anzali.407180", None),
    ("tabriz", "Tabriz", "تبریز", ASIA, IRN, "IRN_EA_Tabriz.Intl.AP.407060", "tabriz"),
    ("urmia", "Urmia", "ارومیه", ASIA, IRN, "IRN_WA_Urmia.Intl.AP.407120", None),
    ("ardabil", "Ardabil", "اردبیل", ASIA, IRN, "IRN_AR_Ardabil.407080", None),
    ("zanjan", "Zanjan", "زنجان", ASIA, IRN, "IRN_ZA_Zanjan.407290", None),
    ("qazvin", "Qazvin", "قزوین", ASIA, IRN, "IRN_QZ_Qazvin.AP.407310", None),
    ("mashhad", "Mashhad", "مشهد", ASIA, IRN, "IRN_KV_Mashhad.Intl.AP.407450", "mashhad"),
    ("bojnord", "Bojnord", "بجنورد", ASIA, IRN, "IRN_KS_Bojnord.Intl.AP.407230", None),
    ("birjand", "Birjand", "بیرجند", ASIA, IRN, "IRN_KJ_Birjand.Intl.AP.408090", None),
    ("isfahan", "Isfahan", "اصفهان", ASIA, IRN, "IRN_ES_Isfahan-Shahid.Beheshti.Intl.AP.408000", "isfahan"),
    ("kashan", "Kashan", "کاشان", ASIA, IRN, "IRN_ES_Kashan.407850", None),
    ("shiraz", "Shiraz", "شیراز", ASIA, IRN, "IRN_FA_Shiraz-Dastgheyb.Intl.AP.408480", "shiraz"),
    ("yazd", "Yazd", "یزد", ASIA, IRN, "IRN_YA_Yazd.Sadooghi.Intl.AP.408210", "yazd"),
    ("bandar-abbas", "Bandar Abbas", "بندرعباس", ASIA, IRN, "IRN_HG_Bandar.Abass.Intl.AP.408750", "bandar-abbas"),
    ("kish", "Kish Island", "جزیره کیش", ASIA, IRN, "IRN_HG_Kish.Island.Intl.AP.408820", None),
    ("bushehr", "Bushehr", "بوشهر", ASIA, IRN, "IRN_BS_Bandar-Bushehr.Intl.AP.408580", None),
    ("ahvaz", "Ahvaz", "اهواز", ASIA, IRN, "IRN_KZ_Ahwaz.Intl.AP.408110", None),
    ("dezful", "Dezful", "دزفول", ASIA, IRN, "IRN_KZ_Dezful.407950", None),
    ("kermanshah", "Kermanshah", "کرمانشاه", ASIA, IRN, "IRN_BK_Kermanshah.407720", None),
    ("hamedan", "Hamedan", "همدان", ASIA, IRN, "IRN_HD_Hamedan.AP.407680", None),
    ("sanandaj", "Sanandaj", "سنندج", ASIA, IRN, "IRN_KD_Sanandaj.AP.407470", None),
    ("ilam", "Ilam", "ایلام", ASIA, IRN, "IRN_IL_Ilam.407800", None),
    ("khorramabad", "Khorramabad", "خرم‌آباد", ASIA, IRN, "IRN_LO_Khorramabad.AP.407805", None),
    ("arak", "Arak", "اراک", ASIA, IRN, "IRN_MK_Arak.407690", None),
    ("qom", "Qom", "قم", ASIA, IRN, "IRN_QM_Qom.407700", None),
    ("semnan", "Semnan", "سمنان", ASIA, IRN, "IRN_SM_Semnan.407570", None),
    ("sari", "Sari", "ساری", ASIA, IRN, "IRN_MN_Sari.Intl.AP.407826", None),
    ("ramsar", "Ramsar", "رامسر", ASIA, IRN, "IRN_MN_Ramsar.AP.407320", None),
    ("gorgan", "Gorgan", "گرگان", ASIA, IRN, "IRN_GO_Gorgan.AP.407380", None),
    ("kerman", "Kerman", "کرمان", ASIA, IRN, "IRN_KE_Kerman.Intl.AP.408410", None),
    ("kahnooj", "Kahnooj (near Jiroft)", "کهنوج (نزدیک جیرفت)", ASIA, IRN, "IRN_KE_Kahnooj.408770", None),
    ("zahedan", "Zahedan", "زاهدان", ASIA, IRN, "IRN_SB_Zahedan.Intl.AP.408560", None),
    ("chabahar", "Chabahar", "چابهار", ASIA, IRN, "IRN_SB_Chabahar.408980", None),
    ("shahrekord", "Shahrekord", "شهرکرد", ASIA, IRN, "IRN_CM_Shahrekord.AP.407980", None),
    ("yasuj", "Yasuj", "یاسوج", ASIA, IRN, "IRN_KB_Yasuj.408360", None),
    # Neighbours, many of them Persian-speaking.
    ("kabul", "Kabul", "کابل", ASIA, "AFG_Afghanistan", "AFG_KAB_Kabul-Karzai.Intl.AP.409480", None),
    ("herat", "Herat", "هرات", ASIA, "AFG_Afghanistan", "AFG_HER_Herat.Intl.AP.409380", None),
    ("mazar-i-sharif", "Mazar-i-Sharif", "مزار شریف", ASIA, "AFG_Afghanistan", "AFG_BAL_Mazar-i-Sharif.AP.409110", None),
    ("dushanbe", "Dushanbe", "دوشنبه", ASIA, "TJK_Tajikistan", "TJK_DU_Dushanbe.388360", None),
    ("baku", "Baku", "باکو", ASIA, "AZE_Azerbaijan", "AZE_ABS_Baku-Bina-Aliyev.Intl.AP.378640", None),
    ("baghdad", "Baghdad", "بغداد", ASIA, "IRQ_Iraq", "IRQ_BG_Baghdad.Intl.AP.406500", None),
    ("erbil", "Erbil", "اربیل", ASIA, "IRQ_Iraq", "IRQ_AR_Erbil.Intl.AP.406356", None),
    ("dubai", "Dubai", "دبی", ASIA, "ARE_United_Arab_Emirates", "ARE_DU_Dubai.Intl.AP.411940", "dubai"),
    ("antalya", "Antalya", "آنتالیا", "WMO_Region_6_Europe", "TUR_Turkiye", "TUR_AL_Antalya-Bolge.173020", None),
    # The rest of the climate explorer's cities, plus a large greenhouse region.
    ("almeria", "Almería", "آلمریا", "WMO_Region_6_Europe", "ESP_Spain", "ESP_AN_Almeria.AP.084870", "almeria"),
    ("amsterdam", "Amsterdam (Schiphol)", "آمستردام (اسخیپول)", "WMO_Region_6_Europe", "NLD_Netherlands", "NLD_NH_Amsterdam-Schipol.AP.062400", "amsterdam"),
    ("london", "London (Heathrow)", "لندن (هیترو)", "WMO_Region_6_Europe", "GBR_United_Kingdom", "GBR_ENG_London-Heathrow.Intl.AP.037720", "london"),
    ("moscow", "Moscow (Sheremetyevo)", "مسکو (شرمتیوو)", "WMO_Region_6_Europe", "RUS_Russian_Federation", "RUS_MOS_Moscow-Sheremetyevo.AP.275155", "moscow"),
    ("beijing", "Beijing", "پکن", ASIA, "CHN_China", "CHN_BJ_Beijing-Capital.Intl.AP.545110", "beijing"),
    ("new-delhi", "New Delhi", "دهلی نو", ASIA, "IND_India", "IND_DL_New.Delhi-Safdarjung.AP.421820", "new-delhi"),
    ("cairo", "Cairo", "قاهره", "WMO_Region_1_Africa", "EGY_Egypt", "EGY_QH_Cairo.Intl.AP.623660", "cairo"),
    ("agadir", "Agadir", "آگادیر", "WMO_Region_1_Africa", "MAR_Morocco", "MAR_SS_Agadir-Massira.Intl.AP.602520", None),
    ("nairobi", "Nairobi", "نایروبی", "WMO_Region_1_Africa", "KEN_Kenya", "KEN_NB_Nairobi-Wilson.AP.637420", "nairobi"),
    ("denver", "Denver", "دنور", "WMO_Region_4_North_and_Central_America", "USA_United_States_of_America", "USA_CO_Denver.Intl.AP.725650", "denver"),
    ("toronto", "Toronto (Billy Bishop)", "تورنتو (بیلی بیشاپ)", "WMO_Region_4_North_and_Central_America", "CAN_Canada", "CAN_ON_Bishop-Toronto.City.AP.712650", "toronto"),
    ("sao-paulo", "São Paulo", "سائوپائولو", "WMO_Region_3_South_America", "BRA_Brazil", "BRA_SP_Sao.Paulo.869100", "sao-paulo"),
    ("sydney", "Sydney (Bankstown)", "سیدنی (بنکستاون)", "WMO_Region_5_Southwest_Pacific", "AUS_Australia", "AUS_NSW_Sydney-Bankstown.AP.947650", "sydney"),
]

FILE_ORDER = ["epw", "ddy", "stat", "clm", "wea", "pvsyst", "rain"]


def request(url: str, method: str = "GET", tries: int = 3):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA, method=method)
            return urllib.request.urlopen(req, timeout=120)
        except (urllib.error.URLError, TimeoutError, http.client.RemoteDisconnected, ConnectionResetError) as error:
            last = error
            if isinstance(error, urllib.error.HTTPError) and error.code < 500:
                break
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def get(url: str) -> bytes:
    with request(url) as r:
        if r.status != 200:
            raise RuntimeError(f"{url}: HTTP {r.status}")
        return r.read()


def check(url: str) -> int:
    """HTTP status of url (HEAD); raises unless 200."""
    with request(url, "HEAD") as r:
        if r.status != 200:
            raise RuntimeError(f"{url}: HTTP {r.status}")
        return int(r.headers.get("Content-Length") or 0)


def listing(region: str, country: str, cache: dict) -> tuple[str, list[str]]:
    page = f"{BASE}/{region}/{country}/index.html"
    if page not in cache:
        html = get(page).decode("utf-8", "replace")
        cache[page] = re.findall(r'href="([^"]+\.zip)"', html)
    return page, cache[page]


def downloads(stem: str, hrefs: list[str], base: str) -> list[dict]:
    pattern = re.compile(r"^(?:[^/]+/)?" + re.escape(stem) + r"_TMYx(?:\.(\d{4}-\d{4}))?\.zip$")
    found: dict[str, str] = {}
    for href in hrefs:
        m = pattern.match(href)
        if m:
            found[m.group(1) or "all"] = base + href
    return [{"period": p, "url": found[p]} for p in PERIODS if p in found]


def parse_zip(path: Path) -> dict:
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        ext = {n.rsplit(".", 1)[-1].lower(): n for n in names}
        epw = z.read(ext["epw"]).decode("latin-1").splitlines()
        stat = z.read(ext["stat"]).decode("latin-1") if "stat" in ext else ""
        epw_bytes = z.getinfo(ext["epw"]).file_size
    loc = epw[0].split(",")
    info = {
        "station": loc[1].strip(),
        "wmo": loc[5].strip(),
        "lat": round(float(loc[6]), 4),
        "lon": round(float(loc[7]), 4),
        "tz": float(loc[8]),
        "elevation": round(float(loc[9]), 1),
        "files": [e for e in FILE_ORDER if e in ext],
        "epw_bytes": epw_bytes,
    }
    zone = re.search(r'Climate Zone "([0-8][ABC]?)" \(ASHRAE Standard ([\d-]+)\)', stat)
    info["climate_zone"] = zone.group(1) if zone else None
    koppen = re.search(r'Climate type "([A-Za-z]{2,3})" \(K.ppen classification\)', stat)
    info["koppen"] = koppen.group(1) if koppen else None
    hdd = re.search(r"(\d+) annual \(wthr file\) heating degree-days \(18C baseline\)", stat)
    cdd = re.search(r"(\d+) annual \(wthr file\) cooling degree-days \(18C baseline\)", stat)
    info["hdd18"] = int(hdd.group(1)) if hdd else None
    info["cdd18"] = int(cdd.group(1)) if cdd else None
    # DESIGN CONDITIONS: Heating, coldest month, 99.6% DB, ...; Cooling, hottest month, range, 0.4% DB, ...
    design = next((l for l in epw[:8] if l.startswith("DESIGN CONDITIONS")), "")
    fields = design.split(",")
    info["heating_db"] = info["cooling_db"] = None
    try:
        h = fields.index("Heating")
        info["heating_db"] = float(fields[h + 2])
        c = fields.index("Cooling")
        info["cooling_db"] = float(fields[c + 3])
    except (ValueError, IndexError):
        pass
    return info


def build(cache_dir: Path) -> dict:
    cache_dir.mkdir(parents=True, exist_ok=True)
    pages: dict = {}
    stations = []
    for sid, en, fa, region, country, stem, explorer in STATIONS:
        page, hrefs = listing(region, country, pages)
        base = page.rsplit("/", 1)[0] + "/"
        links = downloads(stem, hrefs, base)
        if not links:
            raise RuntimeError(f"{sid}: no TMYx file for {stem} on {page}")
        main = links[0]
        target = cache_dir / main["url"].rsplit("/", 1)[1]
        if not target.exists():
            target.write_bytes(get(main["url"]))
        main_size = target.stat().st_size
        for link in links:
            size = check(link["url"])
            if link is main and size and size != main_size:
                target.write_bytes(get(main["url"]))  # the file changed upstream
                main_size = target.stat().st_size
        meta = parse_zip(target)
        iso3 = stem[:3]
        code = stem.split("_")[1]
        province = None
        if iso3 == "IRN":
            p_en, p_fa = IRAN_PROVINCES[code]
            province = {"en": p_en, "fa": p_fa}
        c_en, c_fa = COUNTRIES[iso3]
        stations.append({
            "id": sid,
            "name": {"en": en, "fa": fa},
            "country": iso3,
            "country_name": {"en": c_en, "fa": c_fa},
            "province": province,
            "region": REGIONS[region],
            "explorer": explorer,
            **meta,
            "zip_bytes": main_size,
            "page": page,
            "downloads": links,
        })
        print(f"OK {sid}: {main['period']} {meta['climate_zone']} {len(links)} periods", flush=True)
    return {
        "schema": 1,
        "checked": dt.date.today().isoformat(),
        "dataset": "TMYx",
        "source": {
            "name": "Climate.OneBuilding.Org",
            "url": f"{BASE}/",
            "authors": "Linda K. Lawrie and Drury B. Crawley",
            "citation": "Lawrie, Linda K, Drury B Crawley. 2026. Development of Global Typical Meteorological Years (TMYx). https://climate.onebuilding.org",
            "terms": "No reuse licence is published (Copyright Climate.OneBuilding, all rights reserved). Greenhouse Lab links to the official files and hosts no copies.",
        },
        "stations": stations,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "greenhouse-lab-weather")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    data = build(args.cache)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"Wrote {len(data['stations'])} stations to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
