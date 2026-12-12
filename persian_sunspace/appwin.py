"""Open the app in its own window (Edge or Chrome app mode), create shortcuts, check for updates."""
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import webbrowser
from pathlib import Path

from . import __version__
from .appdata import data_dir

RELEASES_API = 'https://api.github.com/repos/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest'
RELEASE_URL_PREFIX = 'https://github.com/aryaaskarzadeh/'
WINDOW_ARGS = ('--no-first-run', '--window-size=1280,860')


def _registry_path(exe):
    if os.name != 'nt':
        return None
    try:
        import winreg
        for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(hive, r'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\\' + exe) as key:
                    value = winreg.QueryValue(key, None)
                    if value and Path(value).is_file():
                        return value
            except OSError:
                continue
    except ImportError:
        pass
    return None


def find_edge():
    """Microsoft Edge: App Paths registry key, then Program Files (x86) and Program Files."""
    found = _registry_path('msedge.exe')
    if found:
        return found
    candidates = []
    for var in ('ProgramFiles(x86)', 'ProgramFiles'):
        if os.environ.get(var):
            candidates.append(Path(os.environ[var]) / 'Microsoft/Edge/Application/msedge.exe')
    candidates += [Path('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')]
    for name in ('microsoft-edge', 'microsoft-edge-stable'):
        if shutil.which(name):
            candidates.append(Path(shutil.which(name)))
    return next((str(c) for c in candidates if c.is_file()), None)


def find_chrome():
    found = _registry_path('chrome.exe')
    if found:
        return found
    candidates = []
    for var in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'):
        if os.environ.get(var):
            candidates.append(Path(os.environ[var]) / 'Google/Chrome/Application/chrome.exe')
    candidates += [Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
    for name in ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'):
        if shutil.which(name):
            candidates.append(Path(shutil.which(name)))
    return next((str(c) for c in candidates if c.is_file()), None)


def find_app_browser():
    """Edge first (it ships with Windows), then Chrome or Chromium; None when neither is installed."""
    return find_edge() or find_chrome()


def window_profile():
    return data_dir() / 'window'


def open_window(url, force_browser=False):
    """Open `url` in an app-mode window. Returns the browser process, or None when the default browser was used."""
    exe = None if force_browser else find_app_browser()
    if exe:
        try:
            window_profile().mkdir(parents=True, exist_ok=True)
            return subprocess.Popen([exe, '--app=' + url, '--user-data-dir=' + str(window_profile()), *WINDOW_ARGS])  # nosec B603
        except OSError:
            pass
    webbrowser.open(url)
    return None


# --------------------------------------------------------------------------- shortcuts (Windows, per user, no admin)

SHORTCUT_SCRIPT = r'''
$ErrorActionPreference = 'Stop'
$folder = $env:GL_FOLDER
if ($folder -eq 'desktop') { $folder = [Environment]::GetFolderPath('Desktop') }
elseif ($folder -eq 'startmenu') { $folder = [Environment]::GetFolderPath('Programs') }
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$path = Join-Path $folder ($env:GL_NAME + '.lnk')
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($path)
$link.TargetPath = $env:GL_TARGET
$link.Arguments = $env:GL_ARGS
$link.WorkingDirectory = $env:GL_WORKDIR
$link.IconLocation = $env:GL_ICON
$link.Description = 'Greenhouse Lab'
$link.Save()
Write-Output $path
'''


def shortcut_target():
    """The program a shortcut should start: the bundle's exe when the launcher told us, else this Python."""
    exe = os.environ.get('GREENHOUSE_LAB_EXE')
    if exe and Path(exe).is_file():
        return exe, '', str(Path(exe).parent), exe
    python = sys.executable
    pythonw = Path(python).with_name('pythonw.exe')
    here = Path(__file__).resolve().parent
    entry = here.parent / 'app.py'
    if entry.is_file():
        return str(pythonw if pythonw.is_file() else python), '"' + str(entry) + '"', str(entry.parent), python
    return str(pythonw if pythonw.is_file() else python), '-m persian_sunspace.server', str(Path.home()), python


def create_shortcut(where, folder=None):
    """Create 'Greenhouse Lab.lnk' in the Start menu or on the desktop (or in `folder`, for tests). Returns its path."""
    if os.name != 'nt':
        raise OSError('Shortcuts are created on Windows only.')
    if where not in ('startmenu', 'desktop') and not folder:
        raise ValueError('where must be startmenu or desktop')
    target, args, workdir, icon = shortcut_target()
    env = dict(os.environ, GL_FOLDER=str(folder or where), GL_NAME='Greenhouse Lab', GL_TARGET=target, GL_ARGS=args,
               GL_WORKDIR=workdir, GL_ICON=icon + ',0')
    powershell = Path(os.environ.get('SystemRoot', 'C:/Windows')) / 'System32' / 'WindowsPowerShell' / 'v1.0' / 'powershell.exe'
    done = subprocess.run([str(powershell), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SHORTCUT_SCRIPT],  # nosec B603 B607
                          env=env, capture_output=True, text=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW, check=False)
    if done.returncode:
        raise OSError((done.stderr or done.stdout or 'PowerShell failed').strip()[:300])
    return done.stdout.strip().splitlines()[-1]


# --------------------------------------------------------------------------- update check

def version_tuple(text):
    parts = []
    for piece in str(text).lstrip('vV').split('-')[0].split('.'):
        parts.append(int(piece) if piece.isdigit() else 0)
    return tuple(parts)


def check_for_updates(fetch=None):
    """One GET to the GitHub releases API. Called only when the user clicks the button."""
    if fetch is None:
        request = urllib.request.Request(RELEASES_API, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'GreenhouseLab-update-check'})
        with urllib.request.urlopen(request, timeout=10) as response:  # nosec B310 - fixed https URL
            data = json.load(response)
    else:
        data = fetch()
    latest = str(data.get('tag_name', ''))[:40]
    url = str(data.get('html_url', ''))
    if not url.startswith(RELEASE_URL_PREFIX):
        url = ''  # only a link into this project's GitHub is ever shown
    return {'current': __version__, 'latest': latest, 'url': url,
            'newer': bool(latest) and version_tuple(latest) > version_tuple(__version__)}
