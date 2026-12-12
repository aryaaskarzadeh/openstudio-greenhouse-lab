"""Every place that states the project version must agree, and the changelog must lead with it."""
import json
from pathlib import Path
import re
import unittest

from persian_sunspace import installer, openstudio_setup

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


class VersionTest(unittest.TestCase):
    def test_all_versions_agree(self):
        pyproject = re.search(r'^version = "([^"]+)"', read("pyproject.toml"), re.M).group(1)
        found = {
            "pyproject.toml": pyproject,
            "installer.VERSION": installer.VERSION,
            "persian_sunspace.__version__": __import__("persian_sunspace").__version__,
            "openstudio_setup.VERSION": openstudio_setup.VERSION,
        }
        doctor = ROOT / "measures/greenhouse_doctor/measure.rb"
        if doctor.is_file():  # Model Doctor writes this version into doctor.json
            found["greenhouse_doctor VERSION"] = re.search(r"VERSION = '([^']+)'", doctor.read_text(encoding="utf-8")).group(1)
        if (ROOT / "web/package.json").is_file():  # the Windows bundle ships without web/
            found["web/package.json"] = json.loads(read("web/package.json"))["version"]
            found["web/src/lib/shared.ts"] = re.search(r'packageVersion = "([^"]+)"', read("web/src/lib/shared.ts")).group(1)
        self.assertEqual(1, len(set(found.values())), found)
        self.assertRegex(pyproject, r"^\d+\.\d+\.\d+$")

    def test_citation_matches_pyproject(self):
        pyproject = re.search(r'^version = "([^"]+)"', read("pyproject.toml"), re.M).group(1)
        citation = read("CITATION.cff")
        self.assertEqual(pyproject, re.search(r"^version: (\S+)$", citation, re.M).group(1))
        self.assertRegex(citation, r"(?m)^cff-version: 1\.2\.0$")
        released = re.search(r"^date-released: (\d{4}-\d{2}-\d{2})$", citation, re.M).group(1)
        changelog = re.search(r"^## \[" + re.escape(pyproject) + r"\] - (\d{4}-\d{2}-\d{2})$", read("CHANGELOG.md"), re.M)
        self.assertEqual(changelog.group(1), released)

    def test_changelog_leads_with_current_version(self):
        first = re.search(r"^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$", read("CHANGELOG.md"), re.M)
        self.assertEqual(installer.VERSION, first.group(1))

    def test_readme_links_changelog(self):
        self.assertIn("(CHANGELOG.md)", read("README.md"))


if __name__ == "__main__":
    unittest.main()
