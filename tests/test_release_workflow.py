"""The release workflow: hardening, conditional signing and draft-only releases. Reads the YAML as text, so no YAML library is needed."""
import importlib.util
import re
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def job_text(name):
    """The lines of one top-level job."""
    match = re.search(rf"^  {name}:\n(.*?)(?=^  \S|\Z)", WORKFLOW.split("\njobs:\n", 1)[1], re.M | re.S)
    assert match, name
    return match.group(1)


class Workflow(unittest.TestCase):
    def test_triggers(self):
        head = WORKFLOW.split("\njobs:\n", 1)[0]
        self.assertRegex(head, r"workflow_dispatch:\n\s+inputs:\n\s+tag:")
        self.assertRegex(head, r"push:\n\s+tags: \['v\*'\]")

    def test_pinned_python_hash_survives_windows_line_endings(self):
        # On windows-latest, `print` ends the line with CRLF, so the hash read by bash ends in a
        # carriage return and sha256sum rejects it (the first v0.7.0 run failed this way).
        self.assertIn("want=\"${want%$'\\r'}\"", WORKFLOW)
        self.assertIn('[[ "$want" =~ ^[0-9a-f]{64}$ ]]', WORKFLOW)

    def test_every_action_is_pinned_to_a_commit(self):
        uses = re.findall(r"^\s*(?:- )?uses:\s*(\S+)", WORKFLOW, re.M)
        self.assertGreaterEqual(len(uses), 6)
        for ref in uses:
            self.assertRegex(ref, r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$", ref)

    def test_permissions_are_minimal(self):
        self.assertRegex(WORKFLOW, r"\npermissions:\n  contents: read\n")
        self.assertEqual(len(re.findall(r"contents: write", WORKFLOW)), 1)
        self.assertIn("contents: write", job_text("release"))
        self.assertNotIn("contents: write", job_text("build"))
        self.assertNotRegex(WORKFLOW, r"permissions:\s*write-all")

    def test_checkout_keeps_no_credentials(self):
        checkouts = re.findall(r"uses: actions/checkout@\S+.*\n(?:\s+with:\n(?:\s+\S.*\n)+)?", WORKFLOW)
        self.assertTrue(checkouts)
        for step in checkouts:
            self.assertIn("persist-credentials: false", step)

    def test_runs_on_windows_with_the_pinned_runtime(self):
        self.assertIn("runs-on: windows-latest", job_text("build"))
        self.assertIn("tools/releases/build_release.py --out dist --python-embed", WORKFLOW)
        self.assertIn("sha256sum -c", WORKFLOW)
        self.assertIn("python-version: '3.13'", WORKFLOW)

    def test_signing_runs_only_when_configured(self):
        self.assertIn("SIGNPATH_API_TOKEN: ${{ secrets.SIGNPATH_API_TOKEN }}", WORKFLOW)
        for var in ("SIGNPATH_ORGANIZATION_ID", "SIGNPATH_PROJECT_SLUG", "SIGNPATH_SIGNING_POLICY_SLUG"):
            self.assertIn(f"{var}: ${{{{ vars.{var} }}}}", WORKFLOW)
        self.assertIn("steps.signing.outputs.enabled", WORKFLOW)
        # The SignPath step, the upload before it and the repack after it all carry the condition.
        steps = re.split(r"^      - ", WORKFLOW, flags=re.M)
        signing = [s for s in steps if "signpath/github-action-submit-signing-request" in s]
        self.assertEqual(len(signing), 1)
        for step in steps:
            if any(key in step for key in ("signpath/", "unsigned-launcher", "repack_signed.py")):
                self.assertIn("if: steps.signing.outputs.enabled == 'true'", step)
        self.assertIn("Code signing skipped", WORKFLOW)

    def test_secret_is_not_job_wide_and_never_echoed(self):
        self.assertNotRegex(job_text("build"), r"^    env:", )
        for line in WORKFLOW.splitlines():
            if re.search(r"\b(echo|Write-Host|Write-Output)\b", line):
                self.assertNotRegex(line, r"\$\{?(env:)?SIGNPATH_API_TOKEN|\$\{\{ *env\.SIGNPATH_API_TOKEN")
                self.assertNotIn("secrets.", line)

    def test_release_is_a_draft_only(self):
        job = job_text("release")
        self.assertIn("--draft", job)
        self.assertIn("--verify-tag", job)
        self.assertNotRegex(WORKFLOW, r"--draft[=\s]+false|draft:\s*false|gh release (edit|upload)|--latest")
        self.assertNotIn("softprops", WORKFLOW)
        self.assertIn("startsWith(github.ref, 'refs/tags/') || inputs.tag != ''", job)

    def test_artifact_configuration_signs_only_the_launcher(self):
        xml = (ROOT / ".signpath/artifact-configuration.xml").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r'<pe-file path="([^"]+)"', xml), ["OpenStudioGreenhouseLab.exe"])
        self.assertIn("<zip-file>", xml)
        self.assertNotIn("python", re.sub(r"<!--.*?-->", "", xml, flags=re.S).lower())


class Repack(unittest.TestCase):
    def test_replace_changes_only_the_launcher_and_the_hashes(self):
        repack = load("tools/releases/repack_signed.py", "repack_signed")
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            archive = folder / "bundle.zip"
            with zipfile.ZipFile(archive, "w") as z:
                for name, data in ((repack.EXE_MEMBER, b"MZunsigned"), ("openstudio-greenhouse-lab/app.py", b"print(1)\n")):
                    info = zipfile.ZipInfo(name, date_time=(2026, 1, 2, 3, 4, 6))
                    info.external_attr = 0o755 << 16
                    z.writestr(info, data)
            out = repack.extract(archive, folder / "x")
            self.assertEqual(out.read_bytes(), b"MZunsigned")
            signed = folder / "signed.exe"
            signed.write_bytes(b"MZsigned!")
            lines = repack.replace(archive, signed)
            with zipfile.ZipFile(archive) as z:
                self.assertEqual(z.read(repack.EXE_MEMBER), b"MZsigned!")
                self.assertEqual(z.read("openstudio-greenhouse-lab/app.py"), b"print(1)\n")
                info = z.getinfo(repack.EXE_MEMBER)
                self.assertEqual(info.date_time, (2026, 1, 2, 3, 4, 6))
                self.assertEqual(info.external_attr >> 16, 0o755)
            self.assertEqual(len(lines), 2)
            listed = (folder / repack.SHA_FILE).read_text(encoding="utf-8")
            self.assertIn(f"{repack.sha256_file(archive)}  bundle.zip", listed)
            self.assertNotIn(repack.SHA_FILE, listed)


if __name__ == "__main__":
    unittest.main()
