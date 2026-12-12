"""Tune the four Greenhouse Lab parts together for Studio 01 (coordinate descent).

Goal (kept simple on purpose):
  minimise   hot_h + cold_h   the Sunspace's hours outside 5-35 C over the whole year
  subject to Studio heating + cooling (whole year, kWh) <= the As drawn model (b0s0v0x0)
  tie-breaks more hours in the 10-30 C band (a difference under 10 h counts as a tie, so one stray
             hour never outweighs a real energy saving), then lower Studio heating + cooling

Search: coordinate descent (each input in turn is tried at every value in its list with the others
held, and the best value is kept), at least two full rounds, then a small local grid around the best
point. Three results are compared: (a) the previous calendar optimum, (b) the best fully automatic
setting (shade_control automatic, vent season_mode all_year, exchange_season all_year, so no
calendar dates anywhere) and (c) the overall best over every choice. The profile written to the
JSON is (b) unless --profile says otherwise. Every evaluated point is cached by a hash
of its settings (and of the seed model, weather file and measure code) and logged to
tools/models/optimize-log.csv, so a rerun costs nothing. The chosen settings are re-run as the 16
on/off combinations and written to web/data/models/studio-01-optimized.json.

It reuses run_scenarios.py for the OSW, the run and the SQL metrics.

Usage:
  python tools/models/optimize.py --openstudio PATH/openstudio.exe --epw RASHT.epw --out SCRATCH_DIR [--jobs 5]
Another climate or building: change --epw (and SEED in run_scenarios.py) and write elsewhere with
--json and --log. Python standard library only.
"""
import argparse
import concurrent.futures
import csv
import hashlib
import itertools
import json
import math
import shutil
import sqlite3
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_scenarios as rs  # noqa: E402

ROOT = rs.ROOT
JSON_OUT = ROOT / "web" / "data" / "models" / "studio-01-optimized.json"
LOG_OUT = ROOT / "tools" / "models" / "optimize-log.csv"
BAND_TIE_H = 10      # band hours within this many hours count as equal, so one stray hour never beats real energy savings
VENT_GROSS_M2 = 4.5  # East Vent gross glass area; the opening fraction follows the clear area

# name -> (values, English label, Persian label). Order is the order of the descent.
SPACE = {
    "shade_ctl": (["schedule", 24, 26, 28, 30, 32, "automatic"], "Shade control (schedule, setpoint in C, or automatic)", "کنترل سایه‌بان (برنامه، دمای تنظیم به سانتی‌گراد، یا خودکار)"),
    "shade_auto_set": ([22.0, 24.0, 26.0, 28.0, 30.0], "Automatic shade closes above sunspace (C)", "سایه‌بان خودکار بالای این دمای گلخانه پایین می‌آید (°C)"),
    "shade_need": ([20.0, 21.0, 22.0, 23.0, 24.0, 25.0, 26.0], "Room needs the sun below (C)", "اتاق زیر این دما به گرمای آفتاب نیاز دارد (°C)"),
    "shade_hard": ([30.0, 32.0, 34.0], "Automatic shade always closes above (C)", "سایه‌بان خودکار بالای این دما همیشه بسته می‌شود (°C)"),
    "shade_db": ([0.0, 0.5, 1.0, 2.0], "Automatic shade deadband (C)", "نوار مرده سایه‌بان خودکار (°C)"),
    "shade_min": ([0.0, 15.0, 30.0, 60.0], "Automatic shade minimum minutes before reopening", "حداقل دقیقه تا باز شدن دوباره سایه‌بان خودکار"),
    "shade_season": (["03-23..10-31", "05-01..09-30", "04-01..10-15", "02-15..11-15", "01-01..12-31"], "Shade season", "فصل سایه‌بان"),
    "shade_hours": (["9-17", "0-24"], "Shade hours", "ساعت‌های سایه‌بان"),
    "shade_trans": ([0.1, 0.2, 0.3], "Shade solar transmittance", "عبور خورشیدی سایه‌بان"),
    "barrels": ([0, 2, 4, 6, 8], "Water barrels (200 L each)", "تعداد بشکهٔ آب (هر کدام ۲۰۰ لیتر)"),
    "vent_mode": (["dates", "all_year"], "Vent season mode (dates or all year)", "نوع فصل دریچه (تاریخ یا تمام سال)"),
    "vent_season": (["06-01..09-30", "03-01..10-31", "02-01..11-30", "01-01..12-31"], "Vent season", "فصل دریچهٔ تابستانی"),
    "vent_keep": ([False, True], "Vent stays shut while the room needs heat", "دریچه تا وقتی اتاق به گرما نیاز دارد بسته می‌ماند"),
    "vent_threshold": ([24.0, 26.0, 28.0], "Vent opens above (C)", "دمای باز شدن دریچه (°C)"),
    "vent_area": ([1.125, 2.25, 3.375], "Vent clear area (m2)", "مساحت باز دریچه (m²)"),
    "vent_min_out": ([-100.0, 5.0, 10.0], "Vent stays shut below outdoor (C)", "دریچه زیر این دمای بیرون بسته می‌ماند (°C)"),
    "exch_on": ([False, True], "Winter exchange on", "تبادل هوای زمستانی روشن"),
    "exch_flow": ([0.1, 0.15, 0.3, 0.5], "Exchange flow (m3/s)", "دبی تبادل هوا (m³/s)"),
    "exch_delta": ([1.0, 2.0, 3.0], "Exchange needs sunspace warmer by (C)", "گرمایی که گلخانه باید بیشتر باشد (°C)"),
    "exch_max": ([22.0, 23.0, 24.0, 25.0, 26.0], "Exchange stops above room (C)", "توقف تبادل بالای دمای اتاق (°C)"),
    "exch_mode": (["dates", "all_year"], "Exchange season mode (dates or all year)", "نوع فصل تبادل (تاریخ یا تمام سال)"),
    "exch_season": (["11-01..03-15", "10-15..04-15"], "Exchange season", "فصل تبادل هوا"),
}
ORDER = list(SPACE)
EXCH_SUB = ("exch_flow", "exch_delta", "exch_max", "exch_mode", "exch_season")
AUTO_SUB = ("shade_auto_set", "shade_need", "shade_hard", "shade_db", "shade_min")
START = {"shade_ctl": "schedule", "shade_auto_set": 26.0, "shade_need": 22.0, "shade_hard": 32.0, "shade_db": 1.0, "shade_min": 30.0,
         "shade_season": "03-23..10-31", "shade_hours": "9-17", "shade_trans": 0.1,
         "barrels": 2, "vent_mode": "dates", "vent_season": "06-01..09-30", "vent_keep": False,
         "vent_threshold": 26.0, "vent_area": 1.125,
         "vent_min_out": -100.0, "exch_on": True, "exch_flow": 0.15, "exch_delta": 2.0, "exch_max": 24.0,
         "exch_mode": "dates", "exch_season": "11-01..03-15"}
# Inputs added with the automatic controls. Rows logged before them have the defaults below.
NEW_DEFAULTS = {n: START[n] for n in ("shade_auto_set", "shade_need", "shade_hard", "shade_db", "shade_min", "vent_mode", "vent_keep", "exch_mode")}
# The calendar optimum found before the automatic controls existed (the previous Optimized profile).
CALENDAR = dict(START, shade_ctl=24, shade_season="03-23..10-31", shade_hours="0-24", shade_trans=0.1, barrels=8,
                vent_season="01-01..12-31", vent_threshold=28.0, vent_area=3.375, vent_min_out=-100.0,
                exch_on=True, exch_flow=0.5, exch_delta=1.0, exch_max=26.0, exch_season="10-15..04-15")
# Fully automatic: no calendar date is used by the shade, the vent or the exchange.
AUTOMATIC = {"shade_ctl": "automatic", "vent_mode": "all_year", "exch_on": True, "exch_mode": "all_year"}
GRID = ("shade_ctl", "shade_auto_set", "barrels", "vent_threshold", "shade_trans", "exch_max")  # local grid: one step either side
# Hash of the measure code before the automatic controls. Runs of points that use none of the new
# options give the same result with the new code, so their cached rows stay valid.
LEGACY_CODE = ("6ae359992a0d9dda287dff936124b0f3ed4bbe06|e2a6586f49d34ec1572d8e2542d80bc58125afbd|"
               "a5c23dfe4c0f9431c2f8c7d6000cf91f6c62dbcf|4d90997baddd337598f3ba8f72cebae18e41f7dc|"
               "4d43bd8a490759f0ac0bc110b5cb5cd1a2464efd")

METRICS = ["hot_h", "cold_h", "band_h", "peak_c", "min_c", "mean_c", "heat_kwh", "cool_kwh", "exchange_h"]
BLOCKS = ("year", "winter", "summer")
COLUMNS = (["n", "phase", "hash", "key"] + ORDER + ["glass_m2", "peak_at"]
           + ["%s_%s" % (b, m) for b in BLOCKS for m in METRICS])


def valid(p):
    # a year-round shade only makes sense when the temperature (or the automatic rule) decides when it is down
    if p["shade_season"] == "01-01..12-31" and p["shade_ctl"] == "schedule":
        return False
    return not (p["shade_ctl"] == "automatic" and p["shade_hard"] <= p["shade_auto_set"])


def inactive(name, p):
    """True when `name` changes nothing for the other settings in p."""
    auto = p["shade_ctl"] == "automatic"
    if name in AUTO_SUB:
        return not auto
    if name in ("shade_season", "shade_hours"):
        return auto
    if name == "vent_season":
        return p["vent_mode"] == "all_year"
    if name == "vent_keep":
        return not p["exch_on"]
    if name in EXCH_SUB:
        if not p["exch_on"]:
            return True
        return name == "exch_season" and p["exch_mode"] == "all_year"
    return False


def key_of(p):
    return "b%ds1v1x%d" % (1 if p["barrels"] > 0 else 0, 1 if p["exch_on"] else 0)


def to_cfg(p):
    """Measure arguments of the four parts for one point."""
    auto = p["shade_ctl"] == "automatic"
    hours = [0, 24] if auto else [int(x) for x in p["shade_hours"].split("-")]
    s0, s1 = ("01-01", "12-31") if auto else p["shade_season"].split("..")
    v0, v1 = ("01-01", "12-31") if p["vent_mode"] == "all_year" else p["vent_season"].split("..")
    e0, e1 = ("01-01", "12-31") if p["exch_mode"] == "all_year" else p["exch_season"].split("..")
    temp = p["shade_ctl"] not in ("schedule", "automatic")
    shade = dict(rs.SHADE, solar_transmittance=p["shade_trans"], summer_start=s0, summer_end=s1,
                 shade_start_hour=hours[0], shade_end_hour=hours[1],
                 shade_control="automatic" if auto else "temperature" if temp else "schedule",
                 shade_setpoint_c=p["shade_auto_set"] if auto else float(p["shade_ctl"]) if temp else 27.0)
    if auto:
        shade.update(room_heat_need_c=p["shade_need"], shade_hard_limit_c=p["shade_hard"],
                     shade_deadband_c=p["shade_db"], shade_min_minutes=p["shade_min"])
    vent = dict(rs.VENT, clear_area_m2=p["vent_area"], fraction=round(p["vent_area"] / VENT_GROSS_M2, 4),
                threshold=p["vent_threshold"], min_outdoor_c=p["vent_min_out"], start_date=v0, end_date=v1)
    if p["vent_mode"] == "all_year":
        vent.update(season_mode="all_year")
    if p["vent_keep"]:
        vent.update(keep_heat_for_room=True, keep_heat_below_c=22.0)
    exch = dict(rs.EXCHANGE, exchange_flow_m3s=p["exch_flow"], exchange_delta_c=p["exch_delta"],
                exchange_max_c=p["exch_max"], winter_start=e0, winter_end=e1)
    if p["exch_mode"] == "all_year":
        exch.update(exchange_season="all_year")
    barrels = dict(rs.MASS, count=p["barrels"] or rs.MASS["count"])
    return {"barrels": barrels, "shade": shade, "vent": vent, "exchange": exch}


def canon(p, key):
    """The settings that really matter for `key` (a part that is off contributes nothing).
    Returns (settings, uses_new): uses_new is True when any of the automatic options is in play."""
    b, s, v, x = (int(key[i]) for i in (1, 3, 5, 7))
    names = ["barrels"] if b else []
    new = False
    if s:
        if p["shade_ctl"] == "automatic":
            # the deadband and minimum time are part of the key only when they differ from the measure defaults,
            # so rows simulated with the defaults stay valid
            names += ["shade_ctl", "shade_trans", "shade_auto_set", "shade_need", "shade_hard"]
            if (p["shade_db"], p["shade_min"]) != (1.0, 30.0):
                names += ["shade_db", "shade_min"]
            new = True
        else:
            names += ["shade_ctl", "shade_season", "shade_hours", "shade_trans"]
    if v:
        names += ["vent_threshold", "vent_area", "vent_min_out"]
        if p["vent_mode"] == "all_year":
            names.append("vent_mode")
            new = True
        else:
            names.append("vent_season")
        if p["vent_keep"] and x:
            names.append("vent_keep")
            new = True
    if x:
        names += ["exch_flow", "exch_delta", "exch_max"]
        if p["exch_mode"] == "all_year":
            names.append("exch_mode")
            new = True
        else:
            names.append("exch_season")
    return {"key": key, **{n: p[n] for n in names}}, new


def file_hash(path):
    return hashlib.sha1(Path(path).read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def peak_at(sql):
    con = sqlite3.connect("file:%s?mode=ro" % sql.as_posix(), uri=True)
    try:
        row = con.execute("""
            SELECT t.Month, t.Day, t.Hour, r.Value
            FROM ReportData r
            JOIN ReportDataDictionary d ON d.ReportDataDictionaryIndex = r.ReportDataDictionaryIndex
            JOIN Time t ON t.TimeIndex = r.TimeIndex
            JOIN EnvironmentPeriods e ON e.EnvironmentPeriodIndex = t.EnvironmentPeriodIndex
            WHERE d.Name = 'Zone Mean Air Temperature' AND UPPER(d.KeyValue) = 'SUNSPACE'
              AND d.ReportingFrequency = 'Hourly' AND e.EnvironmentType = 3 AND t.WarmupFlag = 0
            ORDER BY r.Value DESC, t.TimeIndex LIMIT 1""").fetchone()
    finally:
        con.close()
    return "%02d-%02d %02d:00" % (row[0], row[1], row[2])


def rank_key(res, limit, hours_tie=0):
    y = res["year"]
    energy = round(y["heat_kwh"] + y["cool_kwh"], 1)
    over = max(0.0, round(energy - limit, 1))
    hours = y["hot_h"] + y["cold_h"]
    if hours_tie:
        hours //= hours_tie  # hours in the same bucket count as equal (default 0: every hour counts)
    return (over > 0, over, hours, -round(y["band_h"] / BAND_TIE_H), energy)


class Study:
    def __init__(self, cli, epw, out, jobs, log_path, keep):
        self.cli, self.epw, self.out, self.jobs, self.keep = cli, Path(epw).resolve(), Path(out).resolve(), jobs, keep
        self.log_path = Path(log_path)
        self.fingerprint_legacy = file_hash(self.epw) + "|" + LEGACY_CODE
        self.fingerprint = "|".join([file_hash(self.epw)] + [file_hash(ROOT / f) for f in (
            "site/Studio-01.osm", "persian_sunspace/retrofit.rb", "measures/persian_sunspace_retrofit/measure.rb",
            "measures/greenhouse_window_control/measure.rb", "measures/greenhouse_performance_report/measure.rb")])
        self.lock = threading.Lock()
        self.rows = []     # ordered log rows (dicts)
        self.cache = {}    # hash -> result
        self.executed = 0
        self.limit = None
        self.hours_tie = 0
        self.load_log()

    def hash(self, p, key):
        settings, new = canon(p, key)
        text = (self.fingerprint if new else self.fingerprint_legacy) + json.dumps(settings, sort_keys=True)
        return hashlib.sha1(text.encode()).hexdigest()[:12]

    # ---- log / cache -------------------------------------------------------------------
    def load_log(self):
        if not self.log_path.exists():
            return
        with open(self.log_path, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                for n, default in NEW_DEFAULTS.items():
                    row[n] = row.get(n) or str(default)  # logged before the automatic options existed
                res = {b: {m: (int(row["%s_%s" % (b, m)]) if m.endswith("_h") else float(row["%s_%s" % (b, m)]))
                           for m in METRICS} for b in BLOCKS}
                self.cache[row["hash"]] = {"hash": row["hash"], "key": row["key"], "glass_m2": float(row["glass_m2"]),
                                           "peak_at": row["peak_at"], **res}
                self.rows.append(row)

    def save_log(self):
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        with open(self.log_path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS, lineterminator="\n")
            w.writeheader()
            for row in self.rows:
                w.writerow({c: row.get(c, "") for c in COLUMNS})

    # ---- evaluation --------------------------------------------------------------------
    def simulate(self, p, key, h):
        cfg = to_cfg(p)
        folder = self.out / "runs" / h
        _, sql = rs.run_one(self.cli, self.epw, folder, key, False, cfg)
        result, glass = rs.metrics(sql)
        when = peak_at(sql)
        res = {b: rs.rounded(result[b]) for b in BLOCKS}
        for b in BLOCKS:
            for v in res[b].values():
                if not math.isfinite(v):
                    raise ValueError("non-finite metric in %s" % h)
        if not self.keep:
            shutil.rmtree(folder, ignore_errors=True)
        return {"hash": h, "key": key, "glass_m2": round(glass, 3), "peak_at": when, **res}

    def evaluate(self, jobs_list, phase):
        """jobs_list: [(point, key)]. Returns results in order; unseen hashes are simulated in parallel."""
        todo = {}
        hashes = []
        for p, key in jobs_list:
            h = self.hash(p, key)
            hashes.append(h)
            if h not in self.cache and h not in todo:
                todo[h] = (p, key)
        if todo:
            t0 = time.time()
            with concurrent.futures.ThreadPoolExecutor(max_workers=self.jobs) as pool:
                futures = {pool.submit(self.simulate, p, key, h): h for h, (p, key) in todo.items()}
                for fut in concurrent.futures.as_completed(futures):
                    h = futures[fut]
                    res = fut.result()
                    p, key = todo[h]
                    with self.lock:
                        self.cache[h] = res
                        self.executed += 1
                        row = {"n": len(self.rows) + 1, "phase": phase, "hash": h, "key": key,
                               "glass_m2": res["glass_m2"], "peak_at": res["peak_at"]}
                        row.update({n: p[n] for n in ORDER})
                        for b in BLOCKS:
                            for m in METRICS:
                                row["%s_%s" % (b, m)] = res[b][m]
                        self.rows.append(row)
                        self.save_log()
            print("  %d new runs in %.0f s (%s)" % (len(todo), time.time() - t0, phase), flush=True)
        return [self.cache[h] for h in hashes]

    def score(self, res):
        return rank_key(res, self.limit, self.hours_tie)


def describe(p, q):
    return {n: [p[n], q[n]] for n in ORDER if p[n] != q[n]}


def summary(res):
    y = res["year"]
    return {"hot_cold_h": y["hot_h"] + y["cold_h"], "band_h": y["band_h"],
            "energy_kwh": round(y["heat_kwh"] + y["cool_kwh"], 1)}


def descend(st, start, max_rounds, history, fixed=None, label="coordinate descent", start_label=None):
    """Coordinate descent. `fixed` ({name: value}) holds those inputs at a value for the whole search."""
    fixed = fixed or {}
    best = dict(start, **fixed)
    best_res = st.evaluate([(best, key_of(best))], "start")[0]
    if start_label:
        history.append(dict(round=len(history), label=start_label, **summary(best_res), changed={}))
    rounds = 0
    while rounds < max_rounds:
        rounds += 1
        before = dict(best)
        for name in ORDER:
            if name in fixed or inactive(name, best):
                continue
            cands = []
            for v in SPACE[name][0]:
                if v == best[name]:
                    continue
                q = dict(best, **{name: v})
                if valid(q):
                    cands.append(q)
            if not cands:
                continue
            results = st.evaluate([(q, key_of(q)) for q in cands], "%s round %d %s" % (label, rounds, name))
            top = min(zip(cands, results), key=lambda t: st.score(t[1]))
            if st.score(top[1]) < st.score(best_res):
                best, best_res = top[0], top[1]
        history.append(dict(round=len(history), label="%s round %d" % (label, rounds), **summary(best_res),
                            changed=describe(before, best)))
        print("%s round %d: %s" % (label, rounds, summary(best_res)), flush=True)
        if rounds >= 2 and best == before:
            break
    return best, best_res


def neighbours(name, value):
    values = SPACE[name][0]
    i = values.index(value)
    return [values[j] for j in (i - 1, i, i + 1) if 0 <= j < len(values)]


def local_grid(st, best, best_res, history, fixed=None, label="local grid"):
    fixed = fixed or {}
    before = dict(best)
    names = [n for n in GRID if n not in fixed and not inactive(n, best)]
    pts = []
    for combo in itertools.product(*[neighbours(n, best[n]) for n in names]):
        q = dict(best, **dict(zip(names, combo)))
        if valid(q):
            pts.append(q)
    results = st.evaluate([(q, key_of(q)) for q in pts], label)
    top = min(zip(pts, results), key=lambda t: st.score(t[1]))
    if st.score(top[1]) < st.score(best_res):
        best, best_res = top[0], top[1]
    history.append(dict(round=len(history), label="%s around the best point (%d points)" % (label, len(pts)),
                        **summary(best_res), changed=describe(before, best)))
    print("%s: %s" % (label, summary(best_res)), flush=True)
    return best, best_res


def sensitivity(st, best, best_res):
    out = []
    bs = summary(best_res)
    for name in ORDER:
        if inactive(name, best):
            continue
        alts = [dict(best, **{name: v}) for v in SPACE[name][0] if v != best[name]]
        alts = [q for q in alts if valid(q)]
        if not alts:
            continue
        results = st.evaluate([(q, key_of(q)) for q in alts], "sensitivity %s" % name)
        pairs = sorted(zip(alts, results), key=lambda t: st.score(t[1]))

        def entry(pair):
            q, r = pair
            s = summary(r)
            return {"value": q[name], "feasible": not st.score(r)[0],
                    "hot_cold_h": s["hot_cold_h"] - bs["hot_cold_h"], "band_h": s["band_h"] - bs["band_h"],
                    "energy_kwh": round(s["energy_kwh"] - bs["energy_kwh"], 1),
                    "peak_c": round(r["year"]["peak_c"] - best_res["year"]["peak_c"], 1)}
        out.append({"param": name, "label_en": SPACE[name][1], "label_fa": SPACE[name][2], "best": best[name],
                    "next_best": entry(pairs[0]), "worst": entry(pairs[-1])})
    out.sort(key=lambda e: (-abs(e["next_best"]["hot_cold_h"]), -abs(e["next_best"]["band_h"]), -abs(e["next_best"]["energy_kwh"])))
    for i, e in enumerate(out, 1):
        e["rank"] = i
    return out


def settings_block(p):
    cfg = to_cfg(p)
    return {"barrels": cfg["barrels"], "shade": cfg["shade"], "vent": cfg["vent"], "exchange": cfg["exchange"]}


def is_automatic(p):
    return all(p[k] == v for k, v in AUTOMATIC.items())


def search(st, start, history_label, fixed=None, max_rounds=4):
    """Descent plus local grid; returns (best, result, history entries)."""
    hist = []
    best, res = descend(st, start, max_rounds, hist, fixed, label=history_label)
    best, res = local_grid(st, best, res, hist, fixed, label=history_label + " grid")
    return best, res, hist


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--openstudio", required=True)
    ap.add_argument("--epw", required=True)
    ap.add_argument("--out", required=True, help="scratch directory for the runs")
    ap.add_argument("--jobs", type=int, default=5)
    ap.add_argument("--json", default=str(JSON_OUT))
    ap.add_argument("--log", default=str(LOG_OUT))
    ap.add_argument("--max-rounds", type=int, default=4)
    ap.add_argument("--profile", choices=("automatic", "best", "calendar"), default="automatic",
                    help="which result becomes the Optimized profile (default: the fully automatic one)")
    ap.add_argument("--hours-tie", type=int, default=0, help="hot + cold hours in the same bucket of this many hours count as equal (default 0: exact)")
    ap.add_argument("--keep-runs", action="store_true", help="keep each run folder (large)")
    a = ap.parse_args()
    st = Study(a.openstudio, a.epw, a.out, a.jobs, a.log, a.keep_runs)
    st.hours_tie = a.hours_tie

    drawn_p = dict(START)
    asdrawn = st.evaluate([(drawn_p, "b0s0v0x0")], "reference as drawn")[0]
    st.limit = round(asdrawn["year"]["heat_kwh"] + asdrawn["year"]["cool_kwh"], 1)
    print("constraint: Studio heating + cooling <= %.1f kWh" % st.limit, flush=True)
    refs = {"b0s0v0x0": asdrawn}
    for key in ("b1s1v1x0", "b1s1v1x1"):
        refs[key] = st.evaluate([(dict(START), key)], "reference tutorial")[0]

    tutorial_scen = json.loads((ROOT / "web/data/models/studio-01-scenarios.json").read_text(encoding="utf-8"))["scenarios"]
    for k in refs:  # the optimizer's own tutorial runs must reproduce the published scenarios
        for blk in BLOCKS:
            if refs[k][blk] != tutorial_scen[k][blk]:
                raise RuntimeError("tutorial reference %s differs from studio-01-scenarios.json (%s)" % (k, blk))
    print("tutorial references reproduce studio-01-scenarios.json", flush=True)

    # (a) the previous calendar optimum, re-evaluated from the cache.
    cal = dict(CALENDAR)
    cal_res = st.evaluate([(cal, key_of(cal))], "calendar optimum")[0]
    # (b) the best fully automatic setting, searched with the three automatic switches held.
    auto_start = dict(CALENDAR, **AUTOMATIC)
    auto_best, auto_res, auto_hist = search(st, auto_start, "automatic coordinate descent", AUTOMATIC, a.max_rounds)
    # (c) the overall best: the calendar optimum and the automatic best are both used as starting points.
    free_a, free_a_res, free_a_hist = search(st, cal, "free coordinate descent", None, a.max_rounds)
    free_b, free_b_res, free_b_hist = search(st, auto_best, "free-from-automatic coordinate descent", None, a.max_rounds)
    cands = [(cal, cal_res, []), (auto_best, auto_res, auto_hist), (free_a, free_a_res, free_a_hist), (free_b, free_b_res, free_b_hist)]
    over_best, over_res, over_hist = min(cands, key=lambda t: st.score(t[1]))
    alt = {"calendar": (cal, cal_res), "automatic": (auto_best, auto_res), "best": (over_best, over_res)}
    for name, (p, r) in alt.items():
        print("%-9s %s  year %s" % (name, summary(r), {k: p[k] for k in ORDER if not inactive(k, p)}), flush=True)

    best, best_res = alt[a.profile]
    history = [dict(round=0, label="tutorial start (b1s1v1x1)", **summary(refs["b1s1v1x1"]), changed={}),
               dict(round=1, label="previous calendar optimum (coordinate descent, Optimized profile before the automatic controls)",
                    **summary(cal_res), changed=describe(START, cal))]
    if a.profile != "calendar":
        hist = auto_hist if a.profile == "automatic" else over_hist
        for h in hist:
            history.append(dict(h, round=len(history)))
    sens = sensitivity(st, best, best_res)

    # The 16 on/off combinations at the chosen settings. A barrels switch needs a barrel count;
    # when the best count is 0 the switch uses the tutorial's 2 barrels.
    keys = rs.keys()
    sc = st.evaluate([(best, k) for k in keys], "final 16")
    scenarios = {k: {b: r[b] for b in BLOCKS} for k, r in zip(keys, sc)}
    glass = {r["glass_m2"] for k, r in zip(keys, sc) if k[3] == "1"}
    if len(glass) != 1 or 0 in glass:
        raise RuntimeError("shaded glass area not found or inconsistent: %s" % sorted(glass))
    peaks = {k: r["peak_at"] for k, r in zip(keys, sc)}

    chosen = settings_block(best)
    parts = rs.parts_block(chosen, glass.pop())
    parts["shade"]["control"] = chosen["shade"]["shade_control"]
    parts["shade"]["setpoint_c"] = chosen["shade"]["shade_setpoint_c"]
    if chosen["shade"]["shade_control"] == "automatic":
        parts["shade"].update(room_heat_need_c=chosen["shade"]["room_heat_need_c"],
                              hard_limit_c=chosen["shade"]["shade_hard_limit_c"], deadband_c=chosen["shade"]["shade_deadband_c"],
                              min_minutes=chosen["shade"]["shade_min_minutes"], year_round=True)
    parts["vent"]["min_outdoor_c"] = chosen["vent"]["min_outdoor_c"]
    parts["vent"]["season_mode"] = chosen["vent"].get("season_mode", "dates")
    parts["vent"]["keep_heat_for_room"] = bool(chosen["vent"].get("keep_heat_for_room", False))
    if parts["vent"]["keep_heat_for_room"]:
        parts["vent"]["keep_heat_below_c"] = chosen["vent"]["keep_heat_below_c"]
    parts["exchange"]["season"] = chosen["exchange"].get("exchange_season", "dates")

    def when_on(k):
        return scenarios[k]["year"]
    tradeoffs = {}
    if best["exch_on"]:
        tradeoffs = {
            "shade_heating_kwh": round(when_on("b1s1v1x1")["heat_kwh"] - when_on("b1s0v1x1")["heat_kwh"], 1),
            "shade_studio_energy_kwh": round(sum(when_on("b1s1v1x1")[m] for m in ("heat_kwh", "cool_kwh"))
                                             - sum(when_on("b1s0v1x1")[m] for m in ("heat_kwh", "cool_kwh")), 1),
            "exchange_hot_h": when_on("b1s1v1x1")["hot_h"] - when_on("b1s1v1x0")["hot_h"],
            "exchange_cold_h": when_on("b1s1v1x1")["cold_h"] - when_on("b1s1v1x0")["cold_h"],
            "vent_cold_h": when_on("b1s1v1x1")["cold_h"] - when_on("b1s1v0x1")["cold_h"],
            "vent_heating_kwh": round(when_on("b1s1v1x1")["heat_kwh"] - when_on("b1s1v0x1")["heat_kwh"], 1),
        }
    document = {
        "model": "studio-01",
        "weather": "TMYx 2011-2025 Rasht.Intl.AP 407190",
        "engine": "OpenStudio 3.11 / EnergyPlus 25.2",
        "limits": {"high_c": rs.HIGH_C, "low_c": rs.LOW_C, "band_c": list(rs.BAND_C)},
        "seasons": rs.SEASONS,
        "objective": {
            "hours_tie": a.hours_tie,
            "en": ("Fewest hours in the year when the Sunspace is outside the 5 to 35 C plant-safe range (hot hours plus cold hours), "
                   "as long as the Studio's whole-year heating plus cooling does not exceed the As drawn model's. "
                   "Ties go to more hours in the 10 to 30 C band (differences under 10 hours count as equal), then to lower Studio heating plus cooling."),
            "fa": ("کمترین تعداد ساعت‌های سال که دمای گلخانه بیرون از بازهٔ ایمن گیاه، یعنی ۵ تا ۳۵ درجه، است (ساعت‌های گرم و سرد با هم)، "
                   "به شرط آنکه گرمایش و سرمایش استودیو در کل سال از مدل «همان‌طور که کشیده شده» بیشتر نشود. "
                   "اگر برابر بودند، ساعت‌های بیشتر در بازهٔ ۱۰ تا ۳۰ درجه (اختلاف کمتر از ۱۰ ساعت برابر حساب می‌شود) و بعد انرژی کمتر برنده است."),
            "constraint_kwh": st.limit,
            "constraint_from": "b0s0v0x0",
        },
        "method": {"name": "coordinate descent", "rounds": max(h["round"] for h in history if "descent" in h["label"] and "grid" not in h["label"]),
                   "unique_runs": len(st.rows), "weather_file": Path(a.epw).name, "profile": a.profile,
                   "automatic": is_automatic(best)},
        "choice": {n: best[n] for n in ORDER},
        "settings": chosen,
        "parts": parts,
        "history": history,
        "sensitivity": sens,
        "tradeoffs": tradeoffs,
        "alternatives": {name: {"choice": {n: p[n] for n in ORDER}, "automatic": is_automatic(p),
                                **{b: r[b] for b in BLOCKS}, "peak_at": r["peak_at"]}
                         for name, (p, r) in alt.items()},
        "reference": {k: {**{b: refs[k][b] for b in BLOCKS}, "peak_at": refs[k]["peak_at"]} for k in refs},
        "peak_at": peaks,
        "scenarios": scenarios,
    }
    path = Path(a.json)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print("unique simulations:", len(st.rows), "(run now: %d)" % st.executed)
    print("best:", best)
    print("tradeoffs:", tradeoffs)
    print("wrote", path)


if __name__ == "__main__":
    sys.exit(main())
