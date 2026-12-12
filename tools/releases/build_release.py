"""Build every Greenhouse Lab release asset from the committed tree (HEAD).

  python tools/releases/build_release.py --out DIR --python-embed python-3.13.17-embed-amd64.zip
         [--csc C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe] [--site-out web/out] [--allow-dirty]

Standard library only. Windows is needed for the .NET compiler (csc.exe) that
builds OpenStudioGreenhouseLab.exe from Launcher.cs; everything else runs anywhere.
The wheel is built with `python -m build`, else `pip wheel --no-deps --no-build-isolation`, else `uv build`
(the second needs only setuptools, so it works offline). Python's embeddable package is not downloaded here: fetch
https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip yourself.
This script refuses it unless its SHA-256 equals the pinned value below.

Outputs, all written to --out:
  Greenhouse-Lab-OpenStudio-Measures.zip      the file build_site.py writes for the site, byte for byte
  openstudio-greenhouse-lab-source.zip        git archive of HEAD
  Greenhouse-Lab-Full-Source.zip              identical bytes (see FULL_SOURCE_NOTE)
  openstudio-greenhouse-lab-site.zip          the static site export (web/out), the files at the zip root
  OpenStudio-Greenhouse-Lab-Windows-x64.zip   companion app, compiled launcher (icon and version info) and CPython runtime
  greenhouse_lab-<version>-py3-none-any.whl   the Python wheel: `uvx --from <wheel> openstudio-greenhouse-lab` starts the app
                                              without the .exe, so Windows SmartScreen never shows
  Greenhouse-Lab-SHA256.txt                   "sha256  name" for each of the above

Archives are deterministic (the launcher's build time and module ID are normalized): sorted members, LF text as stored in git, timestamps from the
HEAD commit. The site export is built by Next.js with the commit as its build ID; its bytes can still
differ when the Node version or the pnpm store differ. Pass --site-out to reuse an export.
"""
import argparse
import hashlib
import importlib
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
PREFIX = "openstudio-greenhouse-lab/"
DEFAULT_CSC = "C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
ICON = "brand/greenhouse-lab.ico"  # made from brand/logo-512.png by tools/releases/make_icon.py

# Official CPython 3.13 embeddable package for Windows x64. python.org publishes the
# SHA-256 of each file in the "SPDXRef-PACKAGE-cpython" entry of
# python-3.13.17-embed-amd64.zip.spdx.json, next to the download and its sigstore bundle.
PYTHON_VERSION = "3.13.17"
PYTHON_EMBED_NAME = f"python-{PYTHON_VERSION}-embed-amd64.zip"
PYTHON_EMBED_SHA256 = "9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38"
# The one change to the stock package: put the application folder on sys.path, so that
# `runtime/pythonw.exe app.py` finds persian_sunspace. This is the file v0.3.0 shipped.
PTH_NAME = "python313._pth"
PTH_TEXT = b"python313.zip\n.\n..\n"

# Paths of the repository that the Windows bundle leaves out (vercel.json stays: tests read it): the web app (Next.js, needs
# Node and is not used by the companion app), release and data tooling, CI and Git files.
BUNDLE_EXCLUDE = ("web/", "tools/", ".github/", ".gitattributes", ".gitignore")

FULL_SOURCE_NOTE = (
    "In v0.3.0 Full-Source held three files that the plain source ZIP lacked (two measures and "
    "tests/native_measures.rb): the plain archive was stale. Both are now the same git archive."
)
UNSAFE_SUFFIXES = {".epw", ".sql", ".idf", ".env"}
RECOMMENDED_KEYS = ("model", "weather", "engine", "settings", "parts")


def run(cmd, cwd=None, env=None):
    print("+", " ".join(str(c) for c in cmd), flush=True)
    subprocess.run([str(c) for c in cmd], cwd=cwd, env=env, check=True)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def git(*args, binary=False):
    out = subprocess.run(["git", "-C", str(ROOT), *args], check=True, stdout=subprocess.PIPE).stdout
    return out if binary else out.decode("utf-8").strip()


def rmtree(path):
    def onerror(func, p, _):
        os.chmod(p, 0o700)
        func(p)
    shutil.rmtree(path, onerror=onerror)


class Zipper:
    """Writes the same bytes for the same input: fixed time, sorted names, no directory entries."""

    def __init__(self, path, stamp):
        self.zip = zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9)
        self.stamp = stamp
        self.names = []

    def add(self, name, data, mode=0o644):
        info = zipfile.ZipInfo(name, date_time=self.stamp)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = mode << 16
        info.create_system = 3
        self.zip.writestr(info, data, compresslevel=9)
        self.names.append(name)

    def close(self):
        self.zip.close()


def check_safe(archive, studio_hash, template_hashes=None):
    """The safety rules of build_site.py: a .osm file only if it is the pinned Studio 01 model
    or a template model whose SHA-256 templates/catalog.json records."""
    template_hashes = template_hashes or {}
    with zipfile.ZipFile(archive) as z:
        if z.testzip():
            raise SystemExit(f"{archive}: corrupt archive")
        for name in z.namelist():
            path = PurePosixPath(name)
            suffix = path.suffix.lower()
            if suffix == ".osm":
                template = "/".join(path.parts[-3:])
                limit = 2_000_000 if template in template_hashes else 100_000
                # Check the size before reading, so an oversized member is never loaded.
                if z.getinfo(name).file_size > limit:
                    raise SystemExit(f"{archive}: unexpected model {name}")
                digest = hashlib.sha256(z.read(name).replace(b"\r\n", b"\n")).hexdigest()
                if template in template_hashes:
                    ok = digest == template_hashes[template]
                else:
                    ok = path.name == "Studio-01.osm" and digest == studio_hash
                if not ok:
                    raise SystemExit(f"{archive}: unexpected model {name}")
            elif suffix in UNSAFE_SUFFIXES or ".git" in path.parts:
                raise SystemExit(f"{archive}: unsafe member {name}")


def export_tree(dest):
    """git archive HEAD into dest/openstudio-greenhouse-lab; returns the tree, the stamp, the tar members."""
    tar_bytes = git("archive", "--format=tar", "--prefix=" + PREFIX, "HEAD", binary=True)
    tree = dest / PREFIX.rstrip("/")
    files = []
    with tarfile.open(fileobj=io.BytesIO(tar_bytes)) as tar:
        for member in tar.getmembers():
            if member.name == "pax_global_header" or not member.isfile():
                continue
            target = dest / member.name
            target.parent.mkdir(parents=True, exist_ok=True)
            data = tar.extractfile(member).read()
            target.write_bytes(data)
            files.append((member.name, data, 0o755 if member.mode & 0o111 else 0o644))
    files.sort(key=lambda item: item[0])
    return tree, files


def normalize_exe(data, source, when):
    """The .NET Framework compiler stamps the build time and a random module ID (MVID) into the
    file. Replace both with values derived from the source, so equal input gives an equal exe."""
    data = bytearray(data)
    pe = int.from_bytes(data[0x3C:0x40], "little")
    if data[pe:pe + 4] != b"PE\0\0":
        raise SystemExit("compiled launcher is not a PE file")
    data[pe + 8:pe + 12] = when.to_bytes(4, "little")
    sections = int.from_bytes(data[pe + 6:pe + 8], "little")
    optional = pe + 24
    magic = int.from_bytes(data[optional:optional + 2], "little")
    directories = optional + (112 if magic == 0x20B else 96)
    cli_rva = int.from_bytes(data[directories + 14 * 8:directories + 14 * 8 + 4], "little")
    table = optional + int.from_bytes(data[pe + 20:pe + 22], "little")

    def offset(rva):
        for i in range(sections):
            sec = table + 40 * i
            virtual, size, raw = (int.from_bytes(data[sec + k:sec + k + 4], "little") for k in (8, 12, 20))
            start = int.from_bytes(data[sec + 12:sec + 16], "little")
            if start <= rva < start + max(virtual, size):
                return rva - start + raw
        raise SystemExit("bad RVA in compiled launcher")

    meta = offset(int.from_bytes(data[offset(cli_rva) + 8:offset(cli_rva) + 12], "little"))
    if data[meta:meta + 4] != b"BSJB":
        raise SystemExit("compiled launcher has no .NET metadata")
    pos = meta + 16 + int.from_bytes(data[meta + 12:meta + 16], "little")
    pos += 2
    streams = int.from_bytes(data[pos:pos + 2], "little")
    pos += 2
    for _ in range(streams):
        start = int.from_bytes(data[pos:pos + 4], "little")
        end = data.index(b"\0", pos + 8)
        name = bytes(data[pos + 8:end])
        pos = pos + 8 + ((len(name) + 1 + 3) & ~3)
        if name == b"#GUID":
            data[meta + start:meta + start + 16] = hashlib.sha256(source).digest()[:16]
            return bytes(data)
    raise SystemExit("compiled launcher has no #GUID stream")


def project_version(tree):
    """The version in pyproject.toml, the one place that states it."""
    found = re.search(r'^version = "(\d+\.\d+\.\d+)"', (tree / "pyproject.toml").read_text(encoding="utf-8"), re.M)
    if not found:
        raise SystemExit("pyproject.toml has no version")
    return found.group(1)


def assembly_info(version):
    """Windows version resource of the launcher: product name, company and the project version."""
    four = version + ".0"
    return (
        "using System.Reflection;\n"
        '[assembly: AssemblyTitle("Greenhouse Lab")]\n'
        '[assembly: AssemblyDescription("Greenhouse Lab companion app launcher")]\n'
        '[assembly: AssemblyCompany("Greenhouse Lab")]\n'
        '[assembly: AssemblyProduct("Greenhouse Lab")]\n'
        '[assembly: AssemblyCopyright("MIT License")]\n'
        f'[assembly: AssemblyVersion("{four}")]\n'
        f'[assembly: AssemblyFileVersion("{four}")]\n'
        f'[assembly: AssemblyInformationalVersion("{version}")]\n'
    )


def trim_recommended(full):
    """What the app needs from studio-01-optimized.json: the automatic settings and parts (see persian_sunspace/study.py)."""
    keep = {key: full[key] for key in RECOMMENDED_KEYS}
    keep["objective"] = {lang: full["objective"][lang] for lang in ("en", "fa")}
    return json.dumps(keep, ensure_ascii=False, indent=1) + "\n"


def build_wheel(tree, out, when):
    """greenhouse_lab-<version>-py3-none-any.whl from the exported tree. The recommended settings are copied
    from web/data when the tree has them, so the package never lags behind the site's data."""
    site = tree / "web/data/models/studio-01-optimized.json"
    if site.is_file():
        (tree / "persian_sunspace/recommended.json").write_text(
            trim_recommended(json.loads(site.read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
    dist = tree.parent / "wheel-out"
    dist.mkdir()
    env = dict(os.environ, SOURCE_DATE_EPOCH=str(when))
    attempts = []
    if importlib.util.find_spec("build"):
        attempts.append([sys.executable, "-m", "build", "--wheel", "--no-isolation", "--outdir", dist, tree])
    attempts.append([sys.executable, "-m", "pip", "wheel", "--no-deps", "--no-build-isolation", "--quiet", "-w", dist, tree])
    if shutil.which("uv"):
        attempts.append(["uv", "build", "--wheel", "--out-dir", dist, tree])
    for cmd in attempts:
        try:
            run(cmd, cwd=tree, env=env)
        except (subprocess.CalledProcessError, OSError):
            continue
        wheels = sorted(dist.glob("*.whl"))
        if wheels:
            break
    else:
        raise SystemExit("could not build the wheel (tried python -m build, pip wheel, uv build)")
    wheel = wheels[0]
    expected = f"greenhouse_lab-{project_version(tree)}-py3-none-any.whl"
    if wheel.name != expected:
        raise SystemExit(f"wheel is named {wheel.name}, expected {expected}")
    shutil.copyfile(wheel, out / wheel.name)
    return wheel.name


def build_measures(tree, out):
    """Reuse build_site.py, which also feeds web/public, so the site and the release ZIP are the same file."""
    env = dict(os.environ)
    run([sys.executable, "build_site.py"], cwd=tree, env=env)
    shutil.copyfile(tree / "site-dist/Greenhouse-Lab-OpenStudio-Measures.zip",
                    out / "Greenhouse-Lab-OpenStudio-Measures.zip")


def build_site(tree, out, stamp, prebuilt, commit):
    web = tree / "web"
    if prebuilt:
        export = Path(prebuilt).resolve()
    else:
        npx = shutil.which("npx")
        if not npx:
            raise SystemExit("npx (Node.js 22.15 or later) is needed for the site export; or pass --site-out")
        run([npx, "--yes", "pnpm@12.5.1", "install", "--frozen-lockfile"], cwd=web)
        run([npx, "--yes", "pnpm@12.5.1", "run", "build"], cwd=web, env=dict(os.environ, GREENHOUSE_BUILD_ID=commit[:20]))
        export = web / "out"
    if not (export / "index.html").is_file():
        raise SystemExit(f"{export} is not a static export")
    z = Zipper(out / "openstudio-greenhouse-lab-site.zip", stamp)
    for path in sorted(p for p in export.rglob("*") if p.is_file()):
        z.add(path.relative_to(export).as_posix(), path.read_bytes())
    z.close()


def build_bundle(tree, files, out, stamp, csc, embed, when):
    digest = sha256_file(embed)
    if digest != PYTHON_EMBED_SHA256:
        raise SystemExit(f"{embed}: SHA-256 {digest} is not the pinned {PYTHON_EMBED_SHA256} ({PYTHON_EMBED_NAME})")
    pinned = (tree / "docs/PORTABLE_RUNTIME.json").read_text(encoding="utf-8")
    if PYTHON_EMBED_SHA256 not in pinned or PYTHON_VERSION not in pinned:
        raise SystemExit("docs/PORTABLE_RUNTIME.json does not describe the pinned runtime; update it")
    csc = Path(csc)
    if not csc.is_file():
        raise SystemExit(f"C# compiler not found: {csc} (pass --csc)")
    exe = tree.parent / "OpenStudioGreenhouseLab.exe"
    info = tree.parent / "AssemblyInfo.cs"
    info.write_text(assembly_info(project_version(tree)), encoding="utf-8")
    run([csc, "/nologo", "/target:winexe", "/optimize+", "/debug-", f"/win32icon:{tree / ICON}",
         "/reference:System.Windows.Forms.dll", "/reference:System.Management.dll", f"/out:{exe}", tree / "Launcher.cs", info])

    z = Zipper(out / "OpenStudio-Greenhouse-Lab-Windows-x64.zip", stamp)
    items = [(name, data, mode) for name, data, mode in files
             if not name[len(PREFIX):].startswith(BUNDLE_EXCLUDE)]
    items.append((PREFIX + "OpenStudioGreenhouseLab.exe",
                  normalize_exe(exe.read_bytes(), (tree / "Launcher.cs").read_bytes(), when), 0o755))
    with zipfile.ZipFile(embed) as runtime:
        for info in runtime.infolist():
            if info.is_dir():
                continue
            data = PTH_TEXT if info.filename == PTH_NAME else runtime.read(info)
            items.append((PREFIX + "runtime/" + info.filename, data, 0o755 if info.filename.endswith((".exe", ".dll", ".pyd")) else 0o644))
    if not any(n.endswith("runtime/" + PTH_NAME) for n, _, _ in items):
        raise SystemExit("runtime package has no " + PTH_NAME)
    for name, data, mode in sorted(items, key=lambda item: item[0]):
        z.add(name, data, mode)
    z.close()


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--out", required=True, help="output folder for the assets")
    p.add_argument("--python-embed", required=True, help="path of " + PYTHON_EMBED_NAME)
    p.add_argument("--csc", default=DEFAULT_CSC, help="path of csc.exe (default %(default)s)")
    p.add_argument("--site-out", help="a finished static export (web/out) instead of building one with pnpm")
    p.add_argument("--allow-dirty", action="store_true", help="build HEAD even if the working tree has changes")
    args = p.parse_args()

    if git("status", "--porcelain") and not args.allow_dirty:
        raise SystemExit("The working tree has uncommitted changes; the build uses HEAD. Commit, or pass --allow-dirty.")
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        raise SystemExit(f"{out} is not empty")
    commit = git("rev-parse", "HEAD")
    when = int(git("log", "-1", "--format=%ct", "HEAD"))
    stamp = time.gmtime(when)[:6]
    print(f"Building HEAD {commit[:12]}", flush=True)

    work = Path(tempfile.mkdtemp(prefix="greenhouse-release-"))
    try:
        tree, files = export_tree(work)
        sys.path.insert(0, str(tree))
        build_site_module = importlib.import_module("build_site")
        studio_hash = build_site_module.STUDIO_HASH
        template_hashes = build_site_module.template_hashes(tree)
        sys.path.remove(str(tree))

        source = out / "openstudio-greenhouse-lab-source.zip"
        z = Zipper(source, stamp)
        for name, data, mode in files:
            z.add(name, data, mode)
        z.close()
        shutil.copyfile(source, out / "Greenhouse-Lab-Full-Source.zip")

        build_measures(tree, out)
        build_site(tree, out, stamp, args.site_out, commit)
        build_bundle(tree, files, out, stamp, args.csc, args.python_embed, when)
        wheel = build_wheel(tree, out, when)
    finally:
        rmtree(work)

    assets = sorted(p.name for p in out.iterdir())
    for name in assets:
        check_safe(out / name, studio_hash, template_hashes)
    lines = [f"{sha256_file(out / name)}  {name}" for name in assets]
    (out / "Greenhouse-Lab-SHA256.txt").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print("\n".join(lines))
    print(FULL_SOURCE_NOTE)
    print("\nNo-exe start (no SmartScreen), needs uv: uvx --from "
          f"https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest/download/{wheel} openstudio-greenhouse-lab")


if __name__ == "__main__":
    main()
