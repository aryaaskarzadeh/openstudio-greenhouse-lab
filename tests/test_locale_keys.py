"""Persian screens must not show raw profile or part keys (recommended, barrels, shade, vent, exchange)."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "persian_sunspace" / "web"
LATIN = re.compile(r"[A-Za-z]")


class PersianKeysTest(unittest.TestCase):
    shell = (WEB / "shell.js").read_text(encoding="utf-8")

    def test_profile_labels_cover_every_profile_and_are_persian(self):
        text = self.shell.split("PROFILE_LABELS=", 1)[1].splitlines()[0]
        labels = {k: fa for k, en, fa in re.findall(r"(\w+):\['([^']*)','([^']*)'\]", text)}
        self.assertEqual({"recommended", "tutorial", "custom"}, set(labels))
        for key, fa in labels.items():
            self.assertIsNone(LATIN.search(fa), (key, fa))
        self.assertEqual("پیشنهادی (خودکار)", labels["recommended"])

    def test_run_summary_does_not_print_the_raw_profile(self):
        line = next(l for l in self.shell.splitlines() if "st-run-summary" in l and "textContent" in l)
        self.assertNotIn("${c.profile}", line)
        self.assertEqual(2, line.count("profileLabel(c.profile)"))

    def test_part_names_in_the_run_summary_are_localised(self):
        line = next(l for l in self.shell.splitlines() if "const on=Object.entries" in l)
        for key in ("barrels", "shade", "vent", "exchange"):
            m = re.search(key + r":L\('" + key + r"','([^']+)'\)", line)
            self.assertIsNotNone(m, key)
            self.assertIsNone(LATIN.search(m.group(1)), key)

    def test_persian_part_summaries_have_no_latin_keys(self):
        for line in self.shell.splitlines():
            if re.search(r"\$\('part-(barrels|shade|vent|exchange)'\)\.textContent", line) or "L(`Automatic: closes" in line or "L(`Seasonal," in line:
                for fa in re.findall(r"`([^`]*[\u0600-\u06ff][^`]*)`", line):
                    text = re.sub(r"\$\{[^}]*\}", "", fa)
                    self.assertIsNone(LATIN.search(text), text)


if __name__ == "__main__":
    unittest.main()
