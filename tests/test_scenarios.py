import itertools
import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
METRICS = ["hot_h", "cold_h", "band_h", "peak_c", "min_c", "mean_c", "heat_kwh", "cool_kwh", "exchange_h"]


class ScenarioData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = ROOT / "web/data/models/studio-01-scenarios.json"
        if not path.exists():
            raise unittest.SkipTest("web/ not present: Windows bundle")
        cls.data = json.loads(path.read_text(encoding="utf-8"))

    def test_header(self):
        d = self.data
        self.assertEqual(d["model"], "studio-01")
        self.assertEqual(d["limits"], {"high_c": 35, "low_c": 5, "band_c": [10, 30]})
        self.assertEqual(set(d["parts"]), {"barrels", "shade", "vent", "exchange"})
        self.assertGreater(d["parts"]["shade"]["glass_m2"], 0)

    def test_sixteen_keys(self):
        expected = {"b%ds%dv%dx%d" % c for c in itertools.product((0, 1), repeat=4)}
        self.assertEqual(set(self.data["scenarios"]), expected)

    def test_metrics_present_and_finite(self):
        for key, scenario in self.data["scenarios"].items():
            self.assertEqual(set(scenario), {"year", "winter", "summer"}, key)
            for period, block in scenario.items():
                self.assertEqual(set(block), set(METRICS), (key, period))
                for name, value in block.items():
                    self.assertTrue(isinstance(value, (int, float)) and math.isfinite(value), (key, period, name))
                    if name.endswith("_h"):
                        self.assertIsInstance(value, int)

    def test_seasons_within_year(self):
        for key, scenario in self.data["scenarios"].items():
            year = scenario["year"]
            for season in ("winter", "summer"):
                block = scenario[season]
                for name in ("hot_h", "cold_h", "band_h", "exchange_h"):
                    self.assertLessEqual(block[name], year[name], (key, season, name))
                for name in ("heat_kwh", "cool_kwh"):
                    self.assertLessEqual(block[name], year[name] + 0.05, (key, season, name))
                self.assertLessEqual(block["peak_c"], year["peak_c"], (key, season))
                self.assertGreaterEqual(block["min_c"], year["min_c"], (key, season))

    def test_exchange_only_when_on(self):
        for key, scenario in self.data["scenarios"].items():
            self.assertEqual(scenario["year"]["exchange_h"] > 0, key.endswith("x1"), key)

    def test_run_four_matches_annual_json(self):
        annual = json.loads((ROOT / "site/annual.json").read_text(encoding="utf-8"))
        period = annual["periods"][0]
        sun = next(z for z in period["zones"] if z["name"] == "SUNSPACE")
        studio = next(z for z in period["zones"] if z["name"] == "STUDIO")
        year = self.data["scenarios"]["b1s1v1x0"]["year"]
        self.assertEqual(year["hot_h"], sum(t > 35 for t in sun["temp"]))
        self.assertAlmostEqual(year["peak_c"], max(sun["temp"]), places=1)
        self.assertAlmostEqual(year["heat_kwh"], sum(studio["heat"]), delta=0.06)
        self.assertAlmostEqual(year["cool_kwh"], sum(studio["cool"]), delta=0.06)


if __name__ == "__main__":
    unittest.main()
