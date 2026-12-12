"""The `doctor` command of the OpenStudio setup helper: read-only checks on fake installs."""
from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from persian_sunspace import openstudio_setup as setup

EXE = "OpenStudioApp.exe" if os.name == "nt" else "OpenStudioApp"
OURS = {
    "greenhouse_a": {"uid": "11111111-1111-4111-8111-111111111111", "version_id": "current-id", "name": "Measure A"},
    "greenhouse_b": {"uid": "22222222-2222-4222-8222-222222222222", "version_id": "current-id-b", "name": "Measure B"},
}
PLAT = {"system": "Windows", "arch": "x86_64", "ubuntu": None}


def make_app(base, folder, eplus, exe=EXE):
    root = base / folder
    (root / "bin").mkdir(parents=True)
    binary = root / "bin" / exe
    binary.write_bytes(b"x")
    binary.chmod(0o755)
    (root / "EnergyPlus").mkdir()
    (root / "EnergyPlus" / "Energy+.idd").write_bytes(f"!IDD_Version {eplus}\n!rest of the dictionary\n".encode())
    return root


def make_measure(root, folder, uid, version_id, modified="20250101T000000Z"):
    (root / folder).mkdir(parents=True)
    (root / folder / "measure.xml").write_text(
        f"<measure><uid>{uid}</uid><version_id>{version_id}</version_id>"
        f"<version_modified>{modified}</version_modified><display_name>x</display_name></measure>", encoding="utf-8")


def make_plugin(base, year, version):
    plugins = base / f"SketchUp {year}" / "SketchUp" / "Plugins"
    plugins.mkdir(parents=True)
    (plugins / "openstudio.rb").write_text(f'module OpenStudio\n  SKETCHUPPLUGIN_VERSION = "{version}"\nend\n', encoding="utf-8")
    return plugins


def statuses(findings, status):
    return [f for f in findings if f[0] == status]


HOSTILE = "evil" + chr(27) + "[31m" + chr(0x202e) + "folder"


def hostile_name(base):
    """A folder name with an escape code and a bidi override; Windows refuses the escape character."""
    try:
        (base / HOSTILE).mkdir()
        (base / HOSTILE).rmdir()
        return HOSTILE
    except OSError:
        return HOSTILE.replace(chr(27), "")


def snapshot(base):
    return {str(p): (p.read_bytes(), p.stat().st_mtime_ns) if p.is_file() else None for p in sorted(base.rglob("*"))}


class InstallTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.base = Path(self._tmp.name)

    def test_nested_folder_version_and_eplus(self):
        root = self.base / "Programs"
        make_app(root / "OpenStudioApplication-1.12.0", "OpenStudioApplication-1.12.0-rc2+abc-Windows", "25.2.0")
        make_app(self.base, "openstudioapplication-1.10.0", "25.1.0")
        installs = setup.find_installs([root, self.base])
        self.assertEqual({(i["version"], i["energyplus"]) for i in installs}, {("1.12.0-rc2", "25.2.0"), ("1.10.0", "25.1.0")})
        findings = setup.check_installs(installs)
        self.assertEqual(statuses(findings, setup.PROBLEM), [])
        self.assertEqual(len(statuses(findings, setup.OK)), 2)
        notes = " ".join(f[2] for f in statuses(findings, setup.NOTE))
        self.assertIn("release candidate", notes)
        self.assertIn("Several Applications", notes)
        self.assertIn("SDK 3.10 and 3.11", notes)

    def test_mismatched_energyplus_is_a_problem(self):
        make_app(self.base, "OpenStudioApplication-1.10.0", "25.2.0")
        findings = setup.check_installs(setup.find_installs([self.base]))
        problems = statuses(findings, setup.PROBLEM)
        self.assertEqual(len(problems), 1)
        self.assertIn("25.2", problems[0][2] + problems[0][3] or "")
        self.assertIn("openstudio.py app", problems[0][3])

    def test_sdk_and_missing_app(self):
        (self.base / "openstudio-3.11.0" / "bin").mkdir(parents=True)
        cli = self.base / "openstudio-3.11.0" / "bin" / ("openstudio.exe" if os.name == "nt" else "openstudio")
        cli.write_bytes(b"x")
        cli.chmod(0o755)
        (self.base / "openstudio-3.11.0" / "EnergyPlus").mkdir()
        (self.base / "openstudio-3.11.0" / "EnergyPlus" / "Energy+.idd").write_bytes(b"!IDD_Version 25.2.0\n")
        installs = setup.find_installs([self.base])
        self.assertEqual([(i["kind"], i["version"]) for i in installs], [("sdk", "3.11.0")])
        findings = setup.check_installs(installs)
        self.assertEqual(len(statuses(findings, setup.PROBLEM)), 1)  # no Application
        self.assertIn("openstudio.py app", statuses(findings, setup.PROBLEM)[0][3])
        self.assertTrue(statuses(findings, setup.OK))

    def test_idd_read_is_bounded(self):
        root = make_app(self.base, "OpenStudioApplication-1.11.0", "25.2.0")
        (root / "EnergyPlus" / "Energy+.idd").write_bytes(b"!" + b"x" * 5000 + b"\n!IDD_Version 25.2.0\n")
        self.assertIsNone(setup.inspect_install(root)["energyplus"])


class MeasuresTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)

    def test_versions_duplicates_and_unrelated(self):
        make_measure(self.root, "greenhouse_a", OURS["greenhouse_a"]["uid"], "current-id")
        make_measure(self.root, "greenhouse_b", OURS["greenhouse_b"]["uid"], "older-id", "20240101T000000Z")
        make_measure(self.root, "greenhouse_b_copy", OURS["greenhouse_b"]["uid"], "current-id-b")
        make_measure(self.root, "someone_elses", "99999999-9999-4999-8999-999999999999", "zzz")
        findings = setup.check_measures(self.root, OURS)
        self.assertEqual([f[0] for f in findings if "Measure A" in f[2]], [setup.OK])
        self.assertEqual(len(statuses(findings, setup.PROBLEM)), 1)
        self.assertIn("same ID", statuses(findings, setup.PROBLEM)[0][2])
        note = next(f for f in findings if f[0] == setup.NOTE and "different version" in f[2])
        self.assertIn("20240101T000000Z", note[2])
        self.assertNotIn("someone_elses", " ".join(f[2] for f in findings))

    def test_missing_measure_gets_the_install_command(self):
        make_measure(self.root, "greenhouse_a", OURS["greenhouse_a"]["uid"], "current-id")
        findings = setup.check_measures(self.root, OURS)
        missing = next(f for f in findings if "Measure B" in f[2])
        self.assertEqual(missing[0], setup.NOTE)
        self.assertIn("install.py", missing[3])

    def test_doctype_and_big_files_are_rejected(self):
        folder = self.root / "evil"
        folder.mkdir()
        xml = folder / "measure.xml"
        xml.write_text('<!DOCTYPE x [<!ENTITY a "b">]><measure><uid>1</uid></measure>', encoding="utf-8")
        with self.assertRaises(ValueError):
            setup.measure_info(xml)
        xml.write_bytes(b"<measure>" + b" " * 300_000 + b"</measure>")
        with self.assertRaises(ValueError):
            setup.measure_info(xml)
        xml.write_bytes(b"\xff\xfe<\x00m\x00>\x00")
        with self.assertRaises(ValueError):
            setup.measure_info(xml)
        findings = setup.check_measures(self.root, OURS)
        self.assertTrue(any("could not be read safely" in f[2] for f in findings))

    def test_symlink_is_reported_not_followed(self):
        target = self.root / "real"
        make_measure(target, "m", OURS["greenhouse_a"]["uid"], "current-id")
        library = self.root / "lib"
        library.mkdir()
        try:
            (library / "linked").symlink_to(target / "m", target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symbolic links are not available")
        findings = setup.check_measures(library, OURS)
        self.assertTrue(any("is a link" in f[2] for f in findings))
        self.assertFalse(any(f[0] == setup.OK for f in findings))

    def test_repository_measures_are_found(self):
        found = setup.our_measures()
        self.assertTrue(found)
        self.assertTrue(all(v["uid"] and v["version_id"] for v in found.values()))


class SketchUpTest(unittest.TestCase):
    def test_plugin_lines(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            roots = {2025: make_plugin(base, 2025, "1.11.0"), 2026: make_plugin(base, 2026, "1.11.0")}
            (base / "SketchUp 2024" / "SketchUp" / "Plugins").mkdir(parents=True)
            roots[2024] = base / "SketchUp 2024" / "SketchUp" / "Plugins"
            app = [{"kind": "app", "version": "1.11.0"}]
            findings = setup.check_sketchup(roots, app)
            ok = [f for f in findings if f[0] == setup.OK]
            self.assertEqual(len(ok), 1)
            self.assertIn("2025", ok[0][2])
            problem = statuses(findings, setup.PROBLEM)
            self.assertEqual(len(problem), 1)
            self.assertIn("2026", problem[0][2])
            self.assertIn("1.12", problem[0][2])
            self.assertEqual(problem[0][3], "uv run openstudio.py sketchup --sketchup 2026 --update")
            self.assertTrue(any("2024" in f[2] and "not installed" in f[2] for f in findings))

    def test_plugin_against_newest_application(self):
        with tempfile.TemporaryDirectory() as tmp:
            roots = {2025: make_plugin(Path(tmp), 2025, "1.11.0")}
            findings = setup.check_sketchup(roots, [{"kind": "app", "version": "1.12.0-rc2"}])
            self.assertTrue(any(f[0] == setup.NOTE and "needs OpenStudio Application 1.11" in f[2] and f[3] == setup.MATRIX_URL for f in findings))


class StartupTest(unittest.TestCase):
    def test_missing_library_and_measures_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            gone = Path(tmp) / "gone.osm"
            findings = setup.check_startup(PLAT, [], [str(gone)], Path(tmp) / "nope", True)
            problems = statuses(findings, setup.PROBLEM)
            self.assertEqual(len(problems), 2)
            self.assertIn("Change Default Libraries", problems[0][3])
            text = " ".join(f[2] + (f[3] or "") for f in findings)
            self.assertIn("OPENSTUDIO_APPLICATION_DEBUG", text)
            self.assertIn("issues/687", text)
            self.assertIn("issues/898", text)

    def test_macos_note(self):
        findings = setup.check_startup({"system": "Darwin", "arch": "arm64", "ubuntu": None},
                                       [{"kind": "app", "version": "1.11.1", "exe": Path("/x/OpenStudioApp")}], [], Path.home(), False)
        self.assertTrue(any("#898" in f[2] for f in findings))
        self.assertEqual(statuses(findings, setup.PROBLEM), [])


class FakeWinreg:
    """Just enough of winreg for a Qt beginWriteArray("library") layout; replaces the real module."""
    HKEY_CURRENT_USER = "HKCU"
    KEY_READ = 0x20019

    def __init__(self, tree):
        self.tree = tree
        self.opened = []

    class _Key:
        def __init__(self, node):
            self.node = node

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    def OpenKey(self, parent, sub, reserved=0, access=0):
        self.opened.append((sub, access))
        node = self.tree if parent == self.HKEY_CURRENT_USER else parent.node
        for part in sub.split("\\"):
            if part not in node["keys"]:
                raise FileNotFoundError(sub)
            node = node["keys"][part]
        return self._Key(node)

    def EnumKey(self, key, index):
        names = list(key.node["keys"])
        if index >= len(names):
            raise OSError("no more data")
        return names[index]

    def QueryValueEx(self, key, name):
        if name not in key.node["values"]:
            raise FileNotFoundError(name)
        return key.node["values"][name], 1


def library_tree(entries):
    keys = {str(n): {"keys": {}, "values": v} for n, v in enumerate(entries, 1)}
    lib = {"keys": keys, "values": {"size": len(entries)}}
    path = r"Software\OpenStudioCoalition\OpenStudioApp\library".split("\\")
    node = lib
    for part in reversed(path):
        node = {"keys": {part: node}, "values": {}}
    return node


class RegistryLibrariesTest(unittest.TestCase):
    def test_qt_array_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            here = Path(tmp) / "here.osm"
            here.write_text("x")
            gone = Path(tmp) / "gone.osm"
            tree = library_tree([
                {"path": "OpenStudio/lib/default.osm", "is_resource": "true"},
                {"path": str(here), "is_resource": "false"},
                {"path": str(gone), "is_resource": 0},
            ])
            fake = FakeWinreg(tree)
            apps = [{"kind": "app", "version": "1.10.0", "folder": Path(tmp) / "old"},
                    {"kind": "app", "version": "1.12.0-rc2", "folder": Path(tmp) / "new"}]
            libraries = setup.registry_libraries(apps, winreg=fake)
            self.assertEqual(libraries, [str(Path(tmp) / "new" / "Resources" / "OpenStudio/lib/default.osm"), str(here), str(gone)])
            self.assertTrue(all(access == fake.KEY_READ for _, access in fake.opened))
            # Resource entries cannot be checked without an Application: skipped, never reported missing.
            self.assertEqual(setup.registry_libraries([], winreg=FakeWinreg(tree)), [str(here), str(gone)])
            # The resource file does not exist either; only the missing absolute path is a problem.
            findings = setup.check_startup(PLAT, [], setup.registry_libraries([], winreg=FakeWinreg(tree)), Path(tmp), False)
            problems = statuses(findings, setup.PROBLEM)
            self.assertEqual(len(problems), 1)
            self.assertIn(str(gone), problems[0][2])

    def test_no_key(self):
        self.assertEqual(setup.registry_libraries([], winreg=FakeWinreg({"keys": {}, "values": {}})), [])


class CleanTest(unittest.TestCase):
    def test_install_with_hostile_folder_and_version(self):
        bad = {"kind": "app", "version": "1.11.0" + chr(27) + "[31m" + chr(0x202e), "energyplus": None,
               "folder": Path("C:/x") / HOSTILE, "exe": Path("C:/x") / HOSTILE / EXE}
        text = " ".join(f[2] + (f[3] or "") for f in setup.check_installs([bad]) + setup.check_startup(PLAT, [bad], [], Path.home(), False))
        self.assertIn("evil[31mfolder", text)
        self.assertNotIn(chr(27), text)
        self.assertNotIn(chr(0x202e), text)

    def test_control_characters_removed(self):
        self.assertEqual(setup.clean("a\x1b[31mb\u202ec\x00\x7f\x85d"), "a[31mbcd")

    def test_hostile_folder_name_in_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            make_measure(root, hostile_name(root), OURS["greenhouse_a"]["uid"], "old")
            findings = setup.check_measures(root, OURS)
            text = " ".join(f[2] + (f[3] or "") for f in findings)
            self.assertIn("evil", text)
            self.assertNotIn("\x1b", text)
            self.assertNotIn("\u202e", text)


class OnlineTest(unittest.TestCase):
    def test_newer_release_is_a_note(self):
        rels = {"app": [{"tag_name": "v1.12.0-rc3", "prerelease": True}, {"tag_name": "v1.11.1"}, {"tag_name": "v1.13.0-alpha1"}],
                "sdk": [{"tag_name": "v3.11.0"}]}
        installs = [{"kind": "app", "version": "1.12.0-rc2"}, {"kind": "sdk", "version": "3.11.0"}]
        findings = setup.check_online(installs, fetch=lambda kind: rels[kind])
        self.assertEqual(findings[0][0], setup.NOTE)
        self.assertIn("1.12.0-rc3", findings[0][2])
        self.assertEqual(findings[1][0], setup.OK)
        self.assertIn("(release candidate)", findings[0][2])
        self.assertNotIn("alpha", findings[0][2])

    def test_prerelease_flag_and_alpha_beta(self):
        rels = [{"tag_name": "v2.0.0", "prerelease": True}, {"tag_name": "v1.9.0-beta1", "prerelease": True},
                {"tag_name": "v1.5.0", "prerelease": False}, {"tag_name": "v1.6.0-rc1", "prerelease": True}]
        with mock.patch.object(setup, "releases", return_value=rels):
            findings = setup.check_online([{"kind": "app", "version": "1.5.0"}])
        self.assertIn("1.6.0-rc1 (release candidate)", findings[0][2])
        self.assertNotIn("2.0.0", findings[0][2])
        self.assertNotIn("beta", findings[0][2])


class DoctorCommandTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.base = Path(self._tmp.name)
        make_app(self.base / "apps", "OpenStudioApplication-1.12.0-rc2+abc-Windows", "25.2.0")
        make_app(self.base / "apps", "OpenStudioApplication-1.10.0", "25.2.0")  # mismatched
        self.measures = self.base / "My Measures"
        make_measure(self.measures, "greenhouse_a", OURS["greenhouse_a"]["uid"], "current-id")
        make_measure(self.measures, "other", "99999999-9999-4999-8999-999999999999", "x")
        self.sketchup = {2025: make_plugin(self.base / "su", 2025, "1.11.0"), 2026: make_plugin(self.base / "su", 2026, "1.11.0")}
        for target, value in (
            (setup, {"install_roots": lambda: [self.base / "apps"], "sketchup_roots": lambda plat: self.sketchup,
                     "registry_libraries": lambda apps=(): [], "configured_measures_dir": lambda: None, "our_measures": lambda: OURS}),
        ):
            for name, fn in value.items():
                patcher = mock.patch.object(target, name, fn)
                patcher.start()
                self.addCleanup(patcher.stop)
        env = mock.patch.dict(os.environ, {"OPENSTUDIO_MEASURES_DIR": ""})
        env.start()
        self.addCleanup(env.stop)

    def run_main(self, *argv):
        out = StringIO()
        with redirect_stdout(out):
            code = setup.main(list(argv))
        return code, out.getvalue()

    def test_json_output_and_exit_code(self):
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("network used")):
            code, text = self.run_main("doctor", "--json", "--measures-dir", str(self.measures))
        data = json.loads(text)
        self.assertEqual(code, 1)
        self.assertFalse(data["ok"])
        self.assertEqual({f["status"] for f in data["findings"]} - {"OK", "NOTE", "PROBLEM"}, set())
        self.assertGreaterEqual(len([f for f in data["findings"] if f["status"] == "PROBLEM"]), 2)  # EnergyPlus and SketchUp 2026
        self.assertTrue(any("skipped" in f["text"] for f in data["findings"]))

    def test_exit_zero_without_problems(self):
        import shutil
        shutil.rmtree(self.base / "apps" / "OpenStudioApplication-1.10.0")
        del self.sketchup[2026]
        code, text = self.run_main("doctor", "--measures-dir", str(self.measures))
        self.assertEqual(code, 0, text)
        self.assertIn("0 problem(s)", text)
        self.assertIn("OK", text)

    def test_text_report_has_next_steps(self):
        code, text = self.run_main("doctor", "--measures-dir", str(self.measures))
        self.assertEqual(code, 1)
        self.assertIn("PROBLEM", text)
        self.assertIn("Next: uv run openstudio.py sketchup --sketchup 2026 --update", text)

    def test_top_level_flag(self):
        code, text = self.run_main("--doctor", "--json", "--measures-dir", str(self.measures))
        self.assertEqual(code, 1)
        self.assertIn("findings", json.loads(text))

    def test_json_flag_in_every_position(self):
        for argv in (("--json", "doctor"), ("doctor", "--json"), ("--doctor", "--json")):
            code, text = self.run_main(*argv, "--measures-dir", str(self.measures))
            self.assertIn("findings", json.loads(text), argv)

    def test_hostile_names_never_reach_the_output(self):
        make_app(self.base / "apps", "OpenStudioApplication-1.11.0" + hostile_name(self.base)[4:], "25.2.0")
        for argv in (("doctor", "--measures-dir", str(self.measures)), ("doctor", "--json", "--measures-dir", str(self.measures))):
            _code, text = self.run_main(*argv)
            self.assertNotIn("\x1b", text)
            self.assertNotIn("\u202e", text)
            self.assertNotIn("\u202e", text)

    def test_app_override(self):
        app = self.base / "apps" / "OpenStudioApplication-1.10.0"
        code, text = self.run_main("doctor", "--json", "--app", str(app / "bin" / EXE), "--measures-dir", str(self.measures))
        versions = [f["text"] for f in json.loads(text)["findings"] if f["section"] == setup.S_APP]
        self.assertTrue(any("1.10.0" in t for t in versions))
        self.assertFalse(any("1.12.0" in t for t in versions))

    def test_read_only(self):
        before = snapshot(self.base)
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("network used")), \
                mock.patch("subprocess.run", side_effect=AssertionError("program run")), \
                mock.patch("subprocess.Popen", side_effect=AssertionError("program run")):
            self.run_main("doctor", "--measures-dir", str(self.measures))
            self.run_main("doctor", "--json", "--measures-dir", str(self.measures))
        self.assertEqual(snapshot(self.base), before)

    def test_online_uses_releases(self):
        rels = [{"tag_name": "v9.0.0", "prerelease": False}]
        with mock.patch.object(setup, "releases", return_value=rels):
            code, text = self.run_main("doctor", "--json", "--online", "--measures-dir", str(self.measures))
        online = [f for f in json.loads(text)["findings"] if f["section"] == setup.S_ONLINE]
        self.assertTrue(any("9.0.0" in f["text"] for f in online))


if __name__ == "__main__":
    unittest.main()
