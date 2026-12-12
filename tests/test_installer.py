"""Exercise the CLI, including interrupted updates, without touching the user's library."""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
from io import StringIO
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from build_site import build_installer
from persian_sunspace import installer as cli


class InstallerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.root = self.base / "Greenhouse test" / "Measures"
        self.app = self.base / "OpenStudioApplication-1.12.0/bin" / ("OpenStudioApp.exe" if os.name == "nt" else "OpenStudioApp")
        self.app.parent.mkdir(parents=True)
        self.app.write_bytes(b"fixture only, never run")
        self.app.chmod(0o755)
        self.args = ["--app", str(self.app), "--measures-dir", str(self.root)]
        self.payload = cli.payload()

    def invoke(self, *args, expected=0):
        stream = StringIO()
        with redirect_stdout(stream), redirect_stderr(stream):
            code = cli.main([*self.args, *args])
        self.assertEqual(code, expected, stream.getvalue())
        return stream.getvalue()

    def test_not_installed_even_if_sdk_is_present(self):
        sdk = self.app.with_name("openstudio.exe")
        sdk.write_bytes(b"sdk")
        for missing in (sdk, self.base / "missing"):
            result = self.invoke("--app", str(missing), expected=1)
            self.assertIn("not installed", result)
            self.assertFalse(self.root.exists())
        with patch.object(cli, "app_candidates", return_value=[]), patch.dict(os.environ, {"OPENSTUDIO_APP": ""}):
            with self.assertRaises(cli.InstallError):
                cli.detect_app()

    def test_detect_highest_version_without_executing_a_binary(self):
        older = self.base / "OpenStudioApplication-1.8.0/bin" / self.app.name
        older.parent.mkdir(parents=True)
        older.write_bytes(b"older")
        older.chmod(0o755)
        with patch.object(cli, "app_candidates", return_value=[older, self.app]), patch.dict(os.environ, {"OPENSTUDIO_APP": ""}):
            self.assertEqual(cli.detect_app(), self.app)
        self.assertEqual(cli.detect_app(str(self.app.parent.parent)), self.app)

    def test_preferences_and_overrides(self):
        self.root.mkdir(parents=True)
        with patch.dict(os.environ, {"OPENSTUDIO_MEASURES_DIR": ""}), patch.object(cli, "preference", return_value=str(self.root)):
            self.assertEqual(cli.library(), self.root)
            self.assertEqual(cli.library(str(self.base)), self.base)
            self.root.rmdir()
            with self.assertRaises(cli.InstallError):
                cli.library()
        with patch.dict(os.environ, {"OPENSTUDIO_MEASURES_DIR": str(self.root)}):
            self.assertEqual(cli.library(), self.root)
        for folder in ("relative", str(self.base.anchor), str(self.root / "../unsafe")):
            with self.assertRaises(cli.InstallError):
                cli.library(folder)

    def test_preview_install_verify_repeat(self):
        self.invoke("check", expected=3)
        self.invoke("--dry-run")
        self.assertFalse(self.root.exists())
        self.root.mkdir(parents=True)
        other = self.root / "other.rb"
        other.write_bytes(b"unrelated measure")
        self.assertIn(f"{len(cli.UIDS)}/{len(cli.UIDS)}", self.invoke("install"))
        self.invoke("check")
        before = {k: (self.root / k).stat().st_mtime_ns for k in self.payload}
        self.invoke()
        for k, v in self.payload.items():
            self.assertEqual((self.root / k).read_bytes(), v)
            self.assertEqual((self.root / k).stat().st_mtime_ns, before[k])
        self.assertEqual(other.read_bytes(), b"unrelated measure")
        self.assertFalse((self.root.parent / "Greenhouse-Lab-Backups").exists())

    def test_installs_the_doctor_too(self):
        self.assertIn("greenhouse_doctor", cli.UIDS)
        self.invoke()
        installed = {p.name for p in self.root.iterdir() if p.is_dir()}
        self.assertEqual(installed, set(cli.UIDS))
        for f in cli.filenames("greenhouse_doctor"):
            key = "greenhouse_doctor/" + f
            self.assertEqual((self.root / key).read_bytes(), self.payload[key])

    def test_installs_geometry_and_preset_with_their_resources(self):
        self.invoke()
        for name in ("greenhouse_geometry", "greenhouse_preset"):
            self.assertEqual(cli.filenames(name)[2:], ("resources/greenhouse_data.json", "resources/greenhouse_presets.rb"))
            for f in cli.filenames(name):
                self.assertEqual((self.root / name / f).read_bytes(), self.payload[f"{name}/{f}"])
        self.assertIn("current", self.invoke("check"))
        # A stray file beside the shared library is a local change, as for the other measures.
        (self.root / "greenhouse_preset/resources/notes.txt").write_bytes(b"mine")
        self.assertIn("Unexpected local file", self.invoke(expected=1))

    def test_three_measure_install_upgrades_without_update_flag(self):
        # A v0.6.0 library: the three earlier measures, no Model Doctor.
        for key, data in self.payload.items():
            if not key.startswith("greenhouse_doctor/"):
                (self.root / key).parent.mkdir(parents=True, exist_ok=True)
                (self.root / key).write_bytes(data)
        before = {k: (self.root / k).stat().st_mtime_ns for k in self.payload if not k.startswith("greenhouse_doctor/")}
        result = self.invoke()
        self.assertNotIn("Local changes", result)
        self.assertIn(f"{len(cli.UIDS)}/{len(cli.UIDS)}", result)
        for k, v in self.payload.items():
            self.assertEqual((self.root / k).read_bytes(), v)
        for k, mtime in before.items():
            self.assertEqual((self.root / k).stat().st_mtime_ns, mtime)
        self.assertFalse((self.root.parent / "Greenhouse-Lab-Backups").exists())
        # The doctor has no earlier release, so an edited copy still needs --update.
        (self.root / "greenhouse_doctor/measure.rb").write_bytes(b"my changes")
        self.assertIn("Local changes", self.invoke(expected=1))
        self.invoke("--update")
        self.assertEqual((self.root / "greenhouse_doctor/measure.rb").read_bytes(), self.payload["greenhouse_doctor/measure.rb"])

    def test_edited_measure_requires_explicit_update_and_backup(self):
        self.invoke()
        f = "greenhouse_window_control/measure.rb"
        (self.root / f).write_bytes(b"my changes")
        self.invoke(expected=1)
        self.assertEqual((self.root / f).read_bytes(), b"my changes")
        self.invoke("--update")
        backup, = (self.root.parent / "Greenhouse-Lab-Backups").iterdir()
        self.assertEqual((backup / f).read_bytes(), b"my changes")
        self.assertEqual((self.root / f).read_bytes(), self.payload[f])

    def test_backup_cannot_be_in_the_library(self):
        self.invoke()
        f = self.root / "greenhouse_window_control/measure.rb"
        f.write_bytes(b"private")
        self.invoke("--update", "--backup-dir", str(self.root / "backup"), expected=1)
        self.assertEqual(f.read_bytes(), b"private")
        self.invoke("--update", "--backup-dir", str(self.base / "other backup"))
        backups = list((self.base / "other backup").glob("*/greenhouse_window_control/measure.rb"))
        self.assertEqual([x.read_bytes() for x in backups], [b"private"])

    def test_unrelated_folder_and_extra_files_never_replaced(self):
        folder = self.root / "greenhouse_window_control"
        folder.mkdir(parents=True)
        (folder / "measure.xml").write_bytes(b"<uid>another</uid>")
        self.invoke("--update", expected=1)
        self.assertEqual(list(self.root.iterdir()), [folder])
        tmp = folder / "my.osm"
        tmp.write_bytes(b"private")
        self.invoke("--update", expected=1)
        self.assertEqual(tmp.read_bytes(), b"private")

    def test_previous_release_upgrades_without_update_flag(self):
        # The v0.4.0 Performance Report, as git stores it, is a known release.
        shown = subprocess.run(["git", "show", "4a05509:measures/greenhouse_performance_report/measure.rb"],
                               cwd=Path(__file__).resolve().parents[1], capture_output=True)
        if shown.returncode:
            self.skipTest("git history unavailable")
        xml = subprocess.run(["git", "show", "4a05509:measures/greenhouse_performance_report/measure.xml"],
                             cwd=Path(__file__).resolve().parents[1], capture_output=True, check=True).stdout
        self.invoke()
        folder = self.root / "greenhouse_performance_report"
        (folder / "measure.rb").write_bytes(shown.stdout)
        (folder / "measure.xml").write_bytes(xml)
        self.invoke("check", expected=3)
        self.invoke()
        self.assertEqual((folder / "measure.rb").read_bytes(), self.payload["greenhouse_performance_report/measure.rb"])
        backup, = (self.root.parent / "Greenhouse-Lab-Backups").iterdir()
        self.assertEqual((backup / "greenhouse_performance_report/measure.rb").read_bytes(), shown.stdout)

    def test_desktop_junk_files_are_not_local_changes(self):
        self.invoke()
        folder = self.root / "greenhouse_performance_report"
        for junk in (".DS_Store", "Thumbs.db", "desktop.ini"):
            (folder / junk).write_bytes(b"added by the file manager")
        self.invoke("check")
        self.invoke()
        self.assertEqual((folder / "Thumbs.db").read_bytes(), b"added by the file manager")
        (folder / "notes.txt").write_bytes(b"mine")
        self.invoke(expected=1)

    def test_link_refused(self):
        self.root.mkdir(parents=True)
        outside = self.base / "unrelated"
        outside.mkdir()
        try:
            (self.root / "greenhouse_window_control").symlink_to(outside, target_is_directory=True)
        except OSError:
            self.skipTest("Symlink creation unavailable")
        self.invoke("--update", expected=1)
        self.assertFalse(list(outside.iterdir()))

    def test_busy_library(self):
        (self.root / ".greenhouse-lab-install.lock").mkdir(parents=True)
        self.assertIn("in progress", self.invoke(expected=1))
        self.assertEqual(len(list(self.root.iterdir())), 1)

    def test_windows_reparse_point(self):
        from types import SimpleNamespace
        fake = SimpleNamespace(st_mode=0, st_file_attributes=cli.stat.FILE_ATTRIBUTE_REPARSE_POINT)
        with patch.object(Path, "lstat", return_value=fake), self.assertRaises(cli.InstallError):
            cli.reject_link(self.root)

    def test_failed_second_move_restores_every_original(self):
        self.invoke()
        for name in cli.UIDS:
            (self.root / name / "measure.rb").write_bytes(name.encode())
        original = Path.rename
        def fail_second(path, dest):
            if path.parent.name.startswith(".greenhouse-stage-") and path.name == "greenhouse_window_control":
                raise OSError("simulated failure")
            return original(path, dest)
        with patch.object(Path, "rename", fail_second):
            self.assertIn("simulated failure", self.invoke("--update", expected=1))
        for name in cli.UIDS:
            self.assertEqual((self.root / name / "measure.rb").read_bytes(), name.encode())
        self.assertEqual(len(list(self.root.iterdir())), len(cli.UIDS))

    def test_standalone_is_self_contained_and_detects_corruption(self):
        build_installer(Path(__file__).resolve().parents[1], self.base)
        script = self.base / "install.py"
        self.assertEqual(hashlib.sha256(script.read_bytes()).hexdigest(),
                         (self.base / "install.py.sha256").read_text().split()[0])
        def run(*extra):
            return subprocess.run([sys.executable, "-I", str(script), *self.args, *extra],
                                  cwd=self.base, capture_output=True, timeout=30)
        self.assertEqual(run("--app", "missing").returncode, 1)
        self.assertFalse(self.root.exists())
        self.assertEqual(run().returncode, 0)
        self.assertEqual(run("check").returncode, 0)
        for key, blob in self.payload.items():
            self.assertEqual((self.root / key).read_bytes(), blob.replace(b"\r\n", b"\n"))
        script.write_bytes(script.read_bytes().replace(b'DIGEST = "', b'DIGEST = "bad', 1))
        self.assertIn(b"integrity check failed", run().stderr)
