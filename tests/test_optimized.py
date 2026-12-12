import csv
import itertools
import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
METRICS = ["hot_h", "cold_h", "band_h", "peak_c", "min_c", "mean_c", "heat_kwh", "cool_kwh", "exchange_h"]


def load(name):
    return json.loads((ROOT / "web/data/models" / name).read_text(encoding="utf-8"))


class OptimizedData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.opt = load("studio-01-optimized.json")
        cls.tut = load("studio-01-scenarios.json")

    def test_header_and_objective(self):
        o = self.opt
        self.assertEqual(o["model"], "studio-01")
        self.assertEqual(o["limits"], self.tut["limits"])
        self.assertEqual(set(o["parts"]), {"barrels", "shade", "vent", "exchange"})
        self.assertEqual(set(o["settings"]), {"barrels", "shade", "vent", "exchange"})
        for lang in ("en", "fa"):
            self.assertGreater(len(o["objective"][lang]), 40)
        self.assertAlmostEqual(o["objective"]["constraint_kwh"], 3584.8, places=1)

    def test_sixteen_keys_finite(self):
        expected = {"b%ds%dv%dx%d" % c for c in itertools.product((0, 1), repeat=4)}
        self.assertEqual(set(self.opt["scenarios"]), expected)
        for key, scenario in self.opt["scenarios"].items():
            self.assertEqual(set(scenario), {"year", "winter", "summer"}, key)
            for period, block in scenario.items():
                self.assertEqual(set(block), set(METRICS), (key, period))
                for name, value in block.items():
                    self.assertTrue(isinstance(value, (int, float)) and math.isfinite(value), (key, period, name))

    def test_as_drawn_is_unchanged(self):
        self.assertEqual(self.opt["scenarios"]["b0s0v0x0"], self.tut["scenarios"]["b0s0v0x0"])

    def test_constraint_met(self):
        limit = self.opt["objective"]["constraint_kwh"]
        base = self.tut["scenarios"]["b0s0v0x0"]["year"]
        self.assertAlmostEqual(limit, base["heat_kwh"] + base["cool_kwh"], places=1)
        y = self.opt["scenarios"]["b1s1v1x1"]["year"] if self.opt["choice"]["exch_on"] else self.opt["scenarios"]["b1s1v1x0"]["year"]
        self.assertLessEqual(round(y["heat_kwh"] + y["cool_kwh"], 1), limit + 1e-6)

    def test_not_worse_than_tutorial_on_the_objective(self):
        chosen = "b1s1v1x%d" % (1 if self.opt["choice"]["exch_on"] else 0)
        o = self.opt["scenarios"][chosen]["year"]
        for key in ("b1s1v1x0", "b1s1v1x1"):
            t = self.tut["scenarios"][key]["year"]
            self.assertLessEqual(o["hot_h"] + o["cold_h"], t["hot_h"] + t["cold_h"], key)
        self.assertEqual(self.opt["history"][0]["hot_cold_h"],
                         self.tut["scenarios"]["b1s1v1x1"]["year"]["hot_h"] + self.tut["scenarios"]["b1s1v1x1"]["year"]["cold_h"])
        self.assertLess(self.opt["history"][-1]["hot_cold_h"], self.opt["history"][0]["hot_cold_h"])

    def test_history_and_sensitivity(self):
        self.assertGreaterEqual(len([h for h in self.opt["history"] if "descent" in h["label"]]), 2)
        self.assertTrue(self.opt["sensitivity"])
        for e in self.opt["sensitivity"]:
            self.assertTrue({"param", "best", "next_best", "worst", "rank", "label_en", "label_fa"} <= set(e))
            self.assertTrue(math.isfinite(e["next_best"]["hot_cold_h"]))

    def test_log_matches_run_count(self):
        with open(ROOT / "tools/models/optimize-log.csv", newline="", encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), self.opt["method"]["unique_runs"])
        self.assertLess(len(rows), 250)
        self.assertEqual(len({r["hash"] for r in rows}), len(rows))


if __name__ == "__main__":
    unittest.main()
