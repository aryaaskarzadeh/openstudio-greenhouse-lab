"""Pull the launcher out of the Windows bundle for code signing, and put the signed one back.

  python tools/releases/repack_signed.py extract --zip DIST/OpenStudio-Greenhouse-Lab-Windows-x64.zip --out DIR
  python tools/releases/repack_signed.py replace --zip DIST/OpenStudio-Greenhouse-Lab-Windows-x64.zip --exe SIGNED.exe

`extract` writes DIR/OpenStudioGreenhouseLab.exe. `replace` rewrites the ZIP with every member in the same
order, with the same timestamps and modes, and only the launcher's bytes changed, then rewrites
Greenhouse-Lab-SHA256.txt in the ZIP's folder so that it lists the files as they are now.
Standard library only. Used by .github/workflows/release.yml.
"""
import argparse
import hashlib
import os
import sys
import zipfile
from pathlib import Path

EXE_MEMBER = "openstudio-greenhouse-lab/OpenStudioGreenhouseLab.exe"
SHA_FILE = "Greenhouse-Lab-SHA256.txt"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def extract(archive, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as z:
        data = z.read(EXE_MEMBER)
    target = out / Path(EXE_MEMBER).name
    target.write_bytes(data)
    return target


def replace(archive, exe):
    archive = Path(archive)
    data = Path(exe).read_bytes()
    if data[:2] != b"MZ":
        raise SystemExit(f"{exe} is not a Windows executable")
    temp = archive.with_name(archive.name + ".new")
    with zipfile.ZipFile(archive) as src, zipfile.ZipFile(temp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as dst:
        found = False
        for info in src.infolist():
            new = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            new.compress_type = zipfile.ZIP_DEFLATED
            new.external_attr = info.external_attr
            new.create_system = info.create_system
            body = src.read(info)
            if info.filename == EXE_MEMBER:
                body, found = data, True
            dst.writestr(new, body, compresslevel=9)
        if not found:
            temp.unlink()
            raise SystemExit(f"{archive} has no {EXE_MEMBER}")
    os.replace(temp, archive)
    return write_hashes(archive.parent)


def write_hashes(folder):
    folder = Path(folder)
    names = sorted(p.name for p in folder.iterdir() if p.is_file() and p.name != SHA_FILE)
    lines = [f"{sha256_file(folder / name)}  {name}" for name in names]
    (folder / SHA_FILE).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    return lines


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="command", required=True)
    e = sub.add_parser("extract")
    e.add_argument("--zip", required=True)
    e.add_argument("--out", required=True)
    r = sub.add_parser("replace")
    r.add_argument("--zip", required=True)
    r.add_argument("--exe", required=True)
    args = p.parse_args()
    if args.command == "extract":
        print(extract(args.zip, args.out))
    else:
        print("\n".join(replace(args.zip, args.exe)))


if __name__ == "__main__":
    sys.exit(main())
