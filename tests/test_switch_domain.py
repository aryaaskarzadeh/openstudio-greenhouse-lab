"""tools/site/switch_domain.py: dry run against the repo, and the replace function."""
from pathlib import Path
import re
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
TOOL = ROOT / "tools" / "site" / "switch_domain.py"
sys.path.insert(0, str(TOOL.parent))
import switch_domain  # noqa: E402

OLD = switch_domain.DEFAULT_FROM  # follows the tool, which rewrites its own default
NEW = "https://example.test"


class SwitchDomainTest(unittest.TestCase):
    def test_replace_origin_host_and_github(self):
        sample = (
            f"Site: {OLD}/install.py\n"
            "Run uv run openstudio-greenhouse-lab.vercel.app/install.py\r\n"
            "Repo: https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/issues\n"
        )
        out, count = switch_domain.replace_origin(sample, OLD, NEW)
        self.assertEqual(2, count)
        self.assertIn(f"{NEW}/install.py", out)
        self.assertIn("uv run example.test/install.py\r\n", out)
        self.assertIn("https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/issues", out)
        self.assertNotIn(OLD[len("https://"):], out)

    def test_validate_origin(self):
        self.assertEqual(NEW, switch_domain.validate_origin(NEW))
        for bad in ("http://x.dev", "https://x.dev/", "https://x.dev/path", "x.dev"):
            with self.assertRaises(ValueError):
                switch_domain.validate_origin(bad)

    def test_dry_run_on_repo(self):
        proc = subprocess.run(
            [sys.executable, str(TOOL), "--to", NEW], cwd=ROOT, capture_output=True, text=True, encoding="utf-8"
        )
        self.assertEqual(0, proc.returncode, proc.stderr)
        files = {m.group(1) for m in re.finditer(r"^(\S.*): \d+$", proc.stdout, re.M)}
        self.assertIn("web/src/lib/shared.ts", files)
        self.assertNotIn("CHANGELOG.md", files)
        self.assertNotIn("web/data/releases.json", files)
        self.assertFalse([f for f in files if f.endswith(("pnpm-lock.yaml", "uv.lock"))])
        self.assertIn("dry run", proc.stdout)

    def test_no_github_url_is_changed(self):
        for rel in switch_domain.tracked_files():
            if rel in switch_domain.SKIP_PATHS:
                continue
            try:
                text = (ROOT / rel).read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            new, _ = switch_domain.replace_origin(text, OLD, NEW)
            count = lambda s: s.count(switch_domain.GITHUB_REPO)
            self.assertEqual(count(text), count(new), rel)


if __name__ == "__main__":
    unittest.main()
