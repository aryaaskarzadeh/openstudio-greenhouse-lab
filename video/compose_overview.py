"""Compose the "what you get" film: canvas scenes from films.js at 1080p and
60 fps, each scene as long as its narration, with burned-in subtitles,
narration and piano. Frames are drawn one by one in Chrome (exact timing,
no dropped frames) and encoded by ffmpeg.

    python video/compose_overview.py <work-dir> <lang> <out.mp4>

<work-dir> holds captures/ (from render.py) and voice/ (from narration.py).
"""

import base64
import io
import pathlib
import subprocess
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from cards import render_cards  # noqa: E402
from compose import FFMPEG, chunks, duration  # noqa: E402
from narration import WHAT_YOU_GET  # noqa: E402
from render import HOST, serve  # noqa: E402

FPS = 60
W, H = 1920, 1080


def main() -> None:
    work, lang, out = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3])
    keys = list(WHAT_YOU_GET)
    narr = {k: duration(work / "voice" / f"what-you-get-{lang}-{k}.mp3") for k in keys}
    lead = 0.5
    min_dur = [narr[k] + lead + 1.1 for k in keys]

    opts = {"noCaptions": True, "minDur": min_dur, "hd": True}

    def open_player(p):
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.route(f"{HOST}/**", serve(work))
        page.goto(f"{HOST}/player.html")
        total = page.evaluate("([n, l, o]) => window.setup(n, l, o)", ["what-you-get", lang, opts])
        return browser, page, total

    # First the scene timing, to place the narration and the subtitles.
    with sync_playwright() as p:
        browser, page, total = open_player(p)
        starts = page.evaluate("window.starts()")
        browser.close()
    placements, subs = [], []
    for k, (start, _) in zip(keys, starts):
        placements.append((work / "voice" / f"what-you-get-{lang}-{k}.mp3", start + lead))
        subs += chunks(WHAT_YOU_GET[k][lang]["sub"], start + lead, narr[k])
    cards = work / f"cards-overview-{lang}"
    render_cards(cards, [{"name": f"sub{i:03d}", "kind": "sub", "lang": lang, "text": s[2]} for i, s in enumerate(subs)])
    sub_img = [Image.open(cards / f"sub{i:03d}.png").convert("RGBA") for i in range(len(subs))]

    with sync_playwright() as p:
        browser, page, total = open_player(p)
        video = work / f"overview-video-{lang}.mp4"
        enc = subprocess.Popen([FFMPEG, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                                "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-tune", "animation", "-pix_fmt", "yuv420p", str(video)], stdin=subprocess.PIPE)
        nframes = int(total * FPS)
        poster = None
        for n in range(nframes):
            t = n / FPS
            data = page.evaluate("t => window.poster(t, 0.95)", t)
            frame = Image.open(io.BytesIO(base64.b64decode(data.split(",", 1)[1]))).convert("RGB")
            for i, (a, b, _) in enumerate(subs):
                if a <= t < b:
                    im = sub_img[i]
                    frame.paste(im, ((W - im.width) // 2, H - im.height - 18), im)
                    break
            if n == int(2.6 * FPS):
                poster = frame.copy()
            enc.stdin.write(frame.tobytes())
            if n % (FPS * 10) == 0:
                print(f"overview {lang}: {t:5.1f} / {total:.1f} s", flush=True)
        enc.stdin.close()
        enc.wait()
        browser.close()

    music = work / f"music-overview-{int(total) + 2}.wav"
    if not music.exists():
        subprocess.run([sys.executable, str(pathlib.Path(__file__).parent / "music.py"), f"{total + 1:.1f}", str(music)], check=True)
    args = [FFMPEG, "-y", "-v", "error", "-i", str(video), "-i", str(music)]
    filters = ["[1:a]volume=0.55[m]"]
    for i, (path, start) in enumerate(placements):
        args += ["-i", str(path)]
        ms = int(start * 1000)
        filters.append(f"[{i + 2}:a]aresample=44100,adelay={ms}|{ms},volume=1.15[v{i}]")
    filters.append("".join(f"[v{i}]" for i in range(len(placements))) + f"amix=inputs={len(placements)}:normalize=0[v]")
    filters.append("[v]asplit=2[vk][vs]")
    filters.append("[m][vk]sidechaincompress=threshold=0.04:ratio=5:attack=30:release=500[md]")
    filters.append("[md][vs]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]")
    args += ["-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
             "-movflags", "+faststart", "-t", f"{total:.2f}", str(out)]
    subprocess.run(args, check=True)

    def stamp(s):
        return f"{int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{s % 60:06.3f}"

    vtt = ["WEBVTT", ""]
    for i, (a, b, text) in enumerate(subs, 1):
        vtt += [str(i), f"{stamp(a)} --> {stamp(b)}", text, ""]
    out.with_suffix(".vtt").write_text("\n".join(vtt), encoding="utf-8")
    if poster:
        poster.save(out.with_suffix(".jpg"), quality=86)
    print("wrote", out, f"{total:.1f} s")


if __name__ == "__main__":
    main()
