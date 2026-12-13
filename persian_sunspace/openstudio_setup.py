# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Download OpenStudio Application, the OpenStudio SDK or the OpenStudio SketchUp
Plug-in in the version you choose, check it against GitHub's SHA-256 and start
its installer.

Examples:
  uv run openstudio.py                      choose interactively
  uv run openstudio.py list app             versions and whether they download directly
  uv run openstudio.py app                  newest OpenStudio Application with a public installer (a newer -rc when the latest stable is members-only)
  uv run openstudio.py app --version 1.8.0
  uv run openstudio.py sdk --version 3.11.0
  uv run openstudio.py sketchup --sketchup 2024
  uv run openstudio.py doctor               read-only health report of this computer (--json, --online)

Installers come only from the official GitHub releases of the OpenStudio
Coalition and NREL/NLR. Nothing is installed silently: the operating system's
own installer opens, and administrator approval stays with you.

Without --version the newest stable release is used if it has a file for your
computer. If it has none (the Application's 1.9+ stable releases are members-only),
a newer release candidate (-rc) is used, else the newest stable release that has a
file. Alpha and beta tags are never chosen automatically; ask for them with --version.

Integrity: a file is launched (or a SketchUp plug-in extracted) only after its
SHA-256 matched the digest GitHub publishes for it. A cached copy is reused only
when it matches that digest too. If GitHub publishes no digest the file is only
downloaded, its SHA-256 is printed, and you check it yourself; --allow-unverified
lets you launch it anyway. Stable
OpenStudio Application releases since 1.9 are published in the members area of
openstudiocoalition.org (a free account); for those the page opens instead.
"""
import argparse
import configparser
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import plistlib
import re
import shlex
import shutil
import stat
import subprocess  # nosec B404 - only runs macOS 'open' on the installer
import sys
import time
import unicodedata
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET  # nosec B405 - doctor only parses measure.xml after rejecting any '<!' declaration
import zipfile

VERSION = "0.7.1"

REPOS = {
    "app": "openstudiocoalition/OpenStudioApplication",
    "sdk": "NatLabRockies/OpenStudio",
    "sketchup": "openstudiocoalition/openstudio-sketchup-plugin",
}
LABELS = {
    "app": "OpenStudio Application",
    "sdk": "OpenStudio SDK (command line, no interface)",
    "sketchup": "OpenStudio SketchUp Plug-in",
}
# OpenStudio Application version -> the SDK (and so the EnergyPlus) it ships with.
APP_SDK = {"1.12": "3.11", "1.11": "3.11", "1.10": "3.10", "1.9": "3.9", "1.8": "3.8", "1.7": "3.7"}
# OpenStudio SDK line -> the EnergyPlus line it bundles.
SDK_EPLUS = {"3.11": "25.2", "3.10": "25.1", "3.9": "24.2", "3.8": "24.1", "3.7": "23.2"}
# Filled at site build time: {folder: {"uid": ..., "version_id": ..., "name": ...}}
MEASURES = {}
INSTALL_COMMAND = "uv run https://greenhouselab.dev/install.py"
ISSUES_URL = "https://github.com/openstudiocoalition/OpenStudioApplication/issues/"
MEMBERS_URL = "https://openstudiocoalition.org/"
MATRIX_URL = ("https://github.com/openstudiocoalition/openstudio-sketchup-plugin/wiki/"
              "OpenStudio-SketchUp-Plug-in-Wiki#openstudio-sketchup-plug-in-version-compatibility-matrix")
USER_AGENT = f"greenhouse-lab-setup/{VERSION}"


class SetupError(Exception):
    """Stop with a message, changing nothing."""


# ---------------------------------------------------------------- GitHub

def fetch_json(url):
    # Fixed https://api.github.com URLs built in this file.
    request = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": USER_AGENT})  # nosec B310
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:  # nosec B310
            return json.load(response)
    except OSError as exc:
        raise SetupError(f"Cannot reach GitHub ({exc}). Check the connection or set GITHUB_TOKEN.") from exc


def releases(kind):
    data = fetch_json(f"https://api.github.com/repos/{REPOS[kind]}/releases?per_page=60")
    return [r for r in data if not r.get("draft")]


def version_of(tag):
    return tag[1:] if tag.startswith("v") else tag


def numeric(version):
    """(1, 12, 0) for '1.12.0-rc2', for sorting and comparisons."""
    core = version.split("-")[0].split("+")[0]
    return tuple(int(p) if p.isdigit() else 0 for p in core.split("."))


# ---------------------------------------------------------------- platform

def current_platform():
    system = platform.system()
    machine = platform.machine().lower()
    arch = "arm64" if machine in ("arm64", "aarch64") else "x86_64"
    ubuntu = None
    if system == "Linux":
        try:
            info = dict(line.split("=", 1) for line in Path("/etc/os-release").read_text().splitlines() if "=" in line)
            if info.get("ID", "").strip('"') == "ubuntu":
                ubuntu = info.get("VERSION_ID", "").strip('"')
        except OSError:
            pass
    return {"system": system, "arch": arch, "ubuntu": ubuntu}


def pick_asset(kind, release, plat):
    """The release file for this computer, or None when the release has none."""
    names = {a["name"]: a for a in release.get("assets", [])}
    if kind == "sketchup":
        return names.get("openstudio-sketchup-plugin.rbz")
    system, arch, ubuntu = plat["system"], plat["arch"], plat["ubuntu"]
    for name, asset in names.items():
        if system == "Windows" and name.endswith("-Windows.exe"):
            return asset
        if system == "Darwin" and name.endswith(".dmg") and arch in name:
            return asset
        if system == "Linux" and name.endswith(".deb") and ubuntu:
            app_style = f"Ubuntu{ubuntu}.deb"
            sdk_style = f"Ubuntu-{ubuntu}-{arch}.deb"
            if name.endswith(app_style) or name.endswith(sdk_style):
                return asset
    return None


def describe(kind, release, plat):
    v = version_of(release["tag_name"])
    asset = pick_asset(kind, release, plat)
    notes = []
    if release.get("prerelease"):
        notes.append("release candidate")
    if kind == "app":
        sdk = APP_SDK.get(".".join(v.split(".")[:2]))
        if sdk:
            notes.append(f"SDK {sdk}")
    if asset:
        status = f"direct download, {asset['size'] / 1e6:.0f} MB"
    elif kind == "app" and numeric(v) >= (1, 9, 0) and not release.get("prerelease"):
        status = "free account at openstudiocoalition.org"
    else:
        status = "no installer for this computer"
    return v, asset, status, notes


# ---------------------------------------------------------------- download

def download(asset, folder, quiet=False):
    """Download one release file and check GitHub's SHA-256.

    Returns (path, sha256, verified). `verified` is True only when the file matches a
    digest GitHub published. A cached copy is reused only when it matches that digest."""
    folder.mkdir(parents=True, exist_ok=True)
    name = PurePosixPath(asset["name"]).name
    if name != asset["name"] or name.startswith("."):
        raise SetupError(f"Unexpected file name: {asset['name']}")
    target = folder / name
    expected = (asset.get("digest") or "").removeprefix("sha256:").lower()

    def sha256(path):
        h = hashlib.sha256()
        with open(path, "rb") as stream:
            for block in iter(lambda: stream.read(1 << 20), b""):
                h.update(block)
        return h.hexdigest()

    if expected and target.exists() and target.stat().st_size == asset["size"]:
        cached = sha256(target)
        if cached == expected:
            print(f"Using the copy in {target}; its SHA-256 matches GitHub's digest.")
            return target, cached, True
    url = asset["browser_download_url"]
    if not url.startswith("https://github.com/"):
        raise SetupError(f"Refusing a download outside github.com: {url}")
    part = target.with_name(target.name + ".part")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})  # nosec B310 - checked to be https://github.com/
    print(f"Downloading {name} ({asset['size'] / 1e6:.0f} MB)")
    with urllib.request.urlopen(request, timeout=60) as response, open(part, "wb") as out:  # nosec B310
        done, shown, started = 0, -1, time.time()
        while block := response.read(1 << 20):
            out.write(block)
            done += len(block)
            percent = int(done * 100 / max(1, asset["size"]))
            if not quiet and percent // 5 != shown:
                shown = percent // 5
                rate = done / 1e6 / max(0.1, time.time() - started)
                print(f"  {percent:3d}%  {rate:5.1f} MB/s", flush=True)
    if part.stat().st_size != asset["size"]:
        part.unlink()
        raise SetupError("The download was incomplete. Run the command again.")
    actual = sha256(part)
    if expected:
        if actual != expected:
            part.unlink()
            raise SetupError("The file does not match GitHub's SHA-256. It was deleted. Run the command again.")
        print("SHA-256 matches GitHub's published digest.")
    part.replace(target)
    return target, actual, bool(expected)


def default_folder():
    downloads = Path.home() / "Downloads"
    return (downloads if downloads.is_dir() else Path.home()) / "OpenStudio installers"


def report_unverified(path, digest):
    print("WARNING: GitHub publishes no SHA-256 digest for this file, so it could NOT be verified.")
    print(f"  File:    {path}")
    print(f"  SHA-256: {digest}")
    print("Check it against a source you trust before running it. It was not opened.")


def launch_installer(path, plat):
    if plat["system"] == "Windows":
        print("Opening the installer. Approve the administrator prompt to continue.")
        os.startfile(path)  # nosec B606 - the verified installer the user asked for
    elif plat["system"] == "Darwin":
        print("Opening the disk image. Drag the application to Applications.")
        subprocess.run(["open", str(path)], check=False)  # nosec B603 B607
    else:
        print("Install it with:")
        print(f"  sudo apt install {shlex.quote(str(Path(path).resolve()))}")


# ---------------------------------------------------------------- SketchUp

def sketchup_roots(plat):
    if plat["system"] == "Windows":
        base = Path(os.environ.get("APPDATA", Path.home() / "AppData" / "Roaming")) / "SketchUp"
    elif plat["system"] == "Darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        return {}
    found = {}
    if base.is_dir():
        for entry in base.iterdir():
            parts = entry.name.split()
            if len(parts) == 2 and parts[0] == "SketchUp" and parts[1].isdigit():
                found[int(parts[1])] = entry / "SketchUp" / "Plugins"
    return found


def plugin_for(year):
    """The plug-in line the compatibility matrix gives for a SketchUp year."""
    if year >= 2026:
        return "1.12", "SketchUp 2026 from build 26.2.243 needs plug-in 1.12 (a release candidate today)."
    if year >= 2024:
        return "1.11", None
    if year >= 2021:
        return None, "SketchUp 2021-2023 needs OpenStudio Application 1.2-1.7. See the compatibility matrix."
    return None, "This SketchUp version is not supported by current plug-ins."


def install_plugin(rbz, plugins, update=False, dry_run=False):
    with zipfile.ZipFile(rbz) as archive:
        members = [m for m in archive.infolist() if not m.is_dir()]
        for m in members:
            path = PurePosixPath(m.filename)
            if path.is_absolute() or ".." in path.parts or "\\" in m.filename:
                raise SetupError(f"Unsafe path in the plug-in archive: {m.filename}")
        tops = sorted({PurePosixPath(m.filename).parts[0] for m in members})
        if "openstudio.rb" not in tops:
            raise SetupError("This is not the OpenStudio SketchUp Plug-in archive.")
        existing = [plugins / t for t in tops if (plugins / t).exists()]
        print(f"SketchUp plug-ins folder: {plugins}")
        if existing and not update:
            raise SetupError("An OpenStudio plug-in is already installed. Add --update to back it up and replace it.")
        if dry_run:
            print(f"Would install {', '.join(tops)}" + (" (after a backup)" if existing else ""))
            return
        if existing:
            backup = plugins.parent / "OpenStudio-Plugin-Backups" / time.strftime("%Y%m%d-%H%M%S")
            backup.mkdir(parents=True)
            for path in existing:
                shutil.move(str(path), str(backup / path.name))
            print(f"Previous plug-in moved to {backup}")
        plugins.mkdir(parents=True, exist_ok=True)
        archive.extractall(plugins)  # nosec B202 - every member path was checked above
    print("Installed. Open SketchUp, then Extensions > OpenStudio > Preferences, and point it to")
    print("the OpenStudio Application folder if the plug-in asks for it.")


# ---------------------------------------------------------------- doctor
# Read-only health report. Every probe takes the folders to look at and returns a list
# of findings (status, section, text, next_step), so tests can feed temporary folders.
# Nothing here writes, downloads (except with --online) or runs a found program.

OK, NOTE, PROBLEM = "OK", "NOTE", "PROBLEM"
S_APP = "OpenStudio Application, SDK and EnergyPlus"
S_MEASURES = "Greenhouse Lab measures in My Measures"
S_SKETCHUP = "SketchUp and the OpenStudio plug-in"
S_STARTUP = "Known startup problems"
S_ONLINE = "Newest releases on GitHub"
APP_COMMAND = "uv run openstudio.py app"
VERSION_RE = re.compile(r"open ?studio(?:application)?[- ](\d+\.\d+\.\d+(?:-(?:rc|alpha|beta)\.?\d*)?)", re.I)
IDD_RE = re.compile(rb"IDD_Version\s+(\d+\.\d+(?:\.\d+)?)")
PLUGIN_RE = re.compile(rb"SKETCHUPPLUGIN_VERSION\s*=\s*[\"']([^\"']+)[\"']")


def clean(text):
    """Text with every control and format character (escape codes, bidi overrides, ...) removed,
    for anything that comes from the file system, the registry or a file."""
    return "".join(ch for ch in str(text) if not unicodedata.category(ch).startswith("C"))


def line_of(version):
    """'1.12' for '1.12.0-rc2'."""
    return ".".join(version.split("-")[0].split("+")[0].split(".")[:2])


def version_key(version):
    """Sort key where 1.12.0-rc2 comes before 1.12.0."""
    core = tuple((numeric(version) + (0, 0, 0))[:3])
    match = re.search(r"-rc\.?(\d*)", version)
    if "-" not in version:
        return core + (1, 0)
    return core + ((0, int(match[1] or 0)) if match else (-1, 0))


def is_link(path):
    try:
        info = path.lstat()
    except OSError:
        return False
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0))


def install_roots():
    """Folders that may hold OpenStudio installs (the same places installer.py looks)."""
    if os.name == "nt":
        roots = [Path(os.environ.get("SystemDrive", "C:") + "/")]
        for var in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
            if os.environ.get(var):
                roots.append(Path(os.environ[var]) / ("Programs" if var == "LOCALAPPDATA" else ""))
        return roots
    return [Path(p) for p in ("/Applications", "/usr/local", "/opt", "/usr")] + [Path.home() / "Applications", Path.home() / ".local"]


def inspect_install(folder):
    """Describe one OpenStudio folder, or None when it holds neither the Application nor the SDK."""
    windows = os.name == "nt"
    app_names = ("bin/OpenStudioApp.exe" if windows else "bin/OpenStudioApp", "OpenStudioApp.app/Contents/MacOS/OpenStudioApp")
    cli = folder / ("bin/openstudio.exe" if windows else "bin/openstudio")

    def usable(path):
        try:
            return path.is_file() and path.stat().st_size > 0 and os.access(path, os.X_OK)
        except OSError:
            return False

    app = next((folder / n for n in app_names if usable(folder / n)), None)
    if not app and not usable(cli):
        return None
    match = VERSION_RE.search(folder.name)
    eplus = None
    for idd in (folder / "EnergyPlus/Energy+.idd", folder / "OpenStudioApp.app/Contents/EnergyPlus/Energy+.idd"):
        try:
            with idd.open("rb") as stream:
                found = IDD_RE.search(stream.read(200))
        except OSError:
            continue
        if found:
            eplus = found[1].decode()
            break
    return {"kind": "app" if app else "sdk", "folder": folder, "exe": app or cli, "version": match[1] if match else None,
            "energyplus": eplus}


TRUSTED_SIDS = {
    "S-1-5-18",      # SYSTEM
    "S-1-5-32-544",  # Administrators
    "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464",  # TrustedInstaller
}


def _windows_owner_sid(path):
    """The owner of a file or folder as a SID string, read with the Win32 security API; None when unreadable."""
    import ctypes
    from ctypes import wintypes
    advapi, kernel = ctypes.WinDLL("advapi32", use_last_error=True), ctypes.WinDLL("kernel32", use_last_error=True)
    owner, descriptor = ctypes.c_void_p(), ctypes.c_void_p()
    advapi.GetNamedSecurityInfoW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(ctypes.c_void_p),
                                             ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
    advapi.GetNamedSecurityInfoW.restype = wintypes.DWORD
    # SE_FILE_OBJECT = 1, OWNER_SECURITY_INFORMATION = 1
    if advapi.GetNamedSecurityInfoW(str(path), 1, 1, ctypes.byref(owner), None, None, None, ctypes.byref(descriptor)):
        return None
    try:
        text = wintypes.LPWSTR()
        advapi.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p, ctypes.POINTER(wintypes.LPWSTR)]
        if not advapi.ConvertSidToStringSidW(owner, ctypes.byref(text)):
            return None
        try:
            return text.value
        finally:
            kernel.LocalFree.argtypes = [ctypes.c_void_p]
            kernel.LocalFree(ctypes.cast(text, ctypes.c_void_p))
    finally:
        kernel.LocalFree.argtypes = [ctypes.c_void_p]
        kernel.LocalFree(descriptor)


def _current_user_sid():
    import ctypes
    from ctypes import wintypes
    advapi, kernel = ctypes.WinDLL("advapi32", use_last_error=True), ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    token = wintypes.HANDLE()
    advapi.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    if not advapi.OpenProcessToken(kernel.GetCurrentProcess(), 8, ctypes.byref(token)):  # TOKEN_QUERY
        return None
    try:
        size = wintypes.DWORD()
        advapi.GetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
        advapi.GetTokenInformation(token, 1, None, 0, ctypes.byref(size))  # TokenUser
        buffer = ctypes.create_string_buffer(size.value)
        if not advapi.GetTokenInformation(token, 1, buffer, size, ctypes.byref(size)):
            return None
        sid = ctypes.c_void_p.from_buffer(buffer).value
        text = wintypes.LPWSTR()
        advapi.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p, ctypes.POINTER(wintypes.LPWSTR)]
        if not advapi.ConvertSidToStringSidW(sid, ctypes.byref(text)):
            return None
        try:
            return text.value
        finally:
            kernel.LocalFree.argtypes = [ctypes.c_void_p]
            kernel.LocalFree(ctypes.cast(text, ctypes.c_void_p))
    finally:
        kernel.CloseHandle(token)


def owned_by_trusted(path):
    """True when `path` is owned by Administrators, SYSTEM, TrustedInstaller or the current user (on other systems:
    root or the current user). A planted folder made by another local user fails this."""
    if os.name != "nt":
        try:
            return Path(path).stat().st_uid in (0, os.getuid())
        except OSError:
            return False
    try:
        owner = _windows_owner_sid(path)
        return bool(owner) and (owner in TRUSTED_SIDS or owner == _current_user_sid())
    except (OSError, AttributeError, ValueError):
        return False


def is_drive_root(folder):
    return folder == Path(folder.anchor)


def find_installs(roots, folders=()):
    """All Application and SDK installs under the roots, one folder level below
    [Oo]pen[Ss]tudio* folders included (the 1.12 installer nests its folder).

    A folder found directly under a drive root (C:\\OpenStudio-3.11) is accepted only when it and its program
    are owned by a trusted account, because any local user can create folders there. Installs under Program Files
    and the user's own Programs folder rank first."""
    candidates = [(folder, 1, False) for folder in folders]
    for root in roots:
        strict = is_drive_root(root)
        rank = 0 if strict else 1
        candidates.append((root, rank, strict))
        try:
            for folder in root.glob("[Oo]pen[Ss]tudio*"):
                candidates.append((folder, rank, strict))
                candidates.extend((sub, rank, strict) for sub in (folder.glob("[Oo]pen[Ss]tudio*") if folder.is_dir() else ()))
        except OSError:
            continue
    found, seen = [], set()
    for folder, rank, strict in candidates:
        try:
            key = folder.resolve()
            if key in seen or not folder.is_dir():
                continue
            seen.add(key)
            info = inspect_install(folder)
            if info and strict:
                cli = folder / ("bin/openstudio.exe" if os.name == "nt" else "bin/openstudio")  # the program that is actually run
                if not (owned_by_trusted(folder) and owned_by_trusted(info["exe"]) and (not cli.is_file() or owned_by_trusted(cli))):
                    continue
        except OSError:
            continue
        if info:
            info["rank"] = rank
            found.append(info)
    return sorted(found, key=lambda i: (i["rank"], i["kind"], version_key(i["version"] or "0.0.0")), reverse=True)


def override_folder(path):
    """The install folder for --app: a folder, or the OpenStudioApp executable inside one."""
    p = Path(path).expanduser()
    if p.is_file():
        p = p.parents[3] if p.parent.name == "MacOS" and len(p.parents) > 3 else p.parent.parent if p.parent.name.lower() == "bin" else p.parent
    return p


def check_installs(installs):
    """Compare each install's version with the EnergyPlus it carries."""
    out = []
    apps = [i for i in installs if i["kind"] == "app"]
    if not apps:
        out.append((PROBLEM, S_APP, "OpenStudio Application was not found.", APP_COMMAND))
    for i in installs:
        label = "OpenStudio Application" if i["kind"] == "app" else "OpenStudio SDK"
        version = i["version"]
        where = f"{label} {clean(version or '(version unknown)')} in {clean(i['folder'])}"
        if not version:
            out.append((NOTE, S_APP, f"{where}: the folder name has no version, so it was not checked.", None))
            continue
        sdk = APP_SDK.get(line_of(version)) if i["kind"] == "app" else line_of(version)
        want = SDK_EPLUS.get(sdk) if sdk else None
        have = i["energyplus"]
        facts = (f"SDK {sdk}, " if i["kind"] == "app" and sdk else "") + (f"EnergyPlus {have}" if have else "EnergyPlus version not readable")
        if not want:
            out.append((NOTE, S_APP, f"{where} ({facts}): this version is not in the compatibility table.", MATRIX_URL))
        elif have and line_of(have) != want:
            fix = f"{APP_COMMAND} --version {clean(version)}" if i["kind"] == "app" else f"uv run openstudio.py sdk --version {clean(version)}"
            out.append((PROBLEM, S_APP, f"{where} ({facts}): it should bundle EnergyPlus {want}. The install is mixed or damaged.", f"Reinstall it: {fix}"))
        elif not have:
            out.append((NOTE, S_APP, f"{where} ({facts}).", None))
        else:
            out.append((OK, S_APP, f"{where} ({facts}).", None))
        if "-" in version:
            out.append((NOTE, S_APP, f"{label} {clean(version)} is a release candidate, not a final release.", None))
    if len(apps) > 1:
        versions = ", ".join(clean(i["version"] or "?") for i in apps)
        out.append((NOTE, S_APP, f"Several Applications are installed ({versions}). The Greenhouse Lab measures were tested on SDK 3.10 and 3.11 (Application 1.10 to 1.12).", None))
    return out


# -- measures

def measure_info(path):
    """uid, version_id, version_modified and name from one measure.xml, read with the
    same limits as build_site.py: at most 256 KB, UTF-8, no '<!' declarations."""
    if is_link(path) or path.stat().st_size > 256_000:
        raise ValueError("unsafe measure.xml")
    with path.open("rb") as stream:
        raw = stream.read(256001)
    if len(raw) > 256000 or b"<!" in raw or b"\x00" in raw:
        raise ValueError("unsafe measure.xml")
    # Every declaration (DTD, entity) was rejected above and the text is strict UTF-8.
    parser = ET.XMLParser(encoding="UTF-8")  # nosec B314
    parser.feed(raw.decode("utf-8"))
    root = parser.close()
    get = lambda tag: (root.findtext(tag) or "").strip()  # noqa: E731
    return {"uid": get("uid").lower(), "version_id": get("version_id"), "version_modified": get("version_modified"),
            "name": get("display_name") or get("name")}


def our_measures():
    """The Greenhouse Lab measures this copy of the helper knows: filled at site build time, or read from the repository."""
    if MEASURES:
        return MEASURES
    found = {}
    for xml in sorted((Path(__file__).resolve().parent.parent / "measures").glob("*/measure.xml")):
        try:
            info = measure_info(xml)
        except (OSError, ValueError, ET.ParseError):
            continue
        if info["uid"]:
            found[xml.parent.name] = {"uid": info["uid"], "version_id": info["version_id"], "name": info["name"] or xml.parent.name}
    return found


def check_measures(root, ours):
    out = []
    if not ours:
        return [(NOTE, S_MEASURES, "This copy of the helper has no measure list to compare with.", f"Download the current one: {INSTALL_COMMAND}")]
    if not root.is_dir():
        return [(NOTE, S_MEASURES, f"My Measures folder {clean(root)} does not exist yet, so no Greenhouse Lab measure is installed.", INSTALL_COMMAND)]
    by_uid = {}
    for folder in sorted(root.iterdir()):
        if folder.name.startswith("."):
            continue
        if is_link(folder):
            out.append((NOTE, S_MEASURES, f"{clean(folder.name)} in My Measures is a link; it was not followed.", None))
            continue
        xml = folder / "measure.xml"
        if not folder.is_dir() or not xml.is_file():
            continue
        try:
            info = measure_info(xml)
        except (OSError, ValueError, ET.ParseError):
            out.append((NOTE, S_MEASURES, f"{clean(folder.name)}/measure.xml could not be read safely (too large, unreadable or with declarations); skipped.", None))
            continue
        by_uid.setdefault(info["uid"], []).append((folder, info))
    for name, mine in ours.items():
        mine = dict(mine, name=clean(mine["name"]))
        copies = by_uid.get(mine["uid"].lower(), [])
        if not copies:
            out.append((NOTE, S_MEASURES, f"{mine['name']} is not in My Measures.", INSTALL_COMMAND))
            continue
        if len(copies) > 1:
            names = ", ".join(clean(f.name) for f, _ in copies)
            out.append((PROBLEM, S_MEASURES, f"{mine['name']} appears in {len(copies)} folders ({names}) with the same ID; OpenStudio shows one of them at random.",
                        "Keep one folder and move the others out of My Measures."))
        for folder, info in copies:
            if info["version_id"] == mine["version_id"]:
                out.append((OK, S_MEASURES, f"{mine['name']} ({clean(folder.name)}) is the current version.", None))
            else:
                date = f" (version date {clean(info['version_modified'])})" if info["version_modified"] else ""
                out.append((NOTE, S_MEASURES, f"{mine['name']} ({clean(folder.name)}) is a different version{date}: an older release or a local edit.",
                            f"To install the current one: {INSTALL_COMMAND} --update"))
    return out


# -- SketchUp

def plugin_version(rb):
    """SKETCHUPPLUGIN_VERSION from openstudio.rb (first 64 KB), or None."""
    with rb.open("rb") as stream:
        found = PLUGIN_RE.search(stream.read(65536))
    return found[1].decode("utf-8", "replace") if found else None


def check_sketchup(roots, apps):
    out = []
    if not roots:
        return [(NOTE, S_SKETCHUP, "SketchUp was not found (only needed for the OpenStudio plug-in).", None)]
    newest_line = max((line_of(i["version"]) for i in apps if i["version"]), key=lambda v: numeric(v), default=None)
    for year in sorted(roots):
        label = f"SketchUp {clean(year)}"
        rb = roots[year] / "openstudio.rb"
        line, note = plugin_for(year)
        if not rb.is_file():
            out.append((NOTE, S_SKETCHUP, f"{label}: the OpenStudio plug-in is not installed.", f"uv run openstudio.py sketchup --sketchup {year}" if line else note))
            continue
        try:
            version = plugin_version(rb)
        except OSError:
            version = None
        version = clean(version) if version else version
        if not version:
            out.append((NOTE, S_SKETCHUP, f"{label}: the plug-in version could not be read from {clean(rb)}.", None))
            continue
        if not line:
            out.append((NOTE, S_SKETCHUP, f"{label}: plug-in {version}. {note}", MATRIX_URL))
        elif line_of(version) != line:
            out.append((PROBLEM, S_SKETCHUP, f"{label}: plug-in {version} installed, but this SketchUp needs the {line} line.",
                        f"uv run openstudio.py sketchup --sketchup {year} --update"))
        else:
            out.append((OK, S_SKETCHUP, f"{label}: plug-in {version} matches the compatibility matrix.", None))
        if newest_line and line_of(version) != newest_line:
            out.append((NOTE, S_SKETCHUP, f"{label}: plug-in {version} needs OpenStudio Application {line_of(version)}; the newest installed is {newest_line}.", MATRIX_URL))
    return out


# -- known startup problems

def as_bool(value):
    """A QSettings boolean as the registry stores it: 'true'/'false' text or an integer."""
    if isinstance(value, str):
        return value.strip().lower() in ("true", "1")
    return bool(value)


def registry_libraries(apps=(), winreg=None):
    """Default library paths OpenStudio Application keeps in the registry (Windows), or [].
    Qt writes them as numbered subkeys 1, 2, ... of ...\\OpenStudioApp\\library, each with
    'path' and 'is_resource'. A resource path is relative to the Application's Resources
    folder (the newest installed Application); without one it is skipped.
    Read-only. `winreg` can be replaced in tests."""
    if winreg is None:
        if os.name != "nt":
            return []
        import winreg
    versioned = [i for i in apps if i.get("folder")]
    newest = max(versioned, key=lambda i: version_key(i.get("version") or "0.0.0"), default=None)
    paths = []
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\OpenStudioCoalition\OpenStudioApp\library", 0, winreg.KEY_READ) as lib:
            names = []
            for index in range(10000):
                try:
                    names.append(winreg.EnumKey(lib, index))
                except OSError:
                    break
            for name in names:
                try:
                    with winreg.OpenKey(lib, name, 0, winreg.KEY_READ) as entry:
                        path = winreg.QueryValueEx(entry, "path")[0]
                        try:
                            resource = as_bool(winreg.QueryValueEx(entry, "is_resource")[0])
                        except OSError:
                            resource = False
                except OSError:
                    continue
                if not isinstance(path, str) or not path.strip():
                    continue
                if resource:
                    if newest is None:
                        continue
                    path = str(Path(newest["folder"]) / "Resources" / path)
                paths.append(path)
    except OSError:
        return []
    return paths


def configured_measures_dir():
    """The My Measures folder set in OpenStudio's BCLMeasure preferences, read-only, or None."""
    try:
        if os.name == "nt":
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\OpenStudioCoalition\BCLMeasure") as key:
                return winreg.QueryValueEx(key, "userMeasuresDir")[0] or None
        if sys.platform == "darwin":
            for prefix in ("com.OpenStudioCoalition", "org.openstudiocoalition", "OpenStudioCoalition"):
                path = Path.home() / "Library/Preferences" / (prefix + ".BCLMeasure.plist")
                if path.is_file():
                    with path.open("rb") as stream:
                        return plistlib.load(stream).get("userMeasuresDir") or None
        path = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "OpenStudioCoalition/BCLMeasure.conf"
        if path.is_file():
            cfg = configparser.ConfigParser(interpolation=None)
            cfg.read_string(path.read_text(encoding="utf-8-sig"))
            return cfg.get("General", "userMeasuresDir", fallback="").strip('"') or None
    except (OSError, ValueError, configparser.Error, plistlib.InvalidFileException):
        pass
    return None


def resolve_measures_dir(explicit=None):
    """(folder, configured): the My Measures folder, and whether OpenStudio's own setting named it."""
    explicit = explicit or os.environ.get("OPENSTUDIO_MEASURES_DIR")
    setting = None if explicit else configured_measures_dir()
    choice = explicit or setting
    return (Path(choice).expanduser() if isinstance(choice, (str, Path)) else Path.home() / "OpenStudio/Measures"), bool(setting)


def check_startup(plat, apps, libraries, measures_dir, configured):
    out = []
    for path in libraries:
        if not Path(path).expanduser().exists():
            out.append((PROBLEM, S_STARTUP, f"A default library no longer exists: {clean(path)}. OpenStudio Application can hang on \"Loading Library Files\" (issues #687, #898).",
                        "Open OpenStudio Application, then Preferences > Change Default Libraries, and remove it."))
    if libraries and not any(o[0] == PROBLEM for o in out):
        out.append((OK, S_STARTUP, f"All {len(libraries)} default libraries exist.", None))
    if configured and not measures_dir.is_dir():
        out.append((PROBLEM, S_STARTUP, f"The My Measures folder set in OpenStudio does not exist: {clean(measures_dir)}. OpenStudio cannot show your measures.",
                    "Create the folder, or change it in Preferences > Change My Measures Directory."))
    if plat["system"] == "Darwin" and any(i["kind"] == "app" and i["version"] and line_of(i["version"]) in ("1.10", "1.11") for i in apps):
        out.append((NOTE, S_STARTUP, "Application 1.11.1 can hang at \"Loading Library Files\" on recent macOS (issues #898, #899). Reporters say 1.12.0-rc2 fixes it.", APP_COMMAND))
    out.append((NOTE, S_STARTUP, "A slow start with a network connection was traced to a startup network check (issue #687). Starting once offline is a workaround.", None))
    exe = next((i["exe"] for i in apps), None)
    if plat["system"] == "Windows":
        path = clean(exe) if exe else "<path>\\OpenStudioApp.exe"
        how = ('In Command Prompt (cmd.exe):\n'
               f'set OPENSTUDIO_APPLICATION_DEBUG=1\n"{path}" > out.txt 2>&1\n'
               'In PowerShell:\n'
               f'$env:OPENSTUDIO_APPLICATION_DEBUG=1; & "{path}" *> out.txt')
    else:
        path = clean(exe) if exe else "<path>/OpenStudioApp"
        how = f'export OPENSTUDIO_APPLICATION_DEBUG=1\n"{path}" > out.txt 2>&1'
    out.append((NOTE, S_STARTUP, f"To get a debug log, start the Application from a terminal with OPENSTUDIO_APPLICATION_DEBUG=1. Details: {ISSUES_URL}687 and {ISSUES_URL}898", how))
    return out


# -- online

def check_online(installs, fetch=None):
    """Compare the installed versions with the newest GitHub releases (stable and release candidates only;
    a release is stable when it is not marked prerelease and its tag has no '-', like choose_release)."""
    out = []
    for kind, label in (("app", "OpenStudio Application"), ("sdk", "OpenStudio SDK")):
        try:
            rels = (fetch or releases)(kind)
        except SetupError as exc:
            out.append((NOTE, S_ONLINE, f"{label}: could not check ({clean(exc)}).", None))
            continue
        stable_versions, rc_versions = [], []
        for r in rels:
            v = version_of(r["tag_name"])
            if not r.get("prerelease") and "-" not in v:
                stable_versions.append(v)
            elif re.search(r"-rc\.?\d*$", v):
                rc_versions.append(v)
        versions = stable_versions + rc_versions
        if not versions:
            continue
        newest = max(versions, key=version_key)
        shown = clean(newest) + (" (release candidate)" if newest in rc_versions else "")
        stable = max(stable_versions, key=version_key, default=None)
        mine = [i["version"] for i in installs if i["kind"] == kind and i["version"]]
        if not mine:
            out.append((NOTE, S_ONLINE, f"{label}: newest is {shown}" + (f" (newest stable {clean(stable)})" if stable and stable != newest else "") + "; none installed on this computer.", None))
        elif version_key(newest) > max(map(version_key, mine)):
            out.append((NOTE, S_ONLINE, f"{label}: {shown} is available; the newest installed is {clean(max(mine, key=version_key))}.", f"uv run openstudio.py {kind} --version {clean(newest)}"))
        else:
            out.append((OK, S_ONLINE, f"{label}: the newest release ({shown}) is installed.", None))
    return out


# -- report

def collect(args, plat):
    """Run every check and return the findings."""
    folders = [override_folder(args.app)] if args.app else []
    installs = find_installs([] if args.app else install_roots(), folders)
    apps = [i for i in installs if i["kind"] == "app"]
    measures_dir, configured = resolve_measures_dir(args.measures_dir)
    findings = check_installs(installs)
    findings += check_measures(measures_dir, our_measures())
    findings += check_sketchup(sketchup_roots(plat), apps)
    findings += check_startup(plat, apps, registry_libraries(apps), measures_dir, configured and not args.measures_dir)
    if args.online:
        findings += check_online(installs)
    else:
        findings.append((NOTE, S_ONLINE, "Online checks were skipped. Add --online to compare with the newest releases on GitHub.", None))
    return findings


def cmd_doctor(args, plat):
    # Last line of defence: no control character reaches the terminal, except the line breaks of a next step.
    findings = [(s, sec, clean(t), None if step is None else "\n".join(clean(line) for line in step.split("\n")))
                for s, sec, t, step in collect(args, plat)]
    problems = sum(1 for f in findings if f[0] == PROBLEM)
    if args.json:
        print(json.dumps({"version": VERSION, "ok": not problems, "findings": [
            {"status": s, "section": sec, "text": t, "next_step": step} for s, sec, t, step in findings]}, indent=2))
        return 1 if problems else 0
    print(f"Greenhouse Lab doctor {VERSION} (read-only: nothing was changed)")
    section = None
    for status, sec, text, step in findings:
        if sec != section:
            section = sec
            print(f"\n{sec}")
        print(f"  {status:<8} {text}")
        if step:
            print("           Next: " + step.replace("\n", "\n                 "))
    notes = sum(1 for f in findings if f[0] == NOTE)
    print(f"\n{problems} problem(s), {notes} note(s).")
    return 1 if problems else 0


def add_doctor_options(parser, nested=False):
    # The options exist on the top-level parser (for --doctor) and on the doctor subparser. The
    # subparser must not overwrite a value given before the command (--json doctor), so it has no default.
    extra = {"default": argparse.SUPPRESS} if nested else {}
    parser.add_argument("--json", action="store_true", help="doctor: machine-readable output", **extra)
    parser.add_argument("--measures-dir", help="doctor: My Measures folder to check", **extra)
    parser.add_argument("--app", help="doctor: OpenStudio Application folder or executable to check instead of searching", **extra)
    parser.add_argument("--online", action="store_true", help="doctor: also compare with the newest GitHub releases", **extra)


# ---------------------------------------------------------------- commands

def choose_release(kind, version, plat):
    rels = releases(kind)
    if version:
        wanted = version_of(version)
        for r in rels:
            if version_of(r["tag_name"]) == wanted:
                return r
        raise SetupError(f"{LABELS[kind]} {wanted} not found. Run: list {kind}")
    # The newest stable release wins if it has a file for this computer. If it has none
    # (members-only), take a newer -rc with a file, else the newest stable with a file.
    # Alpha and beta tags are never picked automatically.
    def key(r):
        return numeric(version_of(r["tag_name"]))

    def tag(r):
        return r["tag_name"].lower()

    def is_stable(r):
        return not r.get("prerelease") and "-" not in version_of(tag(r))

    stable_all = [r for r in rels if is_stable(r)]
    newest_stable = max(stable_all, key=key, default=None)
    if newest_stable and pick_asset(kind, newest_stable, plat):
        return newest_stable
    usable = [r for r in rels if pick_asset(kind, r, plat)]
    floor = key(newest_stable) if newest_stable else ()
    candidates = [r for r in usable if "-rc" in tag(r) and "alpha" not in tag(r) and "beta" not in tag(r) and key(r) > floor]
    if candidates:
        return max(candidates, key=key)
    usable_stable = [r for r in usable if is_stable(r)]
    if usable_stable:
        return max(usable_stable, key=key)
    raise SetupError(f"No {LABELS[kind]} download for this computer. Run: list {kind}")


def cmd_list(kind, plat):
    print(f"{LABELS[kind]} ({REPOS[kind]})")
    for r in sorted(releases(kind), key=lambda r: numeric(version_of(r["tag_name"])), reverse=True)[:20]:
        v, _asset, status, notes = describe(kind, r, plat)
        extra = f" ({', '.join(notes)})" if notes else ""
        print(f"  {v:<16} {status}{extra}")


def cmd_install(kind, args, plat):
    release = choose_release(kind, args.version, plat)
    v, asset, status, notes = describe(kind, release, plat)
    print(f"{LABELS[kind]} {v}" + (f" ({', '.join(notes)})" if notes else ""))
    if not asset:
        if kind == "app" and numeric(v) >= (1, 9, 0) and not release.get("prerelease"):
            print("This release is published in the members area of openstudiocoalition.org.")
            print("Creating an account is free. Opening the site; download the installer for your system there.")
            if not args.dry_run:
                webbrowser.open(MEMBERS_URL)
            return 0
        raise SetupError(status)
    if args.dry_run:
        print(f"Would download {asset['name']} ({asset['size'] / 1e6:.0f} MB) to {args.dir or default_folder()}")
        return 0
    path, digest, verified = download(asset, Path(args.dir) if args.dir else default_folder())
    if args.download_only:
        print(f"Saved {path}")
        if not verified:
            report_unverified(path, digest)
    elif verified or args.allow_unverified:
        if not verified:
            print(f"Launching an UNVERIFIED file (SHA-256 {digest}) because --allow-unverified was given.")
        launch_installer(path, plat)
    else:
        print(f"Saved {path}")
        report_unverified(path, digest)
        print("To open it anyway, run the command again with --allow-unverified.")
    return 0


def cmd_sketchup(args, plat):
    roots = sketchup_roots(plat)
    year = args.sketchup or (max(roots) if roots else None)
    if not year:
        raise SetupError("SketchUp was not found. Start SketchUp once, or pass --sketchup YEAR and --plugins-dir.")
    line, note = plugin_for(year)
    if note:
        print(note)
    if not args.version and not line:
        print(f"Compatibility matrix: {MATRIX_URL}")
        return 1
    plugins = Path(args.plugins_dir) if args.plugins_dir else roots.get(year)
    if not plugins:
        raise SetupError(f"SketchUp {year} was not found. Start it once, or pass --plugins-dir.")
    rels = releases("sketchup")
    if args.version:
        candidates = [r for r in rels if version_of(r["tag_name"]) == version_of(args.version)]
    else:
        candidates = [r for r in rels if version_of(r["tag_name"]).startswith(line + ".")]
    candidates = [r for r in candidates if pick_asset("sketchup", r, plat)]
    if not candidates:
        raise SetupError("No matching plug-in release. Run: list sketchup")
    release = max(candidates, key=lambda r: (not r.get("prerelease"), numeric(version_of(r["tag_name"]))))
    v = version_of(release["tag_name"])
    print(f"OpenStudio SketchUp Plug-in {v} for SketchUp {year}" + (" (release candidate)" if release.get("prerelease") else ""))
    asset = pick_asset("sketchup", release, plat)
    if args.dry_run:
        print(f"Would download {asset['name']} and install it into {plugins}")
        return 0
    rbz, digest, verified = download(asset, Path(args.dir) if args.dir else default_folder() / f"sketchup-plugin-{v}", quiet=True)
    if not verified:
        report_unverified(rbz, digest)
        if not args.allow_unverified:
            raise SetupError("Not extracting an unverified plug-in. Check the file, then add --allow-unverified.")
        print("Installing an UNVERIFIED plug-in because --allow-unverified was given.")
    install_plugin(rbz, plugins, update=args.update, dry_run=False)
    return 0


def interactive(plat):
    print("Greenhouse Lab setup: what do you want to install?")
    print("  1  OpenStudio Application (recommended; includes the SDK and EnergyPlus)")
    print("  2  OpenStudio SketchUp Plug-in")
    print("  3  OpenStudio SDK only (command line)")
    print("  4  The Greenhouse Lab measures")
    print("  5  Check this computer (doctor)")
    choice = input("Number: ").strip()
    kind = {"1": "app", "2": "sketchup", "3": "sdk"}.get(choice)
    if choice == "4":
        print("Run: uv run https://greenhouselab.dev/install.py")
        return 0
    if choice == "5":
        return cmd_doctor(argparse.Namespace(json=False, measures_dir=None, app=None, online=False), plat)
    if not kind:
        raise SetupError("Choose 1, 2, 3, 4 or 5.")
    if kind == "sketchup":
        return cmd_sketchup(argparse.Namespace(sketchup=None, version=None, plugins_dir=None, dir=None, update=False, dry_run=False, allow_unverified=False), plat)
    cmd_list(kind, plat)
    version = input("Version (Enter for the newest recommended direct download): ").strip() or None
    return cmd_install(kind, argparse.Namespace(version=version, dir=None, download_only=False, dry_run=False, allow_unverified=False), plat)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="openstudio.py", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--version", action="version", version=VERSION)
    parser.add_argument("--doctor", action="store_true", help="same as the doctor command")
    add_doctor_options(parser)
    sub = parser.add_subparsers(dest="command")
    listing = sub.add_parser("list", help="show versions and how each downloads")
    listing.add_argument("kind", choices=("app", "sdk", "sketchup"), nargs="?", default="app")
    for kind in ("app", "sdk"):
        p = sub.add_parser(kind, help=f"download and open the {LABELS[kind]} installer")
        p.add_argument("--version", help="for example 1.12.0-rc2 or 3.11.0 (default: newest stable, or a newer -rc when that stable has no direct download)")
        p.add_argument("--dir", help="where to save the installer")
        p.add_argument("--download-only", action="store_true", help="save the installer without opening it")
        p.add_argument("--allow-unverified", action="store_true", help="open the installer even if GitHub published no SHA-256 for it")
        p.add_argument("--dry-run", action="store_true", help="show what would happen")
    d = sub.add_parser("doctor", help="read-only health report of this computer")
    add_doctor_options(d, nested=True)
    s = sub.add_parser("sketchup", help="install the OpenStudio SketchUp Plug-in")
    s.add_argument("--sketchup", type=int, help="SketchUp year, for example 2024 (default: newest found)")
    s.add_argument("--version", help="plug-in version (default: from the compatibility matrix)")
    s.add_argument("--plugins-dir", help="SketchUp Plugins folder, if not the standard one")
    s.add_argument("--dir", help="where to keep the downloaded .rbz")
    s.add_argument("--update", action="store_true", help="back up and replace an installed OpenStudio plug-in")
    s.add_argument("--allow-unverified", action="store_true", help="install the plug-in even if GitHub published no SHA-256 for it")
    s.add_argument("--dry-run", action="store_true", help="show what would happen")
    args = parser.parse_args(argv)
    plat = current_platform()
    try:
        if args.command == "doctor" or (args.doctor and not args.command):
            return cmd_doctor(args, plat)
        if args.command == "list":
            cmd_list(args.kind, plat)
            return 0
        if args.command in ("app", "sdk"):
            return cmd_install(args.command, args, plat)
        if args.command == "sketchup":
            return cmd_sketchup(args, plat)
        if sys.stdin.isatty():
            return interactive(plat)
        parser.print_help()
        return 0
    except (SetupError, OSError, zipfile.BadZipFile) as exc:
        print(f"OpenStudio setup: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
