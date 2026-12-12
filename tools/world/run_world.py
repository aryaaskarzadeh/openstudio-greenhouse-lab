"""Simulate Studio 01 in cities around the world, without and with Greenhouse Lab.

For each EPW in --epw-dir (named <key>.epw, with sources.json from fetch_epw.py)
this prepares a city copy of Studio-01.osm (prepare_model.rb), runs two annual
OpenStudio workflows and reduces their SQL output to web/data/world/<key>.json
plus web/data/world/index.json for the site's climate explorer.

- without: the greenhouse as drawn, with Performance Report only.
- with:    Thermal Mass and Shade and Summer Window, then Performance Report,
           with seasons chosen from the city's own monthly temperatures.

Usage:
  python tools/world/run_world.py --openstudio PATH/openstudio.exe \
      --epw-dir DIR [--jobs 4] [--only rasht,tehran]
"""
import argparse
import concurrent.futures
import json
import shutil
import sqlite3
import statistics
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "site" / "Studio-01.osm"
OUT = ROOT / "web" / "data" / "world"

ROOM_ACH = 0.5  # studio: a reasonably tight new room
SUN_ACH = 1.5   # sunspace: glazed lean-to with frames and a vent

# Greenhouse Lab settings shared by every city. Seasons are per city (seasons()).
MASS = {"mass_type": "water", "count": 4, "liters_each": 200, "diameter_m": 0.58}
VENT = {"window": "East Vent", "clear_area_m2": 1.125, "threshold": 26, "delta": 1,
        "height": 1, "wind_limit": 12, "vent_start_hour": 0, "vent_end_hour": 24}
REPORT = {"minimum_c": 5, "maximum_c": 35, "focus_zone": "Sunspace", "room_zone": "Studio",
          "room_minimum_c": 20, "room_maximum_c": 28}

VENT_MEAN_C = 12.0   # ventilate in months whose mean outdoor temperature reaches this
SHADE_MEAN_C = 16.0  # shade fixed glass in months whose mean reaches this


def read_epw(path):
    lines = path.read_text("latin-1").splitlines()
    loc = lines[0].split(",")
    location = {"city": loc[1], "region": loc[2], "country": loc[3], "source": loc[4],
                "wmo": loc[5], "lat": float(loc[6]), "lon": float(loc[7]),
                "tz": float(loc[8]), "elevation": float(loc[9])}
    ground = None
    for line in lines[:8]:
        if line.startswith("GROUND TEMPERATURES"):
            parts = line.split(",")
            # First depth block: depth, conductivity, density, heat capacity, 12 months.
            if int(parts[1]) > 0:
                ground = [float(v) for v in parts[6:18]]
    months = [[] for _ in range(12)]
    for line in lines[8:]:
        cells = line.split(",")
        if len(cells) > 6:
            months[int(cells[1]) - 1].append(float(cells[6]))
    monthly = [round(statistics.fmean(m), 2) for m in months]
    if ground is None:
        ground = monthly
    return location, monthly, ground


def season(monthly, limit):
    """The longest run of consecutive months (wrapping the year) at or above
    `limit`, as MM-DD start and end dates, or None when no month qualifies."""
    hot = [t >= limit for t in monthly]
    if all(hot):
        return "01-01", "12-31", 12
    best = (0, None)
    for start in range(12):
        if hot[start] and not hot[start - 1]:
            n = 0
            while hot[(start + n) % 12] and n < 12:
                n += 1
            if n > best[0]:
                best = (n, start)
    if not best[0]:
        return None
    n, start = best
    end = (start + n - 1) % 12
    last = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][end]
    return f"{start + 1:02d}-01", f"{end + 1:02d}-{last}", n


def workflow(folder, model, epw, steps):
    osw = {"seed_file": str(model), "weather_file": str(epw),
           "measure_paths": [str(ROOT / "measures")], "steps": steps}
    path = folder / "workflow.osw"
    path.write_text(json.dumps(osw, indent=2), encoding="utf-8")
    return path


def run(cli, osw, log):
    with open(log, "w", encoding="utf-8") as stream:
        done = subprocess.run([cli, "run", "-w", str(osw)], stdout=stream, stderr=subprocess.STDOUT,
                              timeout=1800, check=False)
    sql = osw.parent / "run" / "eplusout.sql"
    if done.returncode or not sql.exists():
        raise RuntimeError(f"Simulation failed, see {log}")
    return sql


def series(sql):
    """Hourly run-period values by (variable, key)."""
    con = sqlite3.connect(f"file:{sql}?mode=ro", uri=True)
    rows = con.execute("""
        SELECT d.Name, UPPER(d.KeyValue), t.Month, t.Day, t.Hour, r.Value
        FROM ReportData r
        JOIN ReportDataDictionary d ON d.ReportDataDictionaryIndex = r.ReportDataDictionaryIndex
        JOIN Time t ON t.TimeIndex = r.TimeIndex
        JOIN EnvironmentPeriods e ON e.EnvironmentPeriodIndex = t.EnvironmentPeriodIndex
        WHERE d.ReportingFrequency = 'Hourly' AND e.EnvironmentType = 3 AND t.WarmupFlag = 0
        ORDER BY t.TimeIndex""").fetchall()
    con.close()
    out = {}
    for name, key, month, day, hour, value in rows:
        out.setdefault((name, key), []).append((month, day, hour, value))
    return out


def pick(data, name, key):
    values = data.get((name, key))
    if not values:
        raise KeyError(f"{name} {key} missing")
    if len(values) != 8760:
        raise ValueError(f"{name} {key}: {len(values)} hours, expected 8760")
    return values


def summarize(sql):
    data = series(sql)
    sun = pick(data, "Zone Mean Air Temperature", "SUNSPACE")
    room = pick(data, "Zone Mean Air Temperature", "STUDIO")
    out = pick(data, "Site Outdoor Air Drybulb Temperature", "ENVIRONMENT")
    heat = pick(data, "Zone Air System Sensible Heating Energy", "STUDIO")
    cool = pick(data, "Zone Air System Sensible Cooling Energy", "STUDIO")
    return {
        "months": [m for m, _, _, _ in sun],
        "days": [(m, d) for m, d, _, _ in sun],
        "sun": [v for *_, v in sun],
        "room": [v for *_, v in room],
        "out": [v for *_, v in out],
        "heat": [v / 3.6e6 for *_, v in heat],
        "cool": [v / 3.6e6 for *_, v in cool],
    }


def r1(v):
    return round(v, 1)


def annual(case):
    sun = case["sun"]
    return {
        "sun_max": r1(max(sun)), "sun_min": r1(min(sun)),
        "hours_above_35": sum(t > 35 for t in sun),
        "hours_below_5": sum(t < 5 for t in sun),
        "hours_10_30": sum(10 <= t <= 30 for t in sun),
        "heating_kwh": r1(sum(case["heat"])), "cooling_kwh": r1(sum(case["cool"])),
    }


def monthly(case):
    result = {k: [] for k in ("sun_mean", "sun_max", "sun_min", "above_35", "below_5", "heat", "cool")}
    for m in range(1, 13):
        idx = [i for i, mm in enumerate(case["months"]) if mm == m]
        sun = [case["sun"][i] for i in idx]
        result["sun_mean"].append(r1(statistics.fmean(sun)))
        result["sun_max"].append(r1(max(sun)))
        result["sun_min"].append(r1(min(sun)))
        result["above_35"].append(sum(t > 35 for t in sun))
        result["below_5"].append(sum(t < 5 for t in sun))
        result["heat"].append(r1(sum(case["heat"][i] for i in idx)))
        result["cool"].append(r1(sum(case["cool"][i] for i in idx)))
    return result


def daily(values):
    """Daily max and min of 8760 hourly values."""
    return ([r1(max(values[d * 24:(d + 1) * 24])) for d in range(365)],
            [r1(min(values[d * 24:(d + 1) * 24])) for d in range(365)])


def week(base, case, start_day):
    span = slice(start_day * 24, start_day * 24 + 168)
    return {"start": start_day, "out": [r1(v) for v in base["out"][span]],
            "without": [r1(v) for v in base["sun"][span]], "with": [r1(v) for v in case["sun"][span]]}


def city(cli, key, epw, label, work):
    folder = work / key
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    location, outdoor_monthly, ground = read_epw(epw)
    model = folder / "studio-01.osm"
    subprocess.run([cli, str(Path(__file__).with_name("prepare_model.rb")), str(SEED), str(model),
                    ",".join(f"{t:.2f}" for t in ground), str(ROOM_ACH), str(SUN_ACH)],
                   check=True, capture_output=True, timeout=600)

    vent = season(outdoor_monthly, VENT_MEAN_C)
    shade = season(outdoor_monthly, SHADE_MEAN_C)
    report = {"measure_dir_name": "greenhouse_performance_report", "arguments": REPORT}
    retrofit = dict(MASS, sunspace_zone="Sunspace", seasonal_shade=bool(shade))
    if shade:
        retrofit.update(summer_start=shade[0], summer_end=shade[1], shade_start_hour=9, shade_end_hour=17)
    steps_with = [{"measure_dir_name": "persian_sunspace_retrofit", "arguments": retrofit}]
    if vent:
        steps_with.append({"measure_dir_name": "greenhouse_window_control",
                           "arguments": dict(VENT, start_date=vent[0], end_date=vent[1])})
    steps_with.append(report)

    cases = {}
    for name, steps in (("without", [report]), ("with", steps_with)):
        case_dir = folder / name
        case_dir.mkdir()
        osw = workflow(case_dir, model, epw, steps)
        cases[name] = summarize(run(cli, osw, case_dir / "run.log"))

    base, product = cases["without"], cases["with"]
    out_max, out_min = daily(base["out"])
    days_max = {n: daily(c["sun"]) for n, c in cases.items()}
    hottest = max(range(359), key=lambda d: sum(base["out"][d * 24:(d + 7) * 24]))
    coldest = min(range(359), key=lambda d: sum(base["out"][d * 24:(d + 7) * 24]))
    result = {
        "key": key, "label": label, "location": location,
        "outdoor": {"monthly_mean": outdoor_monthly,
                    "annual_mean": r1(statistics.fmean(base["out"])),
                    "max": r1(max(base["out"])), "min": r1(min(base["out"])),
                    "daily_max": out_max, "daily_min": out_min},
        "settings": {"vent": vent and {"start": vent[0], "end": vent[1], "months": vent[2]},
                     "shade": shade and {"start": shade[0], "end": shade[1], "months": shade[2]},
                     "mass": MASS},
        "without": {"annual": annual(base), "monthly": monthly(base),
                    "daily_max": days_max["without"][0], "daily_min": days_max["without"][1]},
        "with": {"annual": annual(product), "monthly": monthly(product),
                 "daily_max": days_max["with"][0], "daily_min": days_max["with"][1]},
        "weeks": {"hot": week(base, product, hottest), "cold": week(base, product, coldest)},
    }
    (OUT / f"{key}.json").write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False),
                                     encoding="utf-8")
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--openstudio", required=True)
    parser.add_argument("--epw-dir", required=True, type=Path)
    parser.add_argument("--work", type=Path, default=ROOT / "tools" / "world" / "runs")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--only")
    parser.add_argument("--out", type=Path, help="write results here instead of web/data/world (for experiments)")
    parser.add_argument("--water-mixing", choices=["solid", "mixed"], help="Thermal Mass and Shade water_mixing")
    parser.add_argument("--vent-min-outdoor", type=float, help="Summer Window min_outdoor_c")
    args = parser.parse_args()
    global OUT
    if args.out:
        OUT = args.out
    if args.water_mixing:
        MASS["water_mixing"] = args.water_mixing
    if args.vent_min_outdoor is not None:
        VENT["min_outdoor_c"] = args.vent_min_outdoor

    sources = json.loads((args.epw_dir / "sources.json").read_text(encoding="utf-8"))
    keys = args.only.split(",") if args.only else list(sources)
    OUT.mkdir(parents=True, exist_ok=True)
    args.work.mkdir(parents=True, exist_ok=True)

    results = {}
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        jobs = {pool.submit(city, args.openstudio, k, args.epw_dir / f"{k}.epw",
                            sources[k]["label"], args.work): k for k in keys}
        for job in concurrent.futures.as_completed(jobs):
            key = jobs[job]
            try:
                results[key] = job.result()
                a, b = results[key]["without"]["annual"], results[key]["with"]["annual"]
                print(f"OK {key}: >35 °C {a['hours_above_35']} -> {b['hours_above_35']} h, "
                      f"peak {a['sun_max']} -> {b['sun_max']} °C", flush=True)
            except Exception as error:
                print(f"FAILED {key}: {error}", flush=True)

    index_path = OUT / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"cities": []}
    by_key = {c["key"]: c for c in index["cities"]}
    for key, r in results.items():
        by_key[key] = {"key": key, "label": r["label"], "country": r["location"]["country"],
                       "lat": r["location"]["lat"], "lon": r["location"]["lon"],
                       "outdoor_mean": r["outdoor"]["annual_mean"],
                       "without": r["without"]["annual"], "with": r["with"]["annual"],
                       "source": sources[key]["file"]}
    index = {
        "model": "Studio 01 (20 m² unconditioned sunspace with a glazed lean-to roof, 40 m² studio with ideal loads at 21/27 °C)",
        "assumptions": {"room_ach": ROOM_ACH, "sunspace_ach": SUN_ACH, "floor": "100 mm concrete over the slab resistance",
                        "mass": MASS, "vent": VENT,
                        "vent_month_mean_c": VENT_MEAN_C, "shade_month_mean_c": SHADE_MEAN_C,
                        "ground": "EPW monthly ground temperatures (shallowest depth)"},
        "weather": "TMYx 2011-2025 from climate.onebuilding.org (Lawrie and Crawley); not redistributed",
        "cities": sorted(by_key.values(), key=lambda c: (-c["lat"], c["key"])),
    }
    index_path.write_text(json.dumps(index, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(results)} cities to {OUT}")
    return 0 if len(results) == len(keys) else 1


if __name__ == "__main__":
    sys.exit(main())
