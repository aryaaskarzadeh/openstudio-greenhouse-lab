"""Find and download TMYx EPW files from climate.onebuilding.org for a city list.

Usage: python -I fetch_epw.py OUTDIR
Writes OUTDIR/<key>.epw and OUTDIR/sources.json (city, station file, URL).
"""
import io
import json
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

BASE = "https://climate.onebuilding.org"
UA = {"User-Agent": "weather-fetch/1.0"}

# key, label, region dir, country dir, province dir regex, station file regex
CITIES = [
    ("rasht", "Rasht", "WMO_Region_2_Asia", "IRN_Iran", r"GI_", r"Rasht\.Intl"),
    ("tehran", "Tehran", "WMO_Region_2_Asia", "IRN_Iran", r"TE_", r"Tehran-Mehrabad"),
    ("tabriz", "Tabriz", "WMO_Region_2_Asia", "IRN_Iran", r"EA_", r"Tabriz\.Intl"),
    ("mashhad", "Mashhad", "WMO_Region_2_Asia", "IRN_Iran", r"KV_", r"Mashhad\.Intl"),
    ("isfahan", "Isfahan", "WMO_Region_2_Asia", "IRN_Iran", r"ES_", r"Isfahan-Shahid"),
    ("shiraz", "Shiraz", "WMO_Region_2_Asia", "IRN_Iran", r"FA_", r"Shiraz-Dastgheyb"),
    ("yazd", "Yazd", "WMO_Region_2_Asia", "IRN_Iran", r"YA_", r"Yazd\.Sadooghi"),
    ("bandar-abbas", "Bandar Abbas", "WMO_Region_2_Asia", "IRN_Iran", r"HG_", r"Bandar\.Abass"),
    ("almeria", "Almería", "WMO_Region_6_Europe", "ESP_Spain", r"AN_", r"Almeria"),
    ("amsterdam", "Amsterdam", "WMO_Region_6_Europe", "NLD_Netherlands", r"NH_", r"Amsterdam|Schiphol"),
    ("london", "London", "WMO_Region_6_Europe", "GBR_United_Kingdom", r"ENG_", r"London\.Heathrow|Heathrow"),
    ("moscow", "Moscow", "WMO_Region_6_Europe", "RUS_Russian_Federation", r"MOS_", r"Moscow-Sheremetyevo"),
    ("beijing", "Beijing", "WMO_Region_2_Asia", "CHN_China", r"BJ_", r"Beijing"),
    ("new-delhi", "New Delhi", "WMO_Region_2_Asia", "IND_India", r"DL_", r"New\.Delhi|Indira|Palam|Safdarjung"),
    ("dubai", "Dubai", "WMO_Region_2_Asia", "ARE_United_Arab_Emirates", r".*", r"ARE_DU_Dubai"),
    ("cairo", "Cairo", "WMO_Region_1_Africa", "EGY_Egypt", r"QH_", r"Cairo\.Intl"),
    ("nairobi", "Nairobi", "WMO_Region_1_Africa", "KEN_Kenya", r".*", r"Nairobi|Jomo"),
    ("denver", "Denver", "WMO_Region_4_North_and_Central_America", "USA_United_States_of_America", r"CO_", r"Denver\.Intl|Denver"),
    ("toronto", "Toronto", "WMO_Region_4_North_and_Central_America", "CAN_Canada", r"ON_", r"Toronto\.Pearson|Toronto"),
    ("sao-paulo", "São Paulo", "WMO_Region_3_South_America", "BRA_Brazil", r"SP_", r"Sao\.Paulo|Guarulhos|Congonhas"),
    ("sydney", "Sydney", "WMO_Region_5_Southwest_Pacific", "AUS_Australia", r"NSW_", r"Sydney\.Intl|Sydney"),
]


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def links(url):
    html = get(url).decode("utf-8", "replace")
    return re.findall(r'href="([^"]+)"', html)


def pick(files, station):
    """Prefer the newest dated TMYx period, then the undated TMYx file."""
    hits = [f for f in files if re.search(station, f) and "TMYx" in f and f.endswith(".zip")]
    for period in ("2011-2025", "2009-2023", "2007-2021", "2004-2018"):
        dated = [f for f in hits if f"TMYx.{period}.zip" in f]
        if dated:
            return sorted(dated, key=len)[0]
    plain = [f for f in hits if f.endswith("TMYx.zip")]
    return sorted(plain, key=len)[0] if plain else None


def main(out):
    out.mkdir(parents=True, exist_ok=True)
    sources = {}
    for key, label, region, country, province, station in CITIES:
        country_url = f"{BASE}/{region}/{country}/"
        try:
            files = [l for l in links(country_url + "index.html") if re.match(province, l.split("/")[0] + "_" if "/" in l else l)]
            choice = pick(files, station)
            found = country_url + choice if choice else None
            if not found:
                print(f"NOT FOUND {key}")
                continue
            data = get(found)
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                epw = [n for n in z.namelist() if n.lower().endswith(".epw")][0]
                (out / f"{key}.epw").write_bytes(z.read(epw))
            header = (out / f"{key}.epw").read_text("latin-1").splitlines()[0]
            sources[key] = {"label": label, "url": found, "file": epw, "location": header}
            print(f"OK {key}: {epw} ({len(data)//1024} KB)")
        except Exception as error:  # keep going for the other cities
            print(f"ERROR {key}: {error}")
    (out / "sources.json").write_text(json.dumps(sources, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
