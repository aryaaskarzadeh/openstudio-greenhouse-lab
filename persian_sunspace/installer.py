# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Install the Greenhouse Lab measures without running the model or any Ruby code."""
import argparse
import base64
import configparser
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import stat
import sys
import tempfile


VERSION = "0.6.0"
# Replaced at site build time. The pip package carries the same files as resources.
BUNDLE = ""
DIGEST = ""
UIDS = {
    "greenhouse_performance_report": "bea4279b-fdac-4d07-8526-7df59e76aa1c",
    "greenhouse_window_control": "1235c8a7-7c9b-4f15-ba64-fa8668b3d6dd",
    "persian_sunspace_retrofit": "c36d2035-af23-45be-b491-9f2b5b59d21e",
    "greenhouse_doctor": "ecb16e48-ce4b-4b09-bcc5-4a2840b8f2f5",
    "greenhouse_geometry": "d8e54ba1-c449-439b-a25b-29c755cf4187",
    "greenhouse_preset": "c971abfc-6aaf-49c3-9133-f87b8699c435",
}
# SHA-256 of earlier public releases, LF normalized: v0.3.0 (948d9ec, bfbc533,
# 6c42c44) and v0.4.0 (4a05509). These are replaced after a backup, without
# --update; any other content is treated as a local edit.
LEGACY = {
    "greenhouse_performance_report": (
        "3e8aa52814337dca7c57def5df5861eaebc272688935f9a44d5b1df2e3080cd9",
        "bd8088cad308c2a0900ef9f149a7496e2a5f75bdbebd91604c0c28019c724706",
    ),
    "greenhouse_window_control": (
        "7f625436f4ec2ab90b4ad4c0d0a7fa4442da1cd0d6f1b4dd57f979a64a19de51",
        "c561c60b729df6b6fdfb460ed84806131ac1dd628ae29866846b1e0d933ed144",
    ),
    "persian_sunspace_retrofit": (
        "32b23dccf6e13b30e3febd5eddf10d06e6a3c10697b6721d498451e0cff10a31",
        "33fbd2e6de53930641bfa51f284575f9cc62b9b5ce28a3838d8bc36857d209bf",
    ),
}


class InstallError(Exception):
    """Stop before altering an unknown library."""


RESOURCES = {
    "persian_sunspace_retrofit": ("resources/retrofit.rb",),
    # Geometry and Preset share their cover, crop and infiltration library (templates/data).
    "greenhouse_geometry": ("resources/greenhouse_data.json", "resources/greenhouse_presets.rb"),
    "greenhouse_preset": ("resources/greenhouse_data.json", "resources/greenhouse_presets.rb"),
}


def filenames(name):
    return ("measure.rb", "measure.xml") + RESOURCES.get(name, ())


def has_uid(name, contents):
    found = re.findall(rb"<uid>\s*([0-9a-fA-F-]+)\s*</uid>", contents)
    return found == [UIDS[name].encode()]


def payload():
    if BUNDLE:
        # Stored without compression so every build of install.py is byte-identical.
        raw = base64.b85decode(BUNDLE)
        if hashlib.sha256(raw).hexdigest() != DIGEST:
            raise InstallError("Bundle integrity check failed. Download the installer again.")
        data = {k: base64.b64decode(v, validate=True) for k, v in json.loads(raw).items()}
    else:
        here = Path(__file__).resolve().parent
        root = here / "native"
        if not root.is_dir() and (here.parent / "pyproject.toml").is_file():
            root = here.parent / "measures"
        data = {f"{name}/{f}": (root / name / f).read_bytes() for name in UIDS for f in filenames(name)}
    expected = {f"{name}/{f}" for name in UIDS for f in filenames(name)}
    if set(data) != expected or not all(0 < len(b) <= 1_000_000 for b in data.values()):
        raise InstallError("Incomplete or unexpected measure files.")
    if not all(has_uid(name, data[f"{name}/measure.xml"]) for name in UIDS):
        raise InstallError("Unexpected measure identity.")
    return data


def app_roots():
    if os.name == "nt":
        yield Path(os.environ.get("SystemDrive", "C:") + "/")
        for var in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
            if os.environ.get(var):
                yield Path(os.environ[var]) / ("Programs" if var == "LOCALAPPDATA" else "")
    else:
        yield from map(Path, ("/Applications", "/usr/local", "/opt", "/usr"))
        yield Path.home() / "Applications"
        yield Path.home() / ".local"


def app_candidates():
    executable = "OpenStudioApp.exe" if os.name == "nt" else "OpenStudioApp"
    mac = "OpenStudioApp.app/Contents/MacOS/OpenStudioApp"
    for root in app_roots():
        yield root / "bin" / executable
        yield root / mac
        for folder in root.glob("[Oo]pen[Ss]tudio*"):
            yield folder / "bin" / executable
            yield folder / mac
    for folder in os.get_exec_path():
        if folder and Path(folder).is_absolute():
            yield Path(folder) / executable


def detect_app(override=None):
    """Do not execute PATH entries or confuse the SDK with the desktop application."""
    override = override or os.getenv("OPENSTUDIO_APP")
    if override:
        p = Path(override).expanduser()
        candidates = [p, p / "bin/OpenStudioApp.exe", p / "bin/OpenStudioApp",
                      p / "Contents/MacOS/OpenStudioApp", p / "OpenStudioApp.app/Contents/MacOS/OpenStudioApp"]
    else:
        candidates = app_candidates()
    apps = [p for p in candidates if p.name.lower() in ("openstudioapp", "openstudioapp.exe")
            and p.is_file() and p.stat().st_size and os.access(p, os.X_OK)]
    if not apps:
        raise InstallError("OpenStudio Application is not installed or was not found. "
                           "Install the desktop application from https://openstudiocoalition.org/ "
                           "or set --app to its executable. The SDK alone is insufficient.")
    def version(path):
        match = re.search(r"openstudio(?:application|app)[- ]?(\d+(?:\.\d+)+)", str(path), re.I)
        return tuple(map(int, match[1].split("."))) if match else ()
    return max(apps, key=version).resolve()


def preference():
    """OpenStudio Coalition UserSettings.cpp uses QSettings(org, 'BCLMeasure')."""
    if os.name == "nt":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\OpenStudioCoalition\BCLMeasure") as key:
                return winreg.QueryValueEx(key, "userMeasuresDir")[0]
        except FileNotFoundError:
            return None
    if sys.platform == "darwin":
        folder = Path.home() / "Library/Preferences"
        for prefix in ("com.OpenStudioCoalition", "org.openstudiocoalition", "OpenStudioCoalition"):
            path = folder / (prefix + ".BCLMeasure.plist")
            if path.is_file():
                with path.open("rb") as stream:
                    return plistlib.load(stream).get("userMeasuresDir")
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    path = config / "OpenStudioCoalition/BCLMeasure.conf"
    if path.is_file():
        cfg = configparser.ConfigParser(interpolation=None)
        cfg.read_string(path.read_text(encoding="utf-8-sig"))
        return cfg.get("General", "userMeasuresDir", fallback="").strip('"')
    return None


def library(override=None):
    explicit = override or os.getenv("OPENSTUDIO_MEASURES_DIR")
    setting = explicit or preference()
    if setting and not isinstance(setting, (str, Path)):
        raise InstallError("Cannot read My Measures. Use --measures-dir with an absolute path.")
    root = Path(setting).expanduser() if setting else Path.home() / "OpenStudio/Measures"
    if not root.is_absolute() or ".." in root.parts or root == root.parent or root == Path.home():
        raise InstallError("Use an absolute My Measures directory, not a drive root.")
    if setting and not explicit and not root.is_dir():
        raise InstallError(f"Configured My Measures is unavailable: {root}. Check Preferences or --measures-dir.")
    return root


def reject_link(path):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise InstallError(f"Refusing a symbolic link or junction: {path}")


OS_JUNK = {".DS_Store", "Thumbs.db", "desktop.ini", "Icon\r"}


def inspect_folder(folder, data, update):
    reject_link(folder)
    if not folder.exists():
        return "missing"
    name = folder.name
    if not folder.is_dir():
        raise InstallError(f"Name conflict: {folder}")
    found = {}
    has_resources = name in RESOURCES
    for location in [folder, folder / "resources"] if has_resources and (folder / "resources").is_dir() else [folder]:
        for entry in location.iterdir():
            reject_link(entry)
            if entry == folder / "resources" and has_resources and entry.is_dir():
                continue
            # Files the desktop adds by itself (Finder, Explorer) are not local edits.
            if entry.name in OS_JUNK and entry.is_file() and entry.stat().st_size < 1_000_000:
                continue
            key = entry.relative_to(folder).as_posix()
            if key not in filenames(name) or not entry.is_file() or entry.stat().st_size > 1_000_000:
                raise InstallError(f"Unexpected local file. Move it out of My Measures first: {entry}")
            found[key] = entry.read_bytes().replace(b"\r\n", b"\n")
    if not has_uid(name, found.get("measure.xml", b"")):
        raise InstallError(f"Unrecognized measure. Refusing to replace {folder}.")
    if all(found.get(f) == data[f"{name}/{f}"].replace(b"\r\n", b"\n") for f in filenames(name)):
        return "current"
    digest = hashlib.sha256(b"".join(found[f] for f in filenames(name) if f in found)).hexdigest()
    if digest not in LEGACY.get(name, ()) and not update:
        raise InstallError(f"Local changes or another version in {folder}. Review it, then use --update to back it up and replace it.")
    return "update"


def plan(root, data, update):
    for path in (root, *root.parents):
        if path != path.parent:
            reject_link(path)
    if root.exists() and not root.is_dir():
        raise InstallError(f"Not a directory: {root}")
    return {name: inspect_folder(root / name, data, update) for name in UIDS}


def apply(root, data, states, update, backup_dir=None):
    changes = [n for n, state in states.items() if state != "current"]
    if not changes:
        return
    root.mkdir(exist_ok=True, parents=True)
    lock = root / ".greenhouse-lab-install.lock"
    try:
        lock.mkdir()
    except FileExistsError as exc:
        raise InstallError(f"Installation in progress. If interrupted, inspect the library and lock: {lock}") from exc
    try:
        if plan(root, data, update) != states:
            raise InstallError("Library changed during setup. Run again.")
        backup = None
        if "update" in states.values():
            base = Path(backup_dir).expanduser() if backup_dir else root.parent / "Greenhouse-Lab-Backups"
            if not base.is_absolute() or base.resolve().is_relative_to(root.resolve()) or base.drive != root.drive:
                raise InstallError("Choose a backup directory outside My Measures on the same drive.")
            reject_link(base)
            base.mkdir(exist_ok=True)
            backup = Path(tempfile.mkdtemp(prefix="before-" + VERSION + "-", dir=base))
            print("Backup:", backup)
        with tempfile.TemporaryDirectory(prefix=".greenhouse-stage-", dir=root) as temp:
            stage = Path(temp)
            for name in changes:
                for f in filenames(name):
                    target = stage / name / f
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(data[f"{name}/{f}"])
                if inspect_folder(stage / name, data, False) != "current":
                    raise InstallError("Staging verification failed.")
            moved, installed = [], []
            try:
                for name in changes:
                    dest = root / name
                    if states[name] == "update":
                        dest.rename(backup / name)
                        moved.append(name)
                    (stage / name).rename(dest)
                    installed.append(name)
                if set(plan(root, data, False).values()) != {"current"}:
                    raise InstallError("Final verification failed.")
            except BaseException:
                for name in reversed(installed):
                    (root / name).rename(stage / name)
                for name in reversed(moved):
                    (backup / name).rename(root / name)
                raise
    finally:
        lock.rmdir()


def main(argv=None):
    parser = argparse.ArgumentParser(prog="greenhouse-lab", description=__doc__)
    parser.add_argument("action", choices=("install", "check"), nargs="?", default="install")
    parser.add_argument("--app", help="OpenStudio Application executable or installation directory")
    parser.add_argument("--measures-dir", help="custom absolute My Measures directory")
    parser.add_argument("--backup-dir", help="backup location outside My Measures on the same drive")
    parser.add_argument("--dry-run", action="store_true", help="preview changes without writing")
    parser.add_argument("--update", action="store_true", help="back up and replace modified copies with the same measure IDs")
    parser.add_argument("--version", action="version", version=VERSION)
    args = parser.parse_args(argv)
    try:
        app = detect_app(args.app)
        root = library(args.measures_dir)
        print("OpenStudio Application:", app)
        print("My Measures:", root)
        data = payload()
        states = plan(root, data, args.update)
        for name, state in states.items():
            print(f"  {name}: {state}")
        if args.action == "check":
            return 0 if set(states.values()) == {"current"} else 3
        if args.dry_run:
            print("Preview only. No changes.")
            return 0
        apply(root, data, states, args.update, args.backup_dir)
        print("Greenhouse Lab", VERSION, f"ready. {len(UIDS)}/{len(UIDS)} measures verified.")
        print("Reopen OpenStudio Application and search My Measures for Greenhouse Lab.")
        return 0
    except (OSError, InstallError, ValueError, configparser.Error, plistlib.InvalidFileException) as exc:
        print(f"Greenhouse Lab: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
