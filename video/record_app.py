"""Record the real Studio 01 session in OpenStudio Application (Windows).

    python video/record_app.py <work-dir> [--dry]

It drives OpenStudio with the real mouse and keyboard, from installing the
measures to reading the report, while it records the screen (30 fps) and
logs the mouse 120 times a second, every click, every narration segment,
the camera framing and the screen areas to blur. compose.py turns that into
the films. Nothing touches the mouse or keyboard while it runs: moving the
mouse into a screen corner stops it (pyautogui's fail-safe).

--dry runs the actions and saves a screenshot at each checkpoint instead of
recording, to check the coordinates first. Set OPENSTUDIO_APP to the
OpenStudioApp executable (1.11 or later, for Studio 01) and, if ffmpeg is not
on the PATH, FFMPEG to its executable. Coordinates assume a 1920 x 1080 screen
at 100 % scale with OpenStudio maximized.
"""

import ctypes
import json
import os
import pathlib
import shutil
import subprocess
import sys
import threading
import time

ctypes.windll.shcore.SetProcessDpiAwareness(2)
import mss  # noqa: E402
import mss.tools  # noqa: E402
import pyautogui  # noqa: E402

from keys import press as _press, type_text  # noqa: E402
from winsafe import FocusLost, Guard, find, focus, pid_of, user32  # noqa: E402

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0

APP = os.environ.get("OPENSTUDIO_APP", "OpenStudioApp")  # the OpenStudio Application executable
FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"
FOLDER = pathlib.Path(r"C:\GreenhouseLab-Video")
EPW = "IRN_GI_Rasht.Intl.AP.407190_TMYx.2011-2025.epw"
REGION = {"left": 0, "top": 0, "width": 1920, "height": 1010}
FPS = 30


class Recorder:
    def __init__(self, work: pathlib.Path, dry: bool):
        self.work = work
        self.dry = dry
        self.t0 = None
        self.log = {"fps": FPS, "size": [REGION["width"], REGION["height"]], "mouse": [], "events": []}
        self.running = False

    def now(self) -> float:
        return time.perf_counter() - self.t0

    def event(self, kind: str, **data) -> None:
        self.log["events"].append({"t": round(self.now(), 3), "kind": kind, **data})

    # --- capture -----------------------------------------------------------

    def _frames(self) -> None:
        cmd = [FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgra",
               "-s", f"{REGION['width']}x{REGION['height']}", "-r", str(FPS), "-i", "-",
               "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv444p",
               str(self.work / "capture.mp4")]
        enc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        frame = 0
        last = None
        with mss.mss() as sct:
            while self.running:
                due = self.t0 + frame / FPS
                wait = due - time.perf_counter()
                if wait > 0:
                    time.sleep(wait)
                if time.perf_counter() - due > 1 / FPS and last is not None:
                    enc.stdin.write(last)  # running late: repeat to keep the clock
                else:
                    last = sct.grab(REGION).bgra
                    enc.stdin.write(last)
                frame += 1
        enc.stdin.close()
        enc.wait()
        self.log["frames"] = frame

    def _mouse(self) -> None:
        while self.running:
            x, y = pyautogui.position()
            self.log["mouse"].append([round(self.now(), 4), x, y])
            time.sleep(1 / 120)

    def start(self) -> None:
        self.t0 = time.perf_counter()
        self.running = True
        if not self.dry:
            self.threads = [threading.Thread(target=self._frames), threading.Thread(target=self._mouse)]
            for th in self.threads:
                th.start()

    def stop(self) -> None:
        self.running = False
        if not self.dry:
            for th in self.threads:
                th.join()
        (self.work / "log.json").write_text(json.dumps(self.log), encoding="utf-8")

    def check(self, name: str) -> None:
        """A screenshot to check where things are (also while recording)."""
        if True:
            with mss.mss() as sct:
                img = sct.grab(REGION)
                mss.tools.to_png(img.rgb, img.size, output=str(self.work / f"check-{name}.png"))


R: Recorder
G = Guard()


def step(name):
    print(f"{time.strftime('%H:%M:%S')} {name}", flush=True)


def press(combo):
    G.keys()
    _press(combo)


# --- actions -------------------------------------------------------------

def move(x, y, dur=1.0):
    pyautogui.moveTo(x, y, duration=dur, tween=pyautogui.easeInOutQuad)


def click(x, y, dur=1.0, settle=0.7):
    move(x, y, dur)
    time.sleep(0.15)
    G.point(x, y)
    R.event("click", x=x, y=y)
    pyautogui.click()
    time.sleep(settle)


def drag(x1, y1, x2, y2, item, dur=1.6):
    move(x1, y1, 1.0)
    time.sleep(0.2)
    G.point(x1, y1)
    G.point(x2, y2)
    R.event("press", x=x1, y=y1, item=item)
    pyautogui.mouseDown()
    pyautogui.moveTo(x1 - 12, y1 + 2, duration=0.25)
    pyautogui.moveTo(x2, y2, duration=dur, tween=pyautogui.easeInOutQuad)
    time.sleep(0.35)
    pyautogui.mouseUp()
    R.event("release", x=x2, y=y2)
    time.sleep(0.9)


def write(text, interval=0.06):
    G.keys()
    R.event("type", text=text)
    type_text(text, interval)
    time.sleep(0.4)


def cam(zoom=1.0, x=960, y=505):
    """Frame the next part of the screen: zoom around (x, y)."""
    R.event("cam", zoom=zoom, x=x, y=y)


def segment(key):
    R.event("segment", key=key)


def hold(seconds):
    time.sleep(seconds)


def wait_for(path: pathlib.Path, timeout=120):
    end = time.time() + timeout
    while not path.exists() and time.time() < end:
        time.sleep(0.25)


# --- the session ---------------------------------------------------------

def reset() -> None:
    """A fresh copy of the practice model, and OpenStudio closed."""
    subprocess.run(["taskkill", "/IM", "OpenStudioApp.exe", "/F"], capture_output=True)
    time.sleep(1.5)
    if (FOLDER / "Studio-01").exists():
        shutil.rmtree(FOLDER / "Studio-01")
    root = pathlib.Path(__file__).resolve().parent.parent
    shutil.copy(root / "site-dist" / "Studio-01.osm", FOLDER / "Studio-01.osm")


def session() -> None:
    # 1. Install the measures from a terminal, found by its own title.
    step("terminal")
    marker = "Greenhouse Lab install"
    subprocess.Popen(
        ["powershell.exe", "-NoLogo", "-NoExit", "-Command",
         f"$host.ui.RawUI.WindowTitle = '{marker}'; Set-Location C:\\GreenhouseLab-Video; Clear-Host"],
        creationflags=subprocess.CREATE_NEW_CONSOLE,
    )
    term = find(title_part=marker, timeout=20)
    if not term:
        raise FocusLost("the install terminal did not open")
    G.allow(pid_of(term))
    G.window = term
    focus(term)
    time.sleep(1.0)
    move(960, 600, 0.6)
    R.start()
    cam(1.0)
    segment("intro")
    hold(3.0)
    segment("install")
    cam(1.7, 520, 160)
    hold(0.6)
    write("uv run https://greenhouselab.dev/install.py", 0.05)
    hold(0.4)
    press("enter")
    R.event("key", text="Enter")
    hold(9.0)
    R.check("install")
    hold(2.0)

    # 2. Open OpenStudio and the model. The terminal is closed by its handle.
    step("openstudio")
    user32.PostMessageW(term, 0x0010, 0, 0)  # WM_CLOSE
    G.window = None
    G.pids.clear()
    hold(0.8)
    segment("open")
    cam(1.0)
    app = subprocess.Popen([APP], cwd=str(FOLDER))
    G.allow(app.pid)
    window = find(pid=app.pid, timeout=60)
    if not window:
        raise FocusLost("OpenStudio did not open a window")
    window = find(title_part="Untitled", pid=app.pid, timeout=60)  # the main window, after the start-up screen
    if not window:
        raise FocusLost("OpenStudio's main window did not appear")
    focus(window)
    hold(2.0)
    R.check("app")
    cam(1.5, 300, 150)
    click(17, 34)
    click(50, 80, 0.7, 1.4)
    cam(1.35, 480, 300)
    R.event("blur", on=True, rect=[10, 140, 160, 480])
    click(465, 494)
    press("ctrl+a")
    write(str(FOLDER / "Studio-01.osm"), 0.03)
    press("enter")
    hold(1.5)
    click(971, 560, 0.7, 0.5)  # "Save Changes?" for the empty start-up document: Discard
    R.event("blur", on=False)
    hold(5.0)
    cam(1.0)
    R.check("opened")

    # 3. Weather.
    segment("weather")
    cam(1.6, 300, 170)
    click(21, 95)
    click(196, 97, 0.9, 1.4)
    R.event("blur", on=True, rect=[10, 140, 160, 480])
    cam(1.35, 480, 300)
    click(465, 494)
    press("ctrl+a")
    write(str(FOLDER / EPW), 0.02)
    press("enter")
    R.event("blur", on=False)
    hold(2.5)
    cam(1.7, 260, 170)
    move(160, 128, 0.9)
    hold(2.5)
    R.check("weather")

    # 4. The library.
    segment("library")
    cam(1.0)
    click(21, 598)
    hold(0.6)
    cam(1.4, 1600, 300)
    click(1713, 64)
    hold(0.5)
    drag(1677, 530, 1180, 530, None, 1.2)
    cam(1.35, 1450, 450)
    click(1199, 245)
    click(1214, 425)
    click(1214, 490)
    click(1199, 735)
    click(1214, 765)
    move(1300, 838, 0.8)
    hold(1.5)
    R.check("library")

    # 5. Performance Report.
    segment("report")
    cam(1.0)
    drag(1360, 838, 300, 318, "Greenhouse Lab - Performance Report", 1.8)
    R.check("report")

    segment("report-inputs")
    click(300, 311, 0.9, 1.4)
    cam(1.8, 1720, 500)
    click(1795, 476)
    press("ctrl+a")
    write("Sunspace")
    press("tab")
    move(1795, 700, 0.6)
    pyautogui.scroll(-1200)
    R.event("scroll", amount=-1200)
    hold(0.8)
    click(1795, 672)
    press("ctrl+a")
    write("Studio")
    press("tab")
    hold(1.0)
    R.check("report-inputs")

    # 6. Thermal Mass and Shade.
    segment("mass")
    cam(1.0)
    click(1713, 64)
    drag(1820, 458, 300, 138, "Greenhouse Lab - Thermal Mass and Shade", 1.8)
    click(300, 131, 0.9, 1.4)
    cam(1.8, 1720, 520)
    click(1795, 435)
    click(1725, 523, 0.6, 0.8)
    click(1795, 655)
    press("ctrl+a")
    write("2")
    press("tab")
    hold(1.0)
    R.check("mass")

    # 7. Summer Window.
    segment("vent")
    cam(1.0)
    click(1713, 64)
    drag(1820, 523, 300, 163, "Greenhouse Lab - Summer Window", 1.8)
    click(300, 161, 0.9, 1.4)
    cam(1.8, 1720, 560)
    click(1795, 448)
    click(1726, 505, 0.6, 1.0)
    click(1795, 674)
    press("ctrl+a")
    write("0.25")
    press("tab")
    hold(1.0)
    R.check("vent")

    # 8. Save and run.
    segment("run")
    cam(1.0)
    press("ctrl+s")
    R.event("key", text="Ctrl+S")
    hold(1.5)
    cam(1.5, 300, 150)
    click(21, 641)
    click(111, 102, 0.8, 0.3)
    wait_for(FOLDER / "Studio-01" / "run" / "finished.job")
    hold(2.0)
    cam(1.4, 400, 800)
    hold(2.5)
    R.check("run")

    # 9. Results.
    segment("results")
    cam(1.0)
    click(21, 684, 0.9, 2.5)
    cam(1.5, 300, 150)
    click(230, 99)
    click(228, 154, 0.7, 4.0)
    cam(1.15, 960, 560)
    move(800, 500, 1.0)
    hold(4.0)
    R.check("results")

    segment("chart")
    click(608, 360, 1.0, 2.5)
    cam(1.45, 860, 420)
    click(854, 270, 1.0, 1.5)  # the hottest hour
    move(600, 565, 0.9)
    hold(2.5)
    R.check("chart")
    cam(1.0)
    click(250, 600, 0.9, 0.4)  # an empty margin of the report, to give it the keyboard
    press("home")
    hold(1.5)
    cam(1.6, 1100, 200)
    click(1042, 157, 1.0, 2.5)
    cam(1.0)
    hold(3.0)
    R.check("persian")
    segment("end")
    hold(2.0)
    R.event("done")


if __name__ == "__main__":
    work = pathlib.Path(sys.argv[1])
    work.mkdir(parents=True, exist_ok=True)
    R = Recorder(work, "--dry" in sys.argv)
    reset()
    try:
        session()
    finally:
        R.stop()
    print("recorded", R.log.get("frames"), "frames")
