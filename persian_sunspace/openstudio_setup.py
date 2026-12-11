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
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import shlex
import shutil
import subprocess  # nosec B404 - only runs macOS 'open' on the installer
import sys
import time
import urllib.request
import webbrowser
import zipfile

VERSION = "0.6.0"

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
    print("  4  The three Greenhouse Lab measures")
    choice = input("Number: ").strip()
    kind = {"1": "app", "2": "sketchup", "3": "sdk"}.get(choice)
    if choice == "4":
        print("Run: uv run https://openstudio-greenhouse-lab.vercel.app/install.py")
        return 0
    if not kind:
        raise SetupError("Choose 1, 2, 3 or 4.")
    if kind == "sketchup":
        return cmd_sketchup(argparse.Namespace(sketchup=None, version=None, plugins_dir=None, dir=None, update=False, dry_run=False, allow_unverified=False), plat)
    cmd_list(kind, plat)
    version = input("Version (Enter for the newest recommended direct download): ").strip() or None
    return cmd_install(kind, argparse.Namespace(version=version, dir=None, download_only=False, dry_run=False, allow_unverified=False), plat)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="openstudio.py", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--version", action="version", version=VERSION)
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
