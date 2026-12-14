"""Title cards, end cards and subtitle images, drawn by Chrome so Persian
text is shaped correctly. Each is a PNG with a transparent background where
it should have one.

    render_cards(work, items) where items is a list of
    {"name": ..., "kind": "title"|"end"|"sub", "lang": "en"|"fa", ...}
"""

import html
import pathlib

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"

CSS = """
@font-face { font-family: Geist; src: url(geist-latin.woff2); font-weight: 100 900; }
@font-face { font-family: GeistMono; src: url(geist-mono-latin.woff2); font-weight: 100 900; }
@font-face { font-family: Vazirmatn; src: url(vazirmatn.woff2); font-weight: 100 900; }
html, body { margin: 0; background: transparent; }
body.en { font-family: Geist, Vazirmatn, sans-serif; }
body.fa { font-family: Vazirmatn, Geist, sans-serif; }
.card { width: 1920px; height: 1080px; display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: radial-gradient(900px 600px at 25% 20%, rgba(74,222,128,.16), transparent 70%),
              radial-gradient(900px 700px at 80% 85%, rgba(74,222,128,.10), transparent 70%), linear-gradient(135deg, #07100b, #0d1712);
  color: #f4f4f5; text-align: center; }
.logo { width: 112px; height: 112px; border-radius: 26px; }
.brand { margin-top: 26px; font-size: 38px; font-weight: 600; color: #a1a1aa; letter-spacing: .01em; }
.title { margin-top: 22px; font-size: 96px; font-weight: 750; line-height: 1.15; max-width: 1600px; }
.subtitle { margin-top: 30px; font-size: 40px; color: #a1a1aa; font-weight: 500; }
.url { margin-top: 46px; font-family: GeistMono, monospace; font-size: 46px; font-weight: 600; color: #4ade80;
  padding: 18px 44px; border: 3px solid #4ade80; border-radius: 999px; background: rgba(74,222,128,.12); direction: ltr; }
.sub { display: inline-block; max-width: 1560px; padding: 14px 30px; border-radius: 16px; background: rgba(8,10,9,.80);
  color: #fff; font-size: 40px; line-height: 1.45; font-weight: 560; text-align: center; box-shadow: 0 6px 24px rgba(0,0,0,.35); }
body.fa .sub { font-size: 40px; line-height: 1.6; }
.wrap { padding: 20px; display: inline-block; }
"""


def _page(item: dict) -> str:
    lang = item["lang"]
    direction = "rtl" if lang == "fa" else "ltr"
    if item["kind"] == "sub":
        inner = f'<div class="wrap"><div class="sub" id="el">{html.escape(item["text"])}</div></div>'
    else:
        url = f'<div class="url">{html.escape(item["url"])}</div>' if item.get("url") else ""
        inner = (
            f'<div class="card" id="el"><img class="logo" src="icon.svg">'
            f'<div class="brand" dir="ltr">Greenhouse Lab</div>'
            f'<div class="title">{html.escape(item["title"])}</div>'
            f'<div class="subtitle">{html.escape(item.get("subtitle", ""))}</div>{url}</div>'
        )
    return f'<!doctype html><html dir="{direction}"><head><meta charset="utf-8"><style>{CSS}</style></head><body class="{lang}">{inner}</body></html>'


def render_cards(out: pathlib.Path, items: list) -> None:
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        for item in items:
            path = out / f"{item['name']}.png"
            page_file = SITE / "_card.html"
            page_file.write_text(_page(item), encoding="utf-8")
            try:
                page.goto(page_file.as_uri())
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(150)
                page.locator("#el").screenshot(path=str(path), omit_background=True)
            finally:
                page_file.unlink(missing_ok=True)
        browser.close()
