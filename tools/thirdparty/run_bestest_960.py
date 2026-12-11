"""Run Greenhouse Lab on BESTEST Case 960 without and with the model measures.

  python tools/thirdparty/run_bestest_960.py --openstudio PATH --osm Bestest_Geo_Sunspace.osm --epw denver.epw
Prints the Performance Report outputs of both runs as JSON.
"""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

REPORT = {"measure_dir_name": "greenhouse_performance_report",
          "arguments": {"minimum_c": 5, "maximum_c": 35, "focus_zone": "Sunspace", "room_zone": "Back zone",
                        "room_minimum_c": 20, "room_maximum_c": 27}}
WITH = [
    {"measure_dir_name": "persian_sunspace_retrofit",
     "arguments": {"sunspace_zone": "Sunspace", "mass_type": "water", "count": 4, "liters_each": 200,
                   "diameter_m": 0.58, "seasonal_shade": True, "summer_start": "05-01", "summer_end": "09-30",
                   "shade_start_hour": 9, "shade_end_hour": 17}},
    {"measure_dir_name": "greenhouse_window_control",
     "arguments": {"window": "Sunspace vent", "fraction": 0.5, "threshold": 26, "delta": 1, "height": 1,
                   "wind_limit": 12, "start_date": "04-01", "end_date": "10-31"}},
    REPORT,
]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--openstudio", required=True)
    p.add_argument("--osm", required=True, type=Path)
    p.add_argument("--epw", required=True, type=Path)
    p.add_argument("--work", type=Path, default=ROOT / "tools" / "thirdparty" / "runs")
    p.add_argument("--water-mixing", choices=["solid", "mixed"], help="Thermal Mass and Shade water_mixing")
    p.add_argument("--vent-min-outdoor", type=float, help="Summer Window min_outdoor_c")
    a = p.parse_args()
    if a.water_mixing:
        WITH[0]["arguments"]["water_mixing"] = a.water_mixing
    if a.vent_min_outdoor is not None:
        WITH[1]["arguments"]["min_outdoor_c"] = a.vent_min_outdoor
    shutil.rmtree(a.work, ignore_errors=True)
    a.work.mkdir(parents=True)
    model = a.work / "case960.osm"
    subprocess.run([a.openstudio, str(Path(__file__).with_name("prepare_bestest_960.rb")), str(a.osm), str(model)], check=True)
    results = {}
    for name, steps in (("without", [REPORT]), ("with", WITH)):
        d = a.work / name
        d.mkdir()
        osw = {"seed_file": str(model), "weather_file": str(a.epw.resolve()),
               "measure_paths": [str(ROOT / "measures")], "steps": steps}
        (d / "workflow.osw").write_text(json.dumps(osw, indent=2), encoding="utf-8")
        with open(d / "run.log", "w", encoding="utf-8") as log:
            subprocess.run([a.openstudio, "run", "-w", str(d / "workflow.osw")], stdout=log, stderr=subprocess.STDOUT, check=False)
        out = json.loads((d / "out.osw").read_text(encoding="utf-8"))
        steps_out = {s["measure_dir_name"]: s.get("result", {}) for s in out["steps"]}
        report = steps_out["greenhouse_performance_report"]
        results[name] = {
            "status": out.get("completed_status"),
            "steps": {k: v.get("step_result") for k, v in steps_out.items()},
            "warnings": [w for v in steps_out.values() for w in v.get("step_warnings", [])],
            "values": {v["name"]: v["value"] for v in report.get("step_values", []) if v["name"] not in REPORT["arguments"]},
        }
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
