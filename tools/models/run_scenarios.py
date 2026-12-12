"""Run the 16 on/off combinations of the four Greenhouse Lab parts on Studio 01.

Parts (letters in the scenario key b{0|1}s{0|1}v{0|1}x{0|1}):
  B  water barrels          Thermal Mass and Shade, mass_type=water, 2 x 200 L, 0.58 m
                            (off: mass_type=none, so no toolkit mass is added)
  S  seasonal exterior shade Thermal Mass and Shade, seasonal_shade=true, 03-23..10-31, 09-17 h
  V  summer vent            Summer Window on East Vent, step-3 settings, from 06-01
  X  winter exchange        Thermal Mass and Shade, winter_exchange=true, defaults

Every run also carries the Performance Report (it requests the hourly output
variables read below). From each eplusout.sql the script reads the hourly
Sunspace Zone Mean Air Temperature, the Studio Zone Air System Sensible Heating
and Cooling Energy (ideal loads) and the Sunspace Zone Mixing flow, and writes
web/data/models/studio-01-scenarios.json.

Usage:
  python tools/models/run_scenarios.py --openstudio PATH/openstudio.exe \
      --epw RASHT.epw --out SCRATCH_DIR [--jobs 4] [--json PATH] [--reuse]
Python standard library only.
"""
import argparse
import concurrent.futures
import itertools
import json
import math
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "site" / "Studio-01.osm"
JSON_OUT = ROOT / "web" / "data" / "models" / "studio-01-scenarios.json"

HIGH_C, LOW_C, BAND_C = 35.0, 5.0, (10.0, 30.0)
SEASONS = {"winter": ["12", "01", "02"], "summer": ["06", "07", "08"]}

# Arguments exactly as in the tutorial (site/studio-settings.json, quickstart.mdx).
MASS = {"mass_type": "water", "water_mixing": "solid", "count": 2,
        "liters_each": 200.0, "diameter_m": 0.58}
SHADE = {"solar_transmittance": 0.1, "solar_reflectance": 0.5,
         "summer_start": "03-23", "summer_end": "10-31",
         "shade_start_hour": 9, "shade_end_hour": 17}
EXCHANGE = {"exchange_flow_m3s": 0.15, "exchange_delta_c": 2.0, "exchange_max_c": 24.0,
            "winter_start": "11-01", "winter_end": "03-15"}
VENT = {"window": "East Vent", "fraction": 0.25, "clear_area_m2": 1.125,
        "threshold": 26.0, "delta": 1.0, "height": 1.0, "wind_limit": 12.0,
        "min_outdoor_c": -100.0, "max_outdoor_c": 100.0,
        "start_date": "06-01", "end_date": "09-30",
        "vent_start_hour": 8, "vent_end_hour": 20}
REPORT = {"minimum_c": 5.0, "maximum_c": 35.0, "focus_zone": "Sunspace",
          "room_zone": "Studio", "room_minimum_c": 20.0, "room_maximum_c": 28.0,
          "plant_minimum_c": 10.0, "plant_maximum_c": 30.0, "report_language": "English"}


# The four parts' arguments together. optimize.py passes its own settings dict of the same shape.
TUTORIAL = {"barrels": MASS, "shade": SHADE, "vent": VENT, "exchange": EXCHANGE}


def keys():
    return ["b%ds%dv%dx%d" % c for c in itertools.product((0, 1), repeat=4)]


def steps(key, settings=None):
    """Measure steps for one on/off key. `settings` (default: the tutorial) holds the
    measure arguments of each part; a part that is off in `key` is simply left out."""
    cfg = settings or TUTORIAL
    b, s, v, x = (int(key[i]) for i in (1, 3, 5, 7))
    out = []
    if b or s or x:
        args = {"sunspace_zone": "Sunspace", "replace_existing": False}
        args.update(cfg["barrels"])
        if not b:
            args["mass_type"] = "none"  # the measure adds no toolkit mass at all
        args.update(cfg["shade"])
        args["seasonal_shade"] = bool(s)
        args.update(cfg["exchange"])
        args["winter_exchange"] = bool(x)
        out.append({"measure_dir_name": "persian_sunspace_retrofit", "arguments": args})
    if v:
        out.append({"measure_dir_name": "greenhouse_window_control", "arguments": dict(cfg["vent"])})
    out.append({"measure_dir_name": "greenhouse_performance_report", "arguments": dict(REPORT)})
    return out


def run_one(cli, epw, folder, key, reuse, settings=None):
    folder.mkdir(parents=True, exist_ok=True)
    osw = folder / "workflow.osw"
    sql = folder / "run" / "eplusout.sql"
    if reuse and sql.exists():
        return key, sql
    osw.write_text(json.dumps({"seed_file": str(SEED), "weather_file": str(epw),
                               "measure_paths": [str(ROOT / "measures")],
                               "steps": steps(key, settings)}, indent=2), encoding="utf-8")
    with open(folder / "run.log", "w", encoding="utf-8") as log:
        done = subprocess.run([str(cli), "run", "-w", str(osw)], stdout=log,
                              stderr=subprocess.STDOUT, timeout=3600, check=False)
    if done.returncode or not sql.exists():
        raise RuntimeError("%s failed, see %s" % (key, folder / "run.log"))
    return key, sql


def hourly(con, name, zone):
    rows = con.execute("""
        SELECT t.Month, r.Value
        FROM ReportData r
        JOIN ReportDataDictionary d ON d.ReportDataDictionaryIndex = r.ReportDataDictionaryIndex
        JOIN Time t ON t.TimeIndex = r.TimeIndex
        JOIN EnvironmentPeriods e ON e.EnvironmentPeriodIndex = t.EnvironmentPeriodIndex
        WHERE d.Name = ? AND UPPER(d.KeyValue) = ? AND d.ReportingFrequency = 'Hourly'
          AND e.EnvironmentType = 3 AND t.WarmupFlag = 0
        ORDER BY t.TimeIndex""", (name, zone)).fetchall()
    return rows


def metrics(sql):
    con = sqlite3.connect("file:%s?mode=ro" % sql.as_posix(), uri=True)
    try:
        temp = hourly(con, "Zone Mean Air Temperature", "SUNSPACE")
        heat = hourly(con, "Zone Air System Sensible Heating Energy", "STUDIO")
        cool = hourly(con, "Zone Air System Sensible Cooling Energy", "STUDIO")
        mix = hourly(con, "Zone Mixing Current Density Volume Flow Rate", "SUNSPACE")
        shaded = shaded_glass(con)
    finally:
        con.close()
    for label, rows in (("temperature", temp), ("heating", heat), ("cooling", cool)):
        if len(rows) != 8760:
            raise ValueError("%s: %d hours, expected 8760" % (label, len(rows)))
    if mix and len(mix) != 8760:
        raise ValueError("mixing: %d hours" % len(mix))
    mix = mix or [(m, 0.0) for m, _ in temp]
    result = {}
    for name, months in (("year", None), ("winter", SEASONS["winter"]), ("summer", SEASONS["summer"])):
        pick = (lambda m: True) if months is None else (lambda m, ms=[int(x) for x in months]: m in ms)
        t = [v for m, v in temp if pick(m)]
        result[name] = {
            "hot_h": sum(v > HIGH_C for v in t),
            "cold_h": sum(v < LOW_C for v in t),
            "band_h": sum(BAND_C[0] <= v <= BAND_C[1] for v in t),
            "peak_c": max(t), "min_c": min(t), "mean_c": sum(t) / len(t),
            "heat_kwh": sum(v for m, v in heat if pick(m)) / 3.6e6,
            "cool_kwh": sum(v for m, v in cool if pick(m)) / 3.6e6,
            "exchange_h": sum(v > 1e-9 for m, v in mix if pick(m)),
        }
    return result, shaded


def shaded_glass(con):
    """Glass area (m2) of exterior fenestration that has a shading control."""
    rows = con.execute("""
        SELECT RowName, ColumnName, Value FROM TabularDataWithStrings
        WHERE ReportName = 'EnvelopeSummary' AND TableName = 'Exterior Fenestration'
          AND ColumnName IN ('Glass Area', 'Shade Control')""").fetchall()
    area, control = {}, {}
    for row, col, value in rows:
        (area if col == "Glass Area" else control)[row] = value
    total = 0.0
    for row, value in control.items():
        if value.strip().lower() not in ("", "no", "none") and row in area:
            total += float(area[row])
    return total


def rounded(block):
    out = {}
    for k, v in block.items():
        out[k] = int(v) if k.endswith("_h") else round(v, 1)
    return out


def parts_block(cfg, glass_m2):
    """The `parts` object of the scenario JSON files, from a settings dict."""
    m, sh, v, e = cfg["barrels"], cfg["shade"], cfg["vent"], cfg["exchange"]
    shade = {"glass_m2": round(glass_m2 + 1e-6, 1), "transmittance": sh["solar_transmittance"],
             "reflectance": sh["solar_reflectance"], "start": sh["summer_start"], "end": sh["summer_end"],
             "hours": [sh["shade_start_hour"], sh["shade_end_hour"]]}
    if sh.get("shade_control", "schedule") != "schedule":
        shade.update(control=sh["shade_control"], setpoint_c=sh["shade_setpoint_c"])
    return {
        "barrels": {"count": m["count"], "liters_each": m["liters_each"], "diameter_m": m["diameter_m"],
                    "material": m["mass_type"], "water_mixing": m["water_mixing"]},
        "shade": shade,
        "vent": {"window": v["window"], "area_m2": v["clear_area_m2"], "open_fraction": v["fraction"],
                 "threshold_c": v["threshold"], "delta_c": v["delta"], "height_m": v["height"],
                 "wind_limit_ms": v["wind_limit"], "start": v["start_date"], "end": v["end_date"],
                 "hours": [v["vent_start_hour"], v["vent_end_hour"]]},
        "exchange": {"flow_m3s": e["exchange_flow_m3s"], "delta_c": e["exchange_delta_c"],
                     "max_c": e["exchange_max_c"], "start": e["winter_start"], "end": e["winter_end"]},
    }


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--openstudio", required=True)
    p.add_argument("--epw", required=True)
    p.add_argument("--out", required=True, help="scratch directory for the 16 runs")
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--json", default=str(JSON_OUT))
    p.add_argument("--reuse", action="store_true", help="read existing eplusout.sql files instead of rerunning")
    a = p.parse_args()
    out = Path(a.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    sqls = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=a.jobs) as pool:
        futures = [pool.submit(run_one, a.openstudio, Path(a.epw).resolve(), out / k, k, a.reuse) for k in keys()]
        for f in concurrent.futures.as_completed(futures):
            key, sql = f.result()
            sqls[key] = sql
            print("done", key, flush=True)
    scenarios, glass = {}, set()
    for key in keys():
        result, shaded = metrics(sqls[key])
        if int(key[3]):
            glass.add(round(shaded, 3))
        scenarios[key] = result
    if len(glass) != 1 or 0 in glass:
        raise RuntimeError("Shaded glass area not found or inconsistent: %s" % sorted(glass))
    exact = scenarios
    for key in exact:
        for season in exact[key]:
            for v in exact[key][season].values():
                if not math.isfinite(v):
                    raise ValueError("non-finite value in " + key)
    document = {
        "model": "studio-01",
        "weather": "TMYx 2011-2025 Rasht.Intl.AP 407190",
        "engine": "OpenStudio 3.11 / EnergyPlus 25.2",
        "limits": {"high_c": HIGH_C, "low_c": LOW_C, "band_c": list(BAND_C)},
        "seasons": SEASONS,
        "parts": parts_block(TUTORIAL, glass.pop()),
        "scenarios": {k: {s: rounded(b) for s, b in v.items()} for k, v in scenarios.items()},
    }
    path = Path(a.json)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8", newline="\n")
    # Unrounded checks against the tutorial's runs.
    for key in ("b0s0v0x0", "b1s1v1x0"):
        y = exact[key]["year"]
        print(key, "hot_h", y["hot_h"], "peak %.2f heat %.2f cool %.2f" % (y["peak_c"], y["heat_kwh"], y["cool_kwh"]))
    print("wrote", path)


if __name__ == "__main__":
    sys.exit(main())
