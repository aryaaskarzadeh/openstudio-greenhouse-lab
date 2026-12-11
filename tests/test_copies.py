"""Files kept in two or three places must stay byte-identical (line endings aside)."""
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skill" / "openstudio-persian-analysis" / "scripts" / "persian_sunspace"

COPIES = [
    ("persian_sunspace/retrofit.rb", "measures/persian_sunspace_retrofit/resources/retrofit.rb"),
    ("persian_sunspace/retrofit.rb", SKILL / "retrofit.rb"),
    ("persian_sunspace/data.py", SKILL / "data.py"),
    ("persian_sunspace/model.py", SKILL / "model.py"),
    ("persian_sunspace/bridge.rb", SKILL / "bridge.rb"),
    ("persian_sunspace/__init__.py", SKILL / "__init__.py"),
]


def text(path):
    return (ROOT / path).read_bytes().replace(b"\r\n", b"\n")


class CopiesTest(unittest.TestCase):
    def test_copies_match(self):
        for source, copy in COPIES:
            with self.subTest(copy=str(copy)):
                self.assertTrue((ROOT / copy).exists(), copy)
                self.assertEqual(text(source), text(copy), f"{copy} differs from {source}")


if __name__ == "__main__":
    unittest.main()
