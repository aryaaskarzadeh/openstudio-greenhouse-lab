"""Compose the real-recording film from record_app.py's capture and log.

    python video/compose.py <take-dir> <work-dir> <lang> <out.mp4>

At 60 fps: the screen recording, framed by the logged camera moves; a drawn
cursor that follows the logged mouse smoothly (the recording itself has no
cursor); a ripple on each click; the dragged measure's name beside the
cursor; blurred areas that show private folders; burned-in subtitles; a
title and an end card. The soundtrack is the narration from narration.py
over the piano from music.py. Also writes <out>.vtt subtitles and <out>.jpg.
"""

import bisect
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from cards import render_cards  # noqa: E402
from narration import GETTING_STARTED  # noqa: E402

FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = str(pathlib.Path(FFMPEG).with_name(pathlib.Path(FFMPEG).name.replace("ffmpeg", "ffprobe")))
W, H = 1920, 1080
SW, SH = 1920, 1010  # the recorded screen
FPS = 60
SRC_FPS = 30
BAND = H - SH  # dark band under the screen
ACCENT = (74, 222, 128)
PRIVATE = [(1876, 44, 1920, 106)]  # an always-on-top widget at the top right
CARDS = {
    "title": {"en": ("From zero to your first report", "Greenhouse Lab for OpenStudio · Studio 01 tutorial"),
              "fa": ("از صفر تا اولین گزارش", "Greenhouse Lab برای OpenStudio · آموزش استودیو ۰۱")},
    "end": {"en": ("You're ready", "The full tutorial, with every detail:", "greenhouselab.dev/docs/quickstart"),
            "fa": ("آماده‌اید", "آموزش کامل با همهٔ جزئیات:", "greenhouselab.dev/fa/docs/quickstart")},
}

ease = lambda t: 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2  # noqa: E731


def duration(path) -> float:
    out = subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], capture_output=True, text=True)
    return float(out.stdout.strip())


def chunks(text: str, start: float, length: float) -> list:
    """Split a narration line into subtitle chunks timed by their length."""
    parts = [p.strip() for p in re.split(r"(?<=[.!?؟])\s+", text) if p.strip()]
    pieces = []
    for p in parts:
        words = p.split()
        while len(" ".join(words)) > 95:  # keep each chunk to about two lines
            cut = len(words) // 2
            pieces.append(" ".join(words[:cut]))
            words = words[cut:]
        pieces.append(" ".join(words))
    total = sum(len(p) for p in pieces)
    out, t = [], start
    for p in pieces:
        d = length * len(p) / total
        out.append((t, t + d, p))
        t += d
    return out


class Source:
    """Sequential frames of the screen recording."""

    def __init__(self, path):
        self.proc = subprocess.Popen([FFMPEG, "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
        self.index = -1
        self.frame = None

    def get(self, index: int) -> np.ndarray:
        while self.index < index:
            raw = self.proc.stdout.read(SW * SH * 3)
            if len(raw) < SW * SH * 3:
                break
            self.frame = np.frombuffer(raw, np.uint8).reshape(SH, SW, 3)
            self.index += 1
        return self.frame


def arrow(scale=1.0) -> Image.Image:
    s = 2.3 * scale
    pts = [(0, 0), (0, 22.2), (5.4, 17), (9, 25.4), (12.9, 23.7), (9.3, 15.4), (16.9, 15.4)]
    pts = [(x * s + 8, y * s + 6) for x, y in pts]
    img = Image.new("RGBA", (int(60 * scale) + 20, int(80 * scale) + 20), (0, 0, 0, 0))
    shadow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).polygon([(x + 2, y + 4) for x, y in pts], fill=(0, 0, 0, 140))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(4)))
    d = ImageDraw.Draw(img)
    d.polygon(pts, fill=(255, 255, 255, 255), outline=(17, 17, 17, 255), width=3)
    return img


def main() -> None:
    take, work, lang, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3], pathlib.Path(sys.argv[4])
    log = json.loads((take / "log.json").read_text(encoding="utf-8"))
    events = log["events"]
    mouse = log["mouse"]
    mt = [m[0] for m in mouse]
    voice = work / "voice"

    # --- the timeline: title card, recorded segments, end card ------------
    marks = [e for e in events if e["kind"] in ("segment", "done")]
    seg_src = {a["key"]: (a["t"], b["t"]) for a, b in zip(marks, marks[1:])}
    narr = {k: duration(voice / f"getting-started-{lang}-{k}.mp3") for k in GETTING_STARTED}
    clicks = [e for e in events if e["kind"] == "click"]

    pieces = []  # (out_start, out_end, kind, data)
    placements = []  # (voice file, out_start)
    subs = []  # (start, end, text)
    t = 0.0
    title_len = max(4.5, narr["intro"] + 1.4)
    pieces.append((t, t + title_len, "card", "title"))
    placements.append((voice / f"getting-started-{lang}-intro.mp3", t + 0.6))
    subs += chunks(GETTING_STARTED["intro"][lang]["sub"], t + 0.6, narr["intro"])
    t += title_len
    for key in [k for k in GETTING_STARTED if k not in ("intro", "end")]:
        a, b = seg_src[key]
        spans = [(a, b, 1.0)]
        xfade = False
        if key == "install":
            # Stop before the terminal closes: the desktop behind it is private.
            spans = [(a, b - 1.0, 1.0)]
        if key == "open":
            # Skip OpenStudio's start-up (and the desktop behind it): cross-fade
            # from the terminal to the main window, shortly before the first click.
            first = next(c["t"] for c in clicks if c["t"] > a)
            spans = [(first - 2.4, b, 1.0)]
            xfade = True
        natural = sum((e - s) / sp for s, e, sp in spans)
        length = max(natural, narr[key] + 1.0)
        pieces.append((t, t + length, "src", spans, xfade))
        placements.append((voice / f"getting-started-{lang}-{key}.mp3", t + 0.35))
        subs += chunks(GETTING_STARTED[key][lang]["sub"], t + 0.35, narr[key])
        t += length
    a, b = seg_src["end"]
    pieces.append((t, t + (b - a), "src", [(a, b, 1.0)], False))
    t += b - a
    end_len = max(5.0, narr["end"] + 1.6)
    pieces.append((t, t + end_len, "card", "end"))
    placements.append((voice / f"getting-started-{lang}-end.mp3", t + 0.5))
    subs += chunks(GETTING_STARTED["end"][lang]["sub"], t + 0.5, narr["end"])
    t += end_len
    total = t

    # --- cards and subtitle images --------------------------------------
    cards_dir = work / f"cards-{lang}"
    items = [
        {"name": "title", "kind": "title", "lang": lang, "title": CARDS["title"][lang][0], "subtitle": CARDS["title"][lang][1]},
        {"name": "end", "kind": "end", "lang": lang, "title": CARDS["end"][lang][0], "subtitle": CARDS["end"][lang][1], "url": CARDS["end"][lang][2]},
    ] + [{"name": f"sub{i:03d}", "kind": "sub", "lang": lang, "text": s[2]} for i, s in enumerate(subs)]
    render_cards(cards_dir, items)
    card_img = {n: Image.open(cards_dir / f"{n}.png").convert("RGB") for n in ("title", "end")}
    sub_img = [Image.open(cards_dir / f"sub{i:03d}.png").convert("RGBA") for i in range(len(subs))]
    sub_starts = [s[0] for s in subs]

    # --- per-frame helpers ------------------------------------------------
    cams = [e for e in events if e["kind"] == "cam"]
    cam_t = [c["t"] for c in cams]
    blurs = [e for e in events if e["kind"] == "blur"]
    presses = [e for e in events if e["kind"] == "press"]
    releases = [e for e in events if e["kind"] == "release"]

    def camera(st):
        """Zoom and focus at a moment: each cam event eases in over 0.9 s from the one before."""
        j = bisect.bisect_right(cam_t, st) - 1
        if j < 0:
            return 1.0, SW / 2, SH / 2
        prev = cams[j - 1] if j > 0 else {"zoom": 1.0, "x": SW / 2, "y": SH / 2}
        cur = cams[j]
        p = ease(min(1.0, (st - cur["t"]) / 0.9))
        lerp = lambda k: prev[k] + (cur[k] - prev[k]) * p  # noqa: E731
        return lerp("zoom"), lerp("x"), lerp("y")
    def mouse_at(st):
        i = bisect.bisect_left(mt, st)
        if i <= 0:
            return mouse[0][1], mouse[0][2]
        if i >= len(mouse):
            return mouse[-1][1], mouse[-1][2]
        (t0, x0, y0), (t1, x1, y1) = mouse[i - 1], mouse[i]
        f = (st - t0) / max(1e-6, t1 - t0)
        return x0 + (x1 - x0) * f, y0 + (y1 - y0) * f

    def blur_rect(st):
        # A dialog opens with the click before its blur event: start 1.6 s earlier.
        on = None
        for b in blurs:
            if b["t"] - (1.6 if b["on"] else 0) > st:
                break
            on = b.get("rect") if b["on"] else None
        return on

    font = ImageFont.truetype(r"C:\Windows\Fonts\seguisb.ttf", 22)
    cursor = arrow()
    cursor_pressed = arrow(0.88)

    def src_time(piece, local):
        """Source time for a moment inside a recorded piece (holding the last frame)."""
        acc = 0.0
        for s, e, sp in piece:
            span = (e - s) / sp
            if local <= acc + span:
                return s + (local - acc) * sp
            acc += span
        return piece[-1][1] - 1 / SRC_FPS

    # --- render ------------------------------------------------------------
    tmp_video = work / f"video-{lang}.mp4"
    enc = subprocess.Popen([FFMPEG, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                            "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-tune", "animation", "-pix_fmt", "yuv420p", str(tmp_video)], stdin=subprocess.PIPE)
    src = Source(take / "capture.mp4")
    preview = [float(x) for x in sys.argv[5].split(",")] if len(sys.argv) > 5 else None
    nframes = int(total * FPS)
    poster = None
    last_screen = None
    for n in range(nframes):
        ot = n / FPS
        piece = next(p for p in pieces if ot < p[1]) if ot < pieces[-1][1] else pieces[-1]
        frame = Image.new("RGB", (W, H), (9, 13, 11))
        if piece[2] == "card":
            local = ot - piece[0]
            length = piece[1] - piece[0]
            img = card_img[piece[3]]
            z = 1.0 + 0.04 * (local / length)
            cw, ch = int(W / z), int(H / z)
            img = img.crop(((W - cw) // 2, (H - ch) // 2, (W + cw) // 2, (H + ch) // 2)).resize((W, H), Image.BILINEAR)
            fade = min(1.0, local / 0.6, (length - local) / 0.6) if piece[3] == "end" else min(1.0, local / 0.6)
            frame = Image.blend(frame, img, max(0.0, fade))
        else:
            st = src_time(piece[3], ot - piece[0])
            raw = src.get(int(st * SRC_FPS))
            screen = Image.fromarray(raw)
            for r in PRIVATE + ([blur_rect(st)] if blur_rect(st) else []):
                box = tuple(r)
                screen.paste(screen.crop(box).filter(ImageFilter.GaussianBlur(14)), box[:2])
            z, fx, fy = camera(st)
            vw, vh = SW / z, SH / z
            x0 = min(max(fx - vw / 2, 0), SW - vw)
            y0 = min(max(fy - vh / 2, 0), SH - vh)
            view = screen.resize((SW, SH), Image.BILINEAR, box=(x0, y0, x0 + vw, y0 + vh))
            to_screen = lambda x, y: ((x - x0) * z, (y - y0) * z)  # noqa: E731
            mx, my = mouse_at(st)
            sx, sy = to_screen(mx, my)
            over = Image.new("RGBA", (SW, SH), (0, 0, 0, 0))
            d = ImageDraw.Draw(over)
            for c in clicks:
                age = st - c["t"]
                if 0 <= age < 0.55:
                    p = age / 0.55
                    cx, cy = to_screen(c["x"], c["y"])
                    r = 12 + 40 * p
                    a = int(230 * (1 - p))
                    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=ACCENT + (int(a * 0.3),), outline=ACCENT + (a,), width=4)
            held = next((p for p in presses if p["t"] <= st and not any(r["t"] > p["t"] and r["t"] <= st for r in releases)), None)
            if held and held.get("item"):
                tw = d.textlength(held["item"], font=font)
                bx, by = sx + 30, sy + 22
                d.rounded_rectangle((bx, by, bx + tw + 30, by + 40), radius=20, fill=(12, 12, 12, 235), outline=ACCENT + (255,), width=2)
                d.text((bx + 15, by + 6), held["item"], font=font, fill=(244, 244, 245, 255))
            pressed = held is not None or any(0 <= st - c["t"] < 0.18 for c in clicks)
            cur = cursor_pressed if pressed else cursor
            over.alpha_composite(cur, (int(sx) - 8, int(sy) - 6)) if 0 <= sx < SW and 0 <= sy < SH else None
            view = view.convert("RGBA")
            view.alpha_composite(over)
            local = ot - piece[0]
            if piece[4] and local < 0.5 and last_screen is not None:
                view = Image.blend(last_screen, view, local / 0.5)
            elif not (piece[4] and local < 0.5):
                last_screen = view
            frame.paste(view.convert("RGB"), (0, 0))
        # Subtitles, bottom centre.
        i = bisect.bisect_right(sub_starts, ot) - 1
        if 0 <= i < len(subs) and ot < subs[i][1]:
            im = sub_img[i]
            frame.paste(im, ((W - im.width) // 2, H - im.height - 10), im)
        if n == int(3.0 * FPS):
            poster = frame.copy()
        if preview is not None:
            if any(abs(ot - p) < 0.5 / FPS for p in preview):
                frame.save(work / f"preview-{lang}-{ot:06.2f}.jpg", quality=88)
            if ot > max(preview):
                print("preview done")
                return
            continue
        enc.stdin.write(frame.tobytes())
        if n % (FPS * 10) == 0:
            print(f"{lang}: {ot:6.1f} / {total:.1f} s", flush=True)
    enc.stdin.close()
    enc.wait()

    # --- soundtrack ----------------------------------------------------------
    music = work / f"music-getting-started-{int(total) + 2}.wav"
    if not music.exists():
        subprocess.run([sys.executable, str(pathlib.Path(__file__).parent / "music.py"), f"{total + 1:.1f}", str(music)], check=True)
    args = [FFMPEG, "-y", "-v", "error", "-i", str(tmp_video), "-i", str(music)]
    filters = ["[1:a]volume=0.55[m]"]
    for i, (path, start) in enumerate(placements):
        args += ["-i", str(path)]
        ms = int(start * 1000)
        filters.append(f"[{i + 2}:a]aresample=44100,adelay={ms}|{ms},volume=1.15[v{i}]")
    voices = "".join(f"[v{i}]" for i in range(len(placements)))
    filters.append(f"{voices}amix=inputs={len(placements)}:normalize=0[v]")
    filters.append("[v]asplit=2[vk][vs]")
    filters.append("[m][vk]sidechaincompress=threshold=0.04:ratio=5:attack=30:release=500[md]")
    filters.append("[md][vs]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]")
    args += ["-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
             "-movflags", "+faststart", "-t", f"{total:.2f}", str(out)]
    subprocess.run(args, check=True)

    # --- subtitles file and poster --------------------------------------------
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
