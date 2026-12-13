#!/usr/bin/env python3
"""Move the Greenhouse Lab site origin to a new domain in every tracked text file.

    python tools/site/switch_domain.py --to https://greenhouselab.dev [--from ORIGIN] [--write]

Dry run by default. Skips CHANGELOG.md (history keeps the old URL), web/data/releases.json,
lock files and binaries. GitHub URLs are never touched. Python 3.10+, stdlib only.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_FROM = "https://openstudio-greenhouse-lab.vercel.app"
SKIP_PATHS = {"CHANGELOG.md", "web/data/releases.json"}
SKIP_NAMES = {"pnpm-lock.yaml", "uv.lock", "package-lock.json", "yarn.lock", "poetry.lock", "Cargo.lock"}
GITHUB_REPO = "github.com/aryaaskarzadeh/openstudio-greenhouse-lab"


def validate_origin(value: str) -> str:
    parts = urlsplit(value)
    if (parts.scheme != "https" or not parts.hostname or parts.path or parts.query
            or parts.fragment or parts.username or value.endswith("/")):
        raise ValueError(f"{value!r} must be an https origin with no path or trailing slash")
    return value


def replace_origin(text: str, old: str, new: str) -> tuple[str, int]:
    """Replace the full origin and the bare host. GitHub repo URLs are left as they are."""
    old_host, new_host = urlsplit(old).netloc, urlsplit(new).netloc
    # Host not glued to a longer name or to a GitHub repo path (the repo name equals the subdomain).
    pattern = re.compile(
        r"(?<![\w.-])(?:" + re.escape(old) + r"|" + re.escape(old_host) + r")(?![\w-]|\.[\w])"
    )

    def sub(m: re.Match) -> str:
        before = text[max(0, m.start() - len("github.com/aryaaskarzadeh/")):m.start()]
        if before.endswith("github.com/aryaaskarzadeh/"):
            return m.group(0)
        return new if m.group(0) == old else new_host

    return pattern.subn(sub, text)


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    return [p for p in out.decode("utf-8").split("\0") if p]


def scan(old: str, new: str) -> list[tuple[str, int, bytes]]:
    results = []
    for rel in tracked_files():
        if rel in SKIP_PATHS or Path(rel).name in SKIP_NAMES:
            continue
        path = ROOT / rel
        if not path.is_file():
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        # Operate on decoded text without newline translation, so CRLF/LF survive.
        changed, count = replace_origin(text, old, new)
        if count:
            results.append((rel, count, changed.encode("utf-8")))
    return results


CHECKLIST = """
Follow-ups this tool cannot do:
  1. measures/greenhouse_performance_report/measure.rb changed: run
       openstudio measure -u measures/greenhouse_performance_report
     and, if tests/test_versions.py or the measure contract tests require it, bump the
     VERSION and add a CHANGELOG entry.
  2. Rebuild any generated files under site/ (and web/ outputs) and run the full tests.
  3. Re-render the launch images (share image, social preview) that show the address.
  4. In Vercel: add the new domain to the project, then redirect the vercel.app domain to it.
  5. Update external places: GitHub repository website field, social profiles, Search Console.
"""


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--to", required=True, help="new origin, e.g. https://greenhouselab.dev")
    ap.add_argument("--from", dest="old", default=DEFAULT_FROM, help=f"current origin (default {DEFAULT_FROM})")
    ap.add_argument("--write", action="store_true", help="apply the changes (default is a dry run)")
    args = ap.parse_args(argv)
    try:
        new, old = validate_origin(args.to), validate_origin(args.old)
    except ValueError as exc:
        ap.error(str(exc))
    if new == old:
        ap.error("--to and --from are the same")
    results = scan(old, new)
    for rel, count, _ in results:
        print(f"{rel}: {count}")
    total = sum(c for _, c, _ in results)
    print(f"\n{len(results)} files, {total} replacements ({'written' if args.write else 'dry run'})")
    if args.write:
        for rel, _, data in results:
            (ROOT / rel).write_bytes(data)
        print(CHECKLIST)
    else:
        print("Add --write to apply.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
