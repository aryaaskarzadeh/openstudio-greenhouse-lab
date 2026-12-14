"""Render the tutorial films with Chrome: canvas frames, synthesized piano.

    python video/render.py [--film getting-started|what-you-get|all] [--lang en|fa|all]

1. Screenshots the website pages the films show (from greenhouselab.dev).
2. Opens video/player.html in Chrome, which draws each film on a canvas.
3. Records it in real time with MediaRecorder (H.264 + AAC in MP4), with music
   from music.py, and writes web/static/video/<film>-<lang>.mp4 and a poster
   <film>-<lang>.jpg.

Needs Python Playwright and Google Chrome (for H.264). Work files go to
--work (default: a temporary folder).
"""

import argparse
import base64
import json
import mimetypes
import pathlib
import subprocess
import sys
import tempfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
VIDEO = ROOT / "video"
SITE = "https://greenhouselab.dev"
HOST = "http://film.local"
FILMS = ["getting-started", "what-you-get"]
LANGS = ["en", "fa"]

# Pages of the website the films show: path, the element to scroll to, and
# the boxes whose centres the cursor points at.
CAPTURES = {
    "downloads": ("/docs/downloads", "#openstudio-application", {"openstudio": "#openstudio-application"}),
    "weather": ("/docs/weather-files", "main input", {"search": "main input"}),
    "templates": ("/docs/templates", "main img", {}),
}

REVEAL = "document.querySelectorAll('[data-reveal-state]').forEach(e => e.setAttribute('data-reveal-state', 'shown'))"


def capture(browser, work: pathlib.Path) -> None:
    out = work / "captures"
    out.mkdir(parents=True, exist_ok=True)
    index = {}
    page = browser.new_page(viewport={"width": 1280, "height": 760}, device_scale_factor=1.5, color_scheme="dark")
    for lang in LANGS:
        prefix = "/fa" if lang == "fa" else ""
        for name, (path, anchor, targets) in CAPTURES.items():
            page.goto(SITE + prefix + path, wait_until="networkidle")
            page.evaluate(REVEAL)
            page.locator(anchor).first.scroll_into_view_if_needed()
            page.evaluate(f"document.querySelector({json.dumps(anchor)}).scrollIntoView({{block: 'center'}})")
            page.wait_for_timeout(900)
            page.evaluate(REVEAL)
            page.wait_for_timeout(300)
            boxes = {}
            for key, selector in targets.items():
                b = page.locator(selector).first.bounding_box()
                boxes[key] = {"x": round((b["x"] + min(b["width"], 260) / 2) * 1.5), "y": round((b["y"] + b["height"] / 2) * 1.5)}
            file = out / f"{name}-{lang}.png"
            page.screenshot(path=str(file))
            index[f"{name}-{lang}"] = {"w": 1920, "h": 1140, "targets": boxes}
            print("captured", file.name, boxes)
    (out / "captures.json").write_text(json.dumps(index, indent=1), encoding="utf-8")
    page.close()


def serve(work: pathlib.Path):
    roots = {
        "/captures/": work / "captures",
        "/music/": work / "music",
        "/static/": ROOT / "web" / "static",
        "/site/": ROOT / "site",
        "/": VIDEO,
    }

    def handler(route):
        path = route.request.url[len(HOST):].split("?")[0]
        for prefix, folder in roots.items():
            if path.startswith(prefix):
                file = (folder / path[len(prefix):]).resolve()
                if folder.resolve() in file.parents and file.is_file():
                    kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
                    if file.suffix == ".js":
                        kind = "text/javascript"
                    return route.fulfill(status=200, body=file.read_bytes(), headers={"Content-Type": kind})
        return route.fulfill(status=404, body="not found")

    return handler


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--film", default="all", choices=FILMS + ["all"])
    parser.add_argument("--lang", default="all", choices=LANGS + ["all"])
    parser.add_argument("--work", default=None)
    parser.add_argument("--out", default=str(ROOT / "web" / "static" / "video"))
    args = parser.parse_args()
    work = pathlib.Path(args.work or tempfile.mkdtemp(prefix="gl-film-"))
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (work / "music").mkdir(parents=True, exist_ok=True)
    films = FILMS if args.film == "all" else [args.film]
    langs = LANGS if args.lang == "all" else [args.lang]

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
        if not (work / "captures" / "captures.json").exists():
            capture(browser, work)
        context = browser.new_context(viewport={"width": 1280, "height": 720}, accept_downloads=True)
        context.route(f"{HOST}/**", serve(work))
        for name in films:
            for lang in langs:
                page = context.new_page()
                page.on("console", lambda m: print("  page:", m.text) if m.type in ("error", "warning") else None)
                page.goto(f"{HOST}/player.html")
                total = page.evaluate("([n, l]) => window.setup(n, l)", [name, lang])
                music = work / "music" / f"{name}.wav"
                if not music.exists():
                    subprocess.run([sys.executable, str(VIDEO / "music.py"), f"{total + 1:.1f}", str(music)], check=True)
                poster = page.evaluate("t => window.poster(t)", 2.6)
                (out / f"{name}-{lang}.jpg").write_bytes(base64.b64decode(poster.split(",", 1)[1]))
                print(f"recording {name}-{lang}: {total:.1f} s")
                with page.expect_download(timeout=int((total + 60) * 1000)) as download:
                    info = page.evaluate("u => window.record(u)", f"{HOST}/music/{name}.wav")
                ext = "mp4" if info["mimeType"].startswith("video/mp4") else "webm"
                target = out / f"{name}-{lang}.{ext}"
                download.value.save_as(str(target))
                print(f"  wrote {target.name}: {info['mimeType']}, {info['size'] / 1e6:.1f} MB")
                page.close()
        browser.close()


if __name__ == "__main__":
    main()
