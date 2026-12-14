"""Keyboard input by Unicode and virtual-key codes (Windows).

Independent of the keyboard layout, so typing works with a Persian layout
active: `type_text` sends each character as a Unicode key event, and `press`
sends shortcuts such as "ctrl+s" by virtual-key code.
"""

import ctypes
import time
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
INPUT_KEYBOARD = 1
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
ULONG_PTR = ctypes.c_size_t


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD), ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]


class _U(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT)]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", wintypes.DWORD), ("u", _U)]


VK = {"ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B, "enter": 0x0D, "tab": 0x09, "esc": 0x1B,
      "down": 0x28, "up": 0x26, "left": 0x25, "right": 0x27, "home": 0x24, "end": 0x23,
      "backspace": 0x08, "delete": 0x2E, "space": 0x20, "f4": 0x73}


def _send(vk: int, scan: int, flags: int) -> None:
    inp = INPUT(type=INPUT_KEYBOARD, ki=KEYBDINPUT(vk, scan, flags, 0, 0))
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(INPUT))


def type_text(text: str, interval: float = 0.05) -> None:
    for ch in text:
        _send(0, ord(ch), KEYEVENTF_UNICODE)
        _send(0, ord(ch), KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)
        time.sleep(interval)


def press(combo: str) -> None:
    keys = [VK[k] if k in VK else ord(k.upper()) for k in combo.split("+")]
    for k in keys:
        _send(k, 0, 0)
        time.sleep(0.02)
    for k in reversed(keys):
        _send(k, 0, KEYEVENTF_KEYUP)
        time.sleep(0.02)
