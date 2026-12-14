"""Window focus and a guard for synthetic input (Windows).

Every key and click in record_app.py goes through `Guard`: before it acts,
it checks that the foreground window, or the window under the pointer,
belongs to a process the session is allowed to drive (OpenStudio, or the
install terminal). Otherwise it raises `FocusLost` and the run stops, so
keystrokes can never land in another program.
"""

import ctypes
import time
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.WindowFromPoint.argtypes = [wintypes.POINT]
user32.WindowFromPoint.restype = wintypes.HWND
user32.GetAncestor.restype = wintypes.HWND
user32.GetForegroundWindow.restype = wintypes.HWND
EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
GA_ROOT = 2
SW_MAXIMIZE = 3


class FocusLost(RuntimeError):
    pass


def pid_of(hwnd) -> int:
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def title_of(hwnd) -> str:
    buf = ctypes.create_unicode_buffer(512)
    user32.GetWindowTextW(hwnd, buf, 512)
    return buf.value


def windows() -> list:
    found = []

    def cb(hwnd, _):
        if user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True

    user32.EnumWindows(EnumWindowsProc(cb), 0)
    return found


def find(title_part: str = None, pid: int = None, timeout: float = 20.0):
    """The first visible top-level window owned by `pid` (if given) whose title contains `title_part` (if given)."""
    end = time.time() + timeout
    while time.time() < end:
        for hwnd in windows():
            title = title_of(hwnd)
            if not title or (pid and pid_of(hwnd) != pid) or (title_part and title_part not in title):
                continue
            return hwnd
        time.sleep(0.3)
    return None


def focus(hwnd, maximize: bool = True) -> None:
    """Bring a window to the front (and maximize it), and confirm it got focus."""
    if maximize:
        user32.ShowWindow(hwnd, SW_MAXIMIZE)
    for _ in range(10):
        # Tapping Alt lets this process change the foreground window.
        user32.keybd_event(0x12, 0, 0, 0)
        user32.keybd_event(0x12, 0, 2, 0)
        user32.SetForegroundWindow(hwnd)
        user32.BringWindowToTop(hwnd)
        time.sleep(0.4)
        if user32.GetForegroundWindow() == hwnd:
            return
    raise FocusLost(f"could not focus {title_of(hwnd)!r}")


class Guard:
    """Allows input only into windows of the allowed processes."""

    def __init__(self):
        self.pids = set()
        self.window = None  # when set, keys go only to this exact window

    def allow(self, pid: int) -> None:
        self.pids.add(pid)

    def keys(self) -> None:
        hwnd = user32.GetForegroundWindow()
        if self.window is not None and hwnd != self.window:
            raise FocusLost(f"keys refused: foreground is {title_of(hwnd)!r}")
        if pid_of(hwnd) not in self.pids:
            raise FocusLost(f"keys refused: foreground is {title_of(hwnd)!r}")

    def point(self, x: int, y: int) -> None:
        hwnd = user32.GetAncestor(user32.WindowFromPoint(wintypes.POINT(x, y)), GA_ROOT)
        if pid_of(hwnd) not in self.pids:
            raise FocusLost(f"click refused at {x},{y}: window is {title_of(hwnd)!r}")
