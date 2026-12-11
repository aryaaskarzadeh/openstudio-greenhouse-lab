"""The OpenStudio setup helper, offline: asset choice, gated releases and the plug-in install."""
from contextlib import redirect_stdout
import hashlib
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import zipfile

from persian_sunspace import openstudio_setup as setup

APP = {"tag_name": "v1.12.0-rc2", "prerelease": True, "assets": [
    {"name": "OpenStudioApplication-1.12.0-rc2+2c9f7455ef-Windows.exe", "size": 1},
    {"name": "OpenStudioApplication-1.12.0-rc2+2c9f7455ef-macOS13-arm64.dmg", "size": 1},
    {"name": "OpenStudioApplication-1.12.0-rc2+2c9f7455ef-macOS13-x86_64.dmg", "size": 1},
    {"name": "OpenStudioApplication-1.12.0-rc2+2c9f7455ef-Ubuntu24.04.deb", "size": 1},
]}
SDK = {"tag_name": "v3.11.0", "assets": [
    {"name": "OpenStudio-3.11.0+241b8abb4d-Ubuntu-22.04-x86_64.deb", "size": 1},
    {"name": "OpenStudio-3.11.0+241b8abb4d-Ubuntu-24.04-arm64.deb", "size": 1},
    {"name": "OpenStudio-3.11.0+241b8abb4d-Darwin-arm64.dmg", "size": 1},
]}
GATED = {"tag_name": "v1.11.1", "prerelease": False, "assets": []}
# GitHub's digest string for the three bytes b"abc" is computed in the tests that need it.


def plat(system, arch="x86_64", ubuntu=None):
    return {"system": system, "arch": arch, "ubuntu": ubuntu}


class SetupTest(unittest.TestCase):
    def test_asset_for_each_platform(self):
        self.assertTrue(setup.pick_asset("app", APP, plat("Windows"))["name"].endswith("Windows.exe"))
        self.assertIn("arm64", setup.pick_asset("app", APP, plat("Darwin", "arm64"))["name"])
        self.assertIn("x86_64", setup.pick_asset("app", APP, plat("Darwin"))["name"])
        self.assertTrue(setup.pick_asset("app", APP, plat("Linux", ubuntu="24.04"))["name"].endswith("Ubuntu24.04.deb"))
        self.assertIsNone(setup.pick_asset("app", APP, plat("Linux", ubuntu="20.04")))
        self.assertIn("24.04-arm64", setup.pick_asset("sdk", SDK, plat("Linux", "arm64", "24.04"))["name"])

    def test_members_only_releases_are_labelled(self):
        _v, asset, status, notes = setup.describe("app", GATED, plat("Windows"))
        self.assertIsNone(asset)
        self.assertIn("openstudiocoalition.org", status)
        self.assertIn("SDK 3.11", notes)
        _v, _a, status, notes = setup.describe("app", APP, plat("Windows"))
        self.assertIn("direct download", status)
        self.assertIn("release candidate", notes)

    def test_plugin_line_follows_the_matrix(self):
        self.assertEqual(setup.plugin_for(2024)[0], "1.11")
        self.assertEqual(setup.plugin_for(2025)[0], "1.11")
        self.assertEqual(setup.plugin_for(2026)[0], "1.12")
        self.assertIsNone(setup.plugin_for(2022)[0])

    def make_rbz(self, folder, members):
        path = folder / "plugin.rbz"
        with zipfile.ZipFile(path, "w") as z:
            for name, data in members.items():
                z.writestr(name, data)
        return path

    def test_plugin_install_update_and_unsafe_archive(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            plugins = base / "SketchUp 2024" / "SketchUp" / "Plugins"
            rbz = self.make_rbz(base, {"openstudio.rb": "loader", "openstudio/lib/a.rb": "code"})
            with redirect_stdout(StringIO()):
                setup.install_plugin(rbz, plugins)
            self.assertEqual((plugins / "openstudio/lib/a.rb").read_text(), "code")
            with self.assertRaises(setup.SetupError), redirect_stdout(StringIO()):
                setup.install_plugin(rbz, plugins)
            with redirect_stdout(StringIO()):
                setup.install_plugin(rbz, plugins, update=True)
            backups = list((plugins.parent / "OpenStudio-Plugin-Backups").iterdir())
            self.assertEqual(len(backups), 1)
            evil = self.make_rbz(base, {"openstudio.rb": "x", "../../escape.rb": "x"})
            with self.assertRaises(setup.SetupError), redirect_stdout(StringIO()):
                setup.install_plugin(evil, plugins, update=True)
            self.assertFalse((base / "SketchUp 2024" / "escape.rb").exists())
            other = self.make_rbz(base, {"something.rb": "x"})
            with self.assertRaises(setup.SetupError), redirect_stdout(StringIO()):
                setup.install_plugin(other, base / "empty")

    def test_downloads_only_from_github(self):
        with tempfile.TemporaryDirectory() as temp, self.assertRaises(setup.SetupError), redirect_stdout(StringIO()):
            setup.download({"name": "a.exe", "size": 1, "browser_download_url": "https://example.org/a.exe"}, Path(temp))
        with tempfile.TemporaryDirectory() as temp, self.assertRaises(setup.SetupError):
            setup.download({"name": "../a.exe", "size": 1, "browser_download_url": "https://github.com/x"}, Path(temp))

    def test_default_release_is_stable_then_rc_never_alpha(self):
        win = plat("Windows")
        sdk_stable = {"tag_name": "v3.11.0", "prerelease": False, "assets": [{"name": "OpenStudio-3.11.0-Windows.exe", "size": 1}]}
        sdk_alpha = {"tag_name": "v4.0.0-alpha", "prerelease": True, "assets": [{"name": "OpenStudio-4.0.0-alpha-Windows.exe", "size": 1}]}
        with mock.patch.object(setup, "releases", return_value=[sdk_alpha, sdk_stable]):
            self.assertEqual(setup.choose_release("sdk", None, win)["tag_name"], "v3.11.0")
            self.assertEqual(setup.choose_release("sdk", "4.0.0-alpha", win)["tag_name"], "v4.0.0-alpha")
        with mock.patch.object(setup, "releases", return_value=[sdk_alpha]), self.assertRaises(setup.SetupError):
            setup.choose_release("sdk", None, win)
        # Application, real shape: stable 1.9-1.11.1 have no files, 1.8.0 has, 1.12.0-rc2 has.
        app_beta = {"tag_name": "v1.13.0-beta", "prerelease": True, "assets": APP["assets"]}
        gated = lambda tag: {"tag_name": tag, "prerelease": False, "assets": []}
        old = {"tag_name": "v1.8.0", "prerelease": False, "assets": [{"name": "OpenStudioApplication-1.8.0-Windows.exe", "size": 1}]}
        rels = [gated("v1.11.1"), gated("v1.10.0"), old, app_beta, APP]
        with mock.patch.object(setup, "releases", return_value=rels):
            self.assertEqual(setup.choose_release("app", None, win)["tag_name"], "v1.12.0-rc2")
        # Newest stable is gated and no newer rc exists: the newest usable stable.
        with mock.patch.object(setup, "releases", return_value=[gated("v1.12.1"), old, APP]):
            self.assertEqual(setup.choose_release("app", None, win)["tag_name"], "v1.8.0")

    def test_sketchup_choice_still_follows_the_year(self):
        asset = {"name": "openstudio-sketchup-plugin.rbz", "size": 1, "browser_download_url": "https://github.com/x/y.rbz"}
        rels = [{"tag_name": "v1.12.0-rc1", "prerelease": True, "assets": [asset]},
                {"tag_name": "v1.11.1", "prerelease": False, "assets": [asset]}]
        args = setup.argparse.Namespace(sketchup=2024, version=None, plugins_dir="plugins", dir=None, update=False, dry_run=True, allow_unverified=False)
        out = StringIO()
        with mock.patch.object(setup, "releases", return_value=rels), redirect_stdout(out):
            setup.cmd_sketchup(args, plat("Windows"))
        self.assertIn("Plug-in 1.11.1 for SketchUp 2024", out.getvalue())
        args.sketchup = 2026
        out = StringIO()
        with mock.patch.object(setup, "releases", return_value=rels), redirect_stdout(out):
            setup.cmd_sketchup(args, plat("Windows"))
        self.assertIn("Plug-in 1.12.0-rc1 for SketchUp 2026", out.getvalue())

    def run_install(self, digest, extra=()):
        asset = {"name": "a-Windows.exe", "size": 3, "browser_download_url": "https://github.com/x/a.exe"}
        if digest:
            asset["digest"] = digest
        release = {"tag_name": "v1.0.0", "prerelease": False, "assets": [asset]}
        args = setup.argparse.Namespace(version=None, dir=None, download_only=False, dry_run=False, allow_unverified="--allow-unverified" in extra)
        out = StringIO()
        with tempfile.TemporaryDirectory() as temp:
            args.dir = temp
            (Path(temp) / "a-Windows.exe").write_bytes(b"abc")  # a cached file of the right size
            with mock.patch.object(setup, "choose_release", return_value=release), \
                    mock.patch.object(setup, "launch_installer") as launch, \
                    mock.patch.object(setup.urllib.request, "urlopen", return_value=_Resp(b"abc")), \
                    redirect_stdout(out):
                setup.cmd_install("app", args, plat("Windows"))
        return launch, out.getvalue()

    def test_unverified_files_are_not_launched(self):
        sha = hashlib.sha256(b"abc").hexdigest()
        launch, text = self.run_install(None)
        launch.assert_not_called()
        self.assertIn("could NOT be verified", text)
        self.assertIn(sha, text)
        launch, text = self.run_install(None, ("--allow-unverified",))
        launch.assert_called_once()
        launch, text = self.run_install("sha256:" + sha)
        launch.assert_called_once()
        self.assertIn("matches", text)
        with self.assertRaises(setup.SetupError):  # cached copy mismatches and so does the download
            self.run_install("sha256:" + "0" * 64)

    def test_cached_file_without_digest_is_downloaded_again(self):
        with tempfile.TemporaryDirectory() as temp, redirect_stdout(StringIO()):
            (Path(temp) / "a.exe").write_bytes(b"old")
            asset = {"name": "a.exe", "size": 3, "browser_download_url": "https://github.com/x/a.exe"}
            with mock.patch.object(setup.urllib.request, "urlopen", return_value=_Resp(b"new")):
                path, digest, verified = setup.download(asset, Path(temp), quiet=True)
            self.assertEqual(path.read_bytes(), b"new")
            self.assertFalse(verified)
            self.assertEqual(digest, hashlib.sha256(b"new").hexdigest())

    def test_apt_command_is_quoted_and_absolute(self):
        out = StringIO()
        with redirect_stdout(out):
            setup.launch_installer(Path("it's here.deb"), plat("Linux"))
        self.assertIn("sudo apt install", out.getvalue())
        self.assertIn(str(Path("it's here.deb").resolve()).replace("'", "'\"'\"'"), out.getvalue())


class _Resp:
    def __init__(self, data):
        self.data = data

    def read(self, _n=-1):
        data, self.data = self.data, b""
        return data

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


if __name__ == "__main__":
    unittest.main()
