"""Tests for persian_sunspace/err_explain.py (offline, stdlib only)."""
import contextlib
import io
import json
import re
import shutil
import sys
import tempfile
import time
import unicodedata
import unittest
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "persian_sunspace"))
import err_explain as ee  # noqa: E402

RULES_PATH = ROOT / "persian_sunspace" / "eplus_err_rules.json"
FIX = ROOT / "tests" / "fixtures" / "err"
PERSIAN = re.compile("[\u0600-\u06ff]")
LEVELS = {"warning", "severe", "fatal"}


def run_cli(*argv):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = ee.main([str(a) for a in argv])
    return code, out.getvalue(), err.getvalue()


class RulesSchema(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(RULES_PATH.read_text(encoding="utf-8"))
        cls.rules = cls.data["rules"]

    def test_top_level(self):
        self.assertTrue(self.data["search"].startswith("https://"))
        self.assertTrue(self.rules)

    def test_ids_unique_kebab(self):
        ids = [r["id"] for r in self.rules]
        self.assertEqual(len(ids), len(set(ids)))
        for i in ids:
            self.assertRegex(i, r"^[a-z0-9]+(-[a-z0-9]+)*$")

    def test_rule_fields(self):
        for r in self.rules:
            rid = r["id"]
            lv = set(r["levels"])
            self.assertTrue(lv and lv <= LEVELS, rid)
            re.compile(r["pattern"], re.IGNORECASE)
            self.assertIsInstance(r["benign"], bool, rid)
            for f in ("title", "explain", "fix"):
                for lg in ("en", "fa"):
                    self.assertTrue(r[f][lg].strip(), f"{rid}.{f}.{lg}")
                self.assertRegex(r[f]["fa"], PERSIAN, f"{rid}.{f}.fa has no Persian")
            for ln in r["links"]:
                self.assertTrue(ln["url"].startswith("https://"), rid)
                self.assertTrue(ln["title"].strip(), rid)
            self.assertTrue(r["examples"], rid)

    def test_ruby_compatible_patterns(self):
        for r in self.rules:
            p = r["pattern"]
            for bad in ("(?P<", "(?<=", "(?<!", "(?<"):
                self.assertNotIn(bad, p, r["id"])
            # Bounded quantifiers only, so a hostile line cannot make matching slow.
            self.assertNotRegex(p, r"(?<!\\)[*+]", r["id"])

    def test_every_example_matches_its_own_rule(self):
        rules = ee.load_rules()
        for r in self.rules:
            for ex in r["examples"]:
                p = ee.parse_text(ex, rules)
                self.assertEqual(len(p.groups), 1, f"{r['id']}: {ex!r}")
                g = next(iter(p.groups.values()))
                self.assertEqual(g["count"], 1)
                self.assertIsNotNone(g["rule"], f"{r['id']}: {ex!r} matched nothing")
                self.assertEqual(g["rule"]["id"], r["id"], f"{r['id']}: {ex!r}")


class Fixtures(unittest.TestCase):
    def ex(self, name, **kw):
        return ee.explain(FIX / name, **kw)

    def test_completed_benign_with_recurring(self):
        r = self.ex("completed-benign.err", top=20)
        self.assertEqual(r["status"], "completed")
        self.assertEqual(r["version"], "25.2.0-cf7368216c")
        self.assertEqual(r["counts"], {"warning": 13, "severe": 0, "fatal": 0})
        self.assertEqual(r["summary_counts"], {"warning": 13, "severe": 0})
        self.assertEqual(r["unused_schedules"], 3)
        self.assertEqual(r["warmup_counts"], {"warning": 0, "severe": 0})
        self.assertIsNone(r["first_problem"])
        self.assertEqual(ee.exit_code(r), 0)
        tw = r["top_warnings"]
        # recurring count merged (3), five LifeCycleCost warnings grouped
        psy = [e for e in tw if e["rule"] == "psychrometric-temperature-range"]
        self.assertEqual(len(psy), 1)
        self.assertEqual(psy[0]["count"], 3)
        lcc = [e for e in tw if e["rule"] == "life-cycle-cost-escalation"]
        self.assertEqual(len(lcc), 1)
        self.assertEqual(lcc[0]["count"], 5)
        # non-benign first, benign after
        flags = [e["benign"] for e in tw]
        self.assertEqual(flags, sorted(flags))
        self.assertEqual(tw[0]["rule"], "psychrometric-temperature-range")
        self.assertTrue(all(e["benign"] for e in tw[1:]))
        counts = [e["count"] for e in tw[1:]]
        self.assertEqual(counts, sorted(counts, reverse=True))

    def test_top_limit(self):
        self.assertEqual(len(self.ex("completed-benign.err", top=2)["top_warnings"]), 2)

    def test_fatal_damaged_epw(self):
        r = self.ex("fatal-epw-truncated.err")
        self.assertEqual(r["status"], "fatal")
        self.assertEqual(r["first_problem"]["rule"], "weather-file-damaged")
        rule = next(x for x in ee.load_rules()["rules"] if x["id"] == "weather-file-damaged")
        for lang in ("en", "fa"):
            for key in ("title", "explain", "fix"):
                self.assertTrue(rule[key][lang])
        self.assertIn("Weather files page", rule["fix"]["en"])
        self.assertNotIn("/docs/", rule["fix"]["en"])
        self.assertIn("Excel", rule["fix"]["fa"])

    def test_fatal_weather(self):
        r = self.ex("fatal-weather.err")
        self.assertEqual(r["status"], "fatal")
        self.assertEqual(r["first_problem"]["rule"], "weather-file-missing")
        self.assertEqual(r["first_problem"]["level"], "fatal")
        self.assertEqual(r["first_problem"]["line"], 3)
        self.assertEqual(r["counts"], {"warning": 1, "severe": 0, "fatal": 1})
        self.assertEqual(ee.exit_code(r), 1)

    def test_input_root_before_fatal(self):
        r = self.ex("fatal-input-root.err")
        self.assertEqual(r["status"], "fatal")
        self.assertEqual(r["first_problem"]["rule"], "input-schema")
        self.assertEqual(r["first_problem"]["level"], "severe")
        self.assertEqual(r["counts"]["severe"], 2)
        self.assertEqual(r["fatal"]["rule"], "input-processing-failed")
        self.assertEqual(r["severe_count_by_rule"]["input-schema"], 2)
        self.assertIn("program-terminates", r["severe_count_by_rule"])

    def test_incomplete(self):
        r = self.ex("incomplete.err")
        self.assertEqual(r["status"], "incomplete")
        self.assertIsNone(r["summary_counts"])
        self.assertEqual(r["counts"]["warning"], 2)
        self.assertEqual(ee.exit_code(r), 1)
        code, out, _ = run_cli(FIX / "incomplete.err")
        self.assertEqual(code, 1)
        self.assertIn("incomplete", out)

    def test_nonconvex_and_ems(self):
        r = self.ex("nonconvex-ems.err", top=None)
        fp = r["first_problem"]
        self.assertEqual(fp["level"], "severe")
        self.assertEqual(fp["rule"], "nonconvex-zone")
        self.assertIn("will not work in Zone", fp["text"])
        self.assertIn("Dot Product", fp["text"])
        self.assertEqual([e["rule"] for e in r["other_problems"] if e["level"] == "severe"],
                         ["ems-sensor"])
        w = r["top_warnings"][0]
        # CheckConvexity names a zone but reports one concave surface polygon.
        self.assertEqual(w["rule"], "nonconvex-shading-surfaces")
        self.assertEqual(w["count"], 2)
        self.assertIn("is non-convex", w["text"])

    def test_unknown_messages(self):
        r = self.ex("unknown.err")
        fp = r["first_problem"]
        self.assertIsNone(fp["rule"])
        self.assertIn("No rule yet", fp["explain"]["en"])
        self.assertRegex(fp["explain"]["fa"], PERSIAN)
        w = r["top_warnings"][0]
        self.assertEqual(w["count"], 2)  # two zones group together
        link = w["links"][0]["url"]
        self.assertTrue(link.startswith(ee.load_rules()["search"]))
        query = urllib.parse.unquote(link[len(ee.load_rules()["search"]):])
        for bad in ("SUNSPACE", "STUDIO", "42", "43", "17", "18"):
            self.assertNotIn(bad, query)
        self.assertLessEqual(len(query), 80)
        self.assertEqual(r["severe_count_by_rule"], {"unmatched": 1})
        self.assertEqual(ee.exit_code(r), 1)  # one Severe, completed

    def test_normalise_groups_names_and_numbers(self):
        a = ee.normalise('Output:Meter: invalid Key Name="A" at 3.5')
        b = ee.normalise('Output:Meter: invalid Key Name="BB B" at 12')
        self.assertEqual(a, b)

    def test_normalise_bounded(self):
        t0 = time.perf_counter()
        ee.normalise("=" * 1_000_000 + '"' * 1000 + "1" * 100000)
        ee.search_query("[" * 1_000_000 + '"x' * 100000)
        self.assertLess(time.perf_counter() - t0, 1.0)

    def test_latin1_bytes_do_not_crash(self):
        d = Path(tempfile.mkdtemp())
        try:
            f = d / "eplusout.err"
            f.write_bytes(b"Program Version,EnergyPlus, Version 25.2.0-x,\n"
                          b"   ** Warning ** Caf\xe9 zone is odd\n")
            r = ee.explain(f)
            self.assertEqual(len(r["top_warnings"]), 1)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_text_source(self):
        r = ee.explain("   ** Warning ** Output:Meter: invalid Key Name=\"X\" - not found.\n")
        self.assertEqual(r["top_warnings"][0]["rule"], "meter-not-found")

    def test_bom_and_missing_path(self):
        d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, d, True)
        f = d / "eplusout.err"
        f.write_bytes(b"\xef\xbb\xbfProgram Version,EnergyPlus, Version 25.2.0-x,\n"
                      b"   ** Warning ** x\n")
        self.assertEqual(ee.explain(f)["version"], "25.2.0-x")
        with self.assertRaises(ee.ErrExplainError) as cm:
            ee.resolve_path(d / "nope.err")
        self.assertIn("does not exist", str(cm.exception))
        code, out, err = run_cli(str(d / "nope ** .err"))
        self.assertEqual((code, out), (2, ""))
        self.assertIn("does not exist", err)

    def test_size_limit(self):
        old = ee.MAX_BYTES
        ee.MAX_BYTES = 10
        try:
            with self.assertRaises(ee.ErrExplainError):
                ee.explain(FIX / "fatal-weather.err")
        finally:
            ee.MAX_BYTES = old


class SearchQuery(unittest.TestCase):
    def test_path_with_spaces_is_cut_off(self):
        q = ee.search_query(r"Cannot read weather file C:\Users\Arya Smith\Desktop\rasht.epw for this run")
        self.assertNotIn("Smith", q)
        self.assertNotIn("Arya", q)
        self.assertIn("Cannot read weather file", q)
        q = ee.search_query("Missing file /home/arya smith/run/in.idf now")
        self.assertNotIn("smith", q)
        self.assertIn("Missing file", q)

    def test_names_and_paths_dropped(self):
        for line, bad in (
            ('CheckConvexity: Zone="ARYA STUDIO" is non-convex.', ("ARYA", "STUDIO")),
            (r"Weather file C:\Users\Arya\x.epw not found",("Users", "Arya", "epw", "C:")),
            ("Cannot open /home/arya/run for reading", ("home", "arya")),
            ("Problem in zone ARYA STUDIO [Arya] (Bob) =SECRET 42 surface",
             ("ARYA", "Arya", "Bob", "SECRET", "42")),
            ('Unclosed quote "Arya Private', ("Arya", "Private")),
        ):
            q = ee.search_query(line)
            for b in bad:
                self.assertNotIn(b, q, line)
            self.assertLessEqual(len(q), 80)
        self.assertEqual(ee.search_query('CheckConvexity: Zone="ARYA STUDIO" is non-convex.'),
                         "CheckConvexity: Zone is non-convex")
        self.assertLessEqual(len(ee.search_query("word " * 100)), 80)


class Hygiene(unittest.TestCase):
    def test_control_characters_stripped(self):
        evil = "\x1b[31mred\x1b[0m \u202eevil\u202c \u200bz\x07 \x00end"
        src = f"   ** Warning ** Something odd {evil}\n   **   ~~~   ** more {evil}\n"
        d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, d, True)
        f = d / "eplusout.err"
        f.write_text(src, encoding="utf-8")
        r = ee.explain(f)
        _, out, _ = run_cli(f)
        _, js, _ = run_cli(f, "--json")
        jw = json.loads(js)["top_warnings"][0]
        for text in (r["top_warnings"][0]["text"], out, jw["text"]):
            for ch in text:
                if ch != "\n":
                    self.assertNotIn(unicodedata.category(ch), ("Cc", "Cf"), repr(ch))
        self.assertIn("red", r["top_warnings"][0]["text"])
        self.assertNotIn("[31m", out)
        self.assertEqual(json.loads(js)["top_warnings"][0]["text"], r["top_warnings"][0]["text"])


class Stress(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.d, True)

    def timed(self, f):
        t0 = time.perf_counter()
        r = ee.explain(f)
        dt = time.perf_counter() - t0
        print(f"\n  stress {f.name}: {dt:.2f}s", file=sys.stderr)
        self.assertLess(dt, 2.0)
        return r

    def test_one_megabyte_line(self):
        f = self.d / "long.err"
        f.write_text("   ** Warning ** Output:Meter" + " invalid Key Name=" * 60000 + "\n"
                     + "   ** Severe  ** " + "A" * 1_000_000 + "\n", encoding="utf-8")
        r = self.timed(f)
        self.assertEqual(r["counts"]["severe"], 1)
        self.assertEqual(len(r["top_warnings"]), 1)
        self.assertEqual(r["first_problem"]["line"], 2)
        self.assertLessEqual(len(r["first_problem"]["text"]), ee.MAX_STORED)

    def test_900k_continuation_lines(self):
        f = self.d / "cont.err"
        with open(f, "w", encoding="utf-8", newline="\n") as fh:
            fh.write("   ** Severe  ** Big message\n")
            fh.write("   **   ~~~   ** continuation line\n" * 900_000)
            fh.write("   ** Warning ** after\n")
        r = self.timed(f)
        text = r["first_problem"]["text"]
        self.assertEqual(len(text.split("\n")), 1 + ee.MAX_CONT + 1)
        self.assertTrue(text.endswith(f"\u2026 {900_000 - ee.MAX_CONT} more lines"))
        self.assertEqual(r["top_warnings"][0]["line"], 900_002)

    def test_rule_patterns_not_pathological(self):
        base = "Output:Meter" + " invalid Key Name=" * 400
        strings = [base[:8192], "Zone=" + "x" * 8187, " " * 8192, 'A "' * 2730,
                   "Output:Meter invalid Key Name=" * 270]
        for r in ee.load_rules()["rules"]:
            for s in strings:
                t0 = time.perf_counter()
                r["regex"].search(s)
                dt = time.perf_counter() - t0
                self.assertLess(dt, 0.5, f"{r['id']} took {dt:.2f}s on {s[:30]!r}")


class FolderResolution(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.d, True)

    def test_run_folder_and_project(self):
        src = FIX / "fatal-weather.err"
        run = self.d / "proj" / "run"
        run.mkdir(parents=True)
        shutil.copy(src, run / "eplusout.err")
        for p in (self.d / "proj", run, run / "eplusout.err"):
            self.assertEqual(ee.explain(p)["status"], "fatal", p)
        self.assertEqual(ee.resolve_path(self.d / "proj"), run / "eplusout.err")

    def test_project_one_level_down_newest(self):
        a = self.d / "a" / "run"
        b = self.d / "b" / "run"
        a.mkdir(parents=True)
        b.mkdir(parents=True)
        shutil.copy(FIX / "fatal-weather.err", a / "eplusout.err")
        shutil.copy(FIX / "incomplete.err", b / "eplusout.err")
        import os
        os.utime(a / "eplusout.err", (1000, 1000))
        self.assertEqual(ee.explain(self.d)["status"], "incomplete")

    def test_missing(self):
        code, _, err = run_cli(self.d)
        self.assertEqual(code, 2)
        self.assertIn("no eplusout.err", err)
        code, _, _ = run_cli(self.d / "nope")
        self.assertEqual(code, 2)


class Cli(unittest.TestCase):
    def test_json_parses(self):
        code, out, _ = run_cli(FIX / "fatal-input-root.err", "--json")
        self.assertEqual(code, 1)
        d = json.loads(out)
        self.assertEqual(d["first_problem"]["rule"], "input-schema")
        self.assertEqual(d["status"], "fatal")

    def test_exit_zero(self):
        code, out, _ = run_cli(FIX / "completed-benign.err")
        self.assertEqual(code, 0)
        self.assertIn("completed", out)
        self.assertIn("Top warnings", out)

    def test_lang_fa(self):
        code, out, _ = run_cli(FIX / "fatal-weather.err", "--lang", "fa")
        self.assertEqual(code, 1)
        self.assertRegex(out, PERSIAN)
        self.assertIn("Weather Environment(s) requested", out)  # raw text kept
        self.assertNotIn("The run asks for the weather-file", out)

    def test_lang_both(self):
        _, out, _ = run_cli(FIX / "fatal-weather.err", "--lang", "both")
        self.assertIn("No weather file", out)
        self.assertIn("فایل آب‌وهوا وجود ندارد", out)

    def test_all_and_top(self):
        _, out, _ = run_cli(FIX / "nonconvex-ems.err", "--all")
        self.assertIn("Other Severe and Fatal", out)
        code, _, _ = run_cli(FIX / "completed-benign.err", "--top", "1")
        self.assertEqual(code, 0)

    def test_usage_error(self):
        code, _, _ = run_cli(FIX / "fatal-weather.err", "--lang", "xx")
        self.assertEqual(code, 2)
        code, _, _ = run_cli(FIX / "fatal-weather.err", "--top", "-1")
        self.assertEqual(code, 2)


class Embedding(unittest.TestCase):
    def test_rules_json_constant_is_used(self):
        text = json.dumps({
            "schema": 1, "search": "https://example.test/q=", "docs": "",
            "rules": [{
                "id": "embedded-only", "levels": ["warning"], "pattern": "zzz marker",
                "benign": False,
                "title": {"en": "T", "fa": "ت"}, "explain": {"en": "E", "fa": "ت"},
                "fix": {"en": "F", "fa": "ت"}, "links": [], "examples": []}]})
        old = ee.RULES_JSON
        ee.RULES_JSON = text
        try:
            r = ee.explain("   ** Warning ** this has the ZZZ marker in it\n")
            self.assertEqual(r["top_warnings"][0]["rule"], "embedded-only")
            r2 = ee.explain("   ** Warning ** this has the ZZZ marker in it\n",
                            rules=ee.load_rules(text))
            self.assertEqual(r2["top_warnings"][0]["title"]["en"], "T")
        finally:
            ee.RULES_JSON = old
        r = ee.explain("   ** Warning ** this has the ZZZ marker in it\n")
        self.assertIsNone(r["top_warnings"][0]["rule"])

    def test_script_header(self):
        src = (ROOT / "persian_sunspace" / "err_explain.py").read_text(encoding="utf-8")
        self.assertTrue(src.startswith("# /// script"))
        self.assertIn('requires-python = ">=3.10"', src)
        self.assertIn("dependencies = []", src)
        self.assertIn("RULES_JSON = None", src)
        self.assertEqual(ee.VERSION, "0.7.0")


if __name__ == "__main__":
    unittest.main()
