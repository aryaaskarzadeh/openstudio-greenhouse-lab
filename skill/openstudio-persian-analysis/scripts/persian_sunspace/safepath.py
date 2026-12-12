"""One place that turns a path a user typed into a local path, and refuses network shares.

A UNC path (\\\\server\\share) would make Windows contact another machine, so every path from the browser goes
through `local_path`. The check is done on the cleaned text (spaces, quotes and mixed slashes removed) and again
on the resolved path, and a mapped network drive is refused too.
"""
import os
from pathlib import Path

from .data import UserError

REMOTE = UserError('Network paths are not accepted; use a local file or folder.', 'مسیر شبکه پذیرفته نمی‌شود؛ فایل یا پوشهٔ محلی انتخاب کنید.')


def clean(raw):
    """The text without surrounding whitespace and quotes. Control characters are refused."""
    if not isinstance(raw, str) or not raw.strip():
        raise UserError('Choose a file or folder.', 'یک فایل یا پوشه انتخاب کنید.')
    text = raw
    while True:
        stripped = text.strip().strip('"\'').strip()
        if stripped == text:
            break
        text = stripped
    if not text or any(ord(c) < 32 for c in text):
        raise UserError('That path is not valid.', 'این مسیر معتبر نیست.')
    return text


def looks_remote(text):
    """True for \\\\server\\share in any slash mix, and for \\\\?\\ and \\\\.\\ device paths. Only meaningful on Windows."""
    if os.name != 'nt':
        return False
    unified = text.replace('/', '\\')
    drive = os.path.splitdrive(os.path.normpath(text))[0]
    return unified.startswith('\\\\') or drive.startswith('\\\\') or Path(text).drive.startswith('\\\\')


def drive_is_remote(path):
    """True for a mapped network drive (GetDriveTypeW == DRIVE_REMOTE)."""
    if os.name != 'nt':
        return False
    drive = os.path.splitdrive(str(path))[0]
    if not drive:
        return False
    import ctypes
    return ctypes.windll.kernel32.GetDriveTypeW(drive + '\\') == 4


def local_path(raw, strict=True):
    """The resolved local Path for what the user typed. Raises UserError for a network path or a missing one."""
    text = clean(raw)
    if looks_remote(text):
        raise REMOTE
    try:
        path = Path(text).expanduser().resolve(strict=strict)
    except (OSError, RuntimeError) as e:
        raise UserError('That path was not found.', 'این مسیر پیدا نشد.') from e
    if looks_remote(str(path)) or drive_is_remote(path):
        raise REMOTE
    return path


def is_local(path):
    """Boolean form for places that must not raise (a path read from settings)."""
    try:
        text = str(path)
        return not looks_remote(text) and not drive_is_remote(Path(text).resolve())
    except (OSError, ValueError, RuntimeError):
        return False
