"""The Windows launcher, its icon and version resource, and the wheel's data files."""
import importlib.util
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CSC = Path("C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe")


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class LauncherSource(unittest.TestCase):
    source = (ROOT / "Launcher.cs").read_text(encoding="utf-8")

    def test_starts_the_app_the_agreed_way(self):
        for text in ("--no-browser --port 0 --ready-file", "runtime", "pythonw.exe", "GREENHOUSE_LAB_EXE"):
            self.assertIn(text, self.source)

    def test_edge_app_mode_with_its_own_profile(self):
        for text in ('"--app=', "--user-data-dir=", "--no-first-run", "--window-size=1280,860", "App Paths", r"Microsoft\Edge\Application\msedge.exe",
                     "ProgramFiles(x86)", "UseShellExecute = true"):
            self.assertIn(text, self.source)

    def test_single_instance_shutdown_and_timeout(self):
        for text in ("new Mutex(", "/api/shutdown", "X-GL-Token", "< 80", "20 s"):
            self.assertIn(text, self.source)

    def test_no_shell_execution_of_user_text(self):
        self.assertNotIn("cmd.exe", self.source)
        self.assertNotIn("/c ", self.source)


@unittest.skipUnless((ROOT / "tools/releases").is_dir(), "tools/ is not in this bundle")
class IconAndVersion(unittest.TestCase):
    @staticmethod
    def entries(ico):
        """[(size, decoded RGBA rows)] of an ICO that holds PNG images."""
        make_icon = load("tools/releases/make_icon.py", "make_icon")
        count = int.from_bytes(ico[4:6], "little")
        out = []
        for i in range(count):
            e = ico[6 + 16 * i:22 + 16 * i]
            size, offset = int.from_bytes(e[8:12], "little"), int.from_bytes(e[12:16], "little")
            w, h, rows = make_icon.decode_png(ico[offset:offset + size])
            out.append((e[0] or 256, w, h, [bytes(r) for r in rows]))
        return out

    def test_committed_icon_is_what_the_script_makes(self):
        # The pixels must match. The PNG bytes can differ between zlib builds (Linux and Windows), so they are not compared.
        make_icon = load("tools/releases/make_icon.py", "make_icon")
        width, height, rows = make_icon.decode_png((ROOT / "brand/logo-512.png").read_bytes())
        pngs = [(s, make_icon.encode_png(make_icon.resample(rows, width, height, s), s)) for s in make_icon.SIZES]
        self.assertEqual(self.entries((ROOT / "brand/greenhouse-lab.ico").read_bytes()), self.entries(make_icon.build_ico(pngs)))

    def test_icon_has_the_standard_sizes(self):
        data = (ROOT / "brand/greenhouse-lab.ico").read_bytes()
        self.assertEqual(data[:4], b"\0\0\1\0")
        count = int.from_bytes(data[4:6], "little")
        self.assertEqual(count, 6)
        self.assertEqual(data[6 + 16 * 5], 0)  # 256 px is stored as 0

    def test_assembly_info_carries_name_company_and_version(self):
        build = load("tools/releases/build_release.py", "build_release")
        text = build.assembly_info("0.6.0")
        self.assertIn('AssemblyProduct("Greenhouse Lab")', text)
        self.assertIn('AssemblyCompany("Greenhouse Lab")', text)
        self.assertIn('AssemblyFileVersion("0.6.0.0")', text)
        pyproject = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
        self.assertIn('version = "%s"' % build.project_version(ROOT), pyproject)

    @unittest.skipUnless(CSC.is_file() and os.name == "nt", "needs the .NET Framework compiler")
    def test_launcher_compiles_with_icon_and_version_resource(self):
        build = load("tools/releases/build_release.py", "build_release")
        with tempfile.TemporaryDirectory() as t:
            info = Path(t) / "AssemblyInfo.cs"
            info.write_text(build.assembly_info(build.project_version(ROOT)), encoding="utf-8")
            exe = Path(t) / "x.exe"
            done = subprocess.run([str(CSC), "/nologo", "/target:winexe", "/optimize+", "/debug-", "/win32icon:" + str(ROOT / "brand/greenhouse-lab.ico"),
                                   "/reference:System.Windows.Forms.dll", "/reference:System.Management.dll", "/out:" + str(exe),
                                   str(ROOT / "Launcher.cs"), str(info)], capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            self.assertNotIn("warning", done.stdout)
            script = "$i=(Get-Item -LiteralPath $env:GL_EXE).VersionInfo; '{0}|{1}|{2}' -f $i.ProductName,$i.CompanyName,$i.FileVersion"
            out = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script], env=dict(os.environ, GL_EXE=str(exe)),
                                 capture_output=True, text=True).stdout.strip()
            self.assertEqual(out, "Greenhouse Lab|Greenhouse Lab|%s.0" % build.project_version(ROOT))
            self.assertGreater(exe.stat().st_size, 16000)  # the icon is inside


class PackageData(unittest.TestCase):
    def test_recommended_copy_is_what_the_build_writes(self):
        site = ROOT / "web/data/models/studio-01-optimized.json"
        if not site.is_file():
            self.skipTest("web/ is not in this bundle")
        build = load("tools/releases/build_release.py", "build_release")
        self.assertEqual((ROOT / "persian_sunspace/recommended.json").read_text(encoding="utf-8").replace("\r\n", "\n"),
                         build.trim_recommended(json.loads(site.read_text(encoding="utf-8"))))

    def test_pyproject_ships_ui_rules_measures_and_settings(self):
        text = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
        for needle in ('name = "greenhouse-lab"', '"web/*.js"', '"*.json"', '"*/measure.rb"', "persian_sunspace.native", "openstudio-greenhouse-lab = "):
            self.assertIn(needle, text)
        for name in ("measure.rb", "measure.xml"):
            for measure in ("greenhouse_doctor", "greenhouse_performance_report", "greenhouse_window_control", "persian_sunspace_retrofit"):
                self.assertTrue((ROOT / "measures" / measure / name).is_file())


if __name__ == "__main__":
    unittest.main()
