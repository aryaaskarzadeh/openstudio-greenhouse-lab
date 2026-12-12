"""Save our own latest release and the official OpenStudio, EnergyPlus and SketchUp plug-in releases for the
site's downloads page (web/data/releases.json).

  python tools/releases/snapshot.py        (set GITHUB_TOKEN to avoid rate limits)
"""
import json
import re
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPOS = {
    "app": "openstudiocoalition/OpenStudioApplication",
    "sdk": "NatLabRockies/OpenStudio",
    "sketchup": "openstudiocoalition/openstudio-sketchup-plugin",
    "energyplus": "NatLabRockies/EnergyPlus",
}
OWN_REPO = "aryaaskarzadeh/openstudio-greenhouse-lab"
KEEP = {"app": 8, "sdk": 4, "sketchup": 4, "energyplus": 3}


def get(url):
    request = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "greenhouse-lab-snapshot"})
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(request, timeout=60) as response:  # nosec B310 - fixed api.github.com URLs
        return json.load(response)


def platform_of(name):
    n = name.lower()
    if n.endswith(".rbz"):
        return "sketchup"
    if "windows" in n and (n.endswith(".exe") or n.endswith(".zip")):
        return "windows-zip" if n.endswith(".zip") else "windows"
    if n.endswith(".dmg") or ("darwin" in n and n.endswith(".tar.gz")):
        if n.endswith(".tar.gz"):
            return None
        return "macos-arm64" if "arm64" in n else "macos-x86_64"
    if n.endswith(".deb"):
        if "arm64" in n:
            return None
        for v in ("20.04", "22.04", "24.04"):
            if v in n:
                return f"ubuntu-{v}"
    return None


def own_release():
    """Our own latest release: tag, date, page and every asset with its SHA-256."""
    r = get(f"https://api.github.com/repos/{OWN_REPO}/releases/latest")
    return {"repo": OWN_REPO, "version": r["tag_name"].lstrip("v"), "tag": r["tag_name"], "date": r["published_at"][:10],
            "page": r["html_url"],
            "assets": [{"name": a["name"], "size": a["size"], "url": a["browser_download_url"],
                        "sha256": (a.get("digest") or "").removeprefix("sha256:")} for a in r.get("assets", [])]}


def main():
    out = {"updated": time.strftime("%Y-%m-%d"), "products": {}}
    out["greenhouse_lab"] = own_release()
    print("greenhouse_lab", out["greenhouse_lab"]["tag"], len(out["greenhouse_lab"]["assets"]))
    for kind, repo in REPOS.items():
        releases = [r for r in get(f"https://api.github.com/repos/{repo}/releases?per_page=40") if not r.get("draft")]
        if kind == "energyplus":
            # Plain x.y.z tags only: the repository also tags test builds.
            releases = [r for r in releases if not r.get("prerelease") and re.fullmatch(r"v?\d+\.\d+\.\d+", r["tag_name"])]
        else:
            # Newest first; keep release candidates only when newer than every stable release.
            stable = [r for r in releases if not r.get("prerelease")]
            newest_stable = stable[0]["published_at"] if stable else ""
            releases = [r for r in releases if not r.get("prerelease") or r["published_at"] > newest_stable]
        items = []
        for r in releases[: KEEP[kind]]:
            files = []
            for a in r.get("assets", []):
                p = platform_of(a["name"])
                if p:
                    files.append({"platform": p, "name": a["name"], "size": a["size"], "url": a["browser_download_url"],
                                  "sha256": (a.get("digest") or "").removeprefix("sha256:")})
            items.append({"version": r["tag_name"].lstrip("v"), "prerelease": bool(r.get("prerelease")),
                          "date": r["published_at"][:10], "page": r["html_url"], "files": files})
        out["products"][kind] = {"repo": repo, "releases": items}
        print(kind, [(i["version"], len(i["files"])) for i in items])
    target = ROOT / "web" / "data" / "releases.json"
    target.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {target}")


if __name__ == "__main__":
    sys.exit(main())
