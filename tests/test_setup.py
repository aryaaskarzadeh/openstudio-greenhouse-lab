"""The OpenStudio setup helper, offline: asset choice, gated releases and the plug-in install."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
import unittest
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


if __name__ == "__main__":
    unittest.main()
