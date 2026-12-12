"""Per-user application data: settings and recent projects. Only paths and names are stored."""
import json
import os
import tempfile
import time
from pathlib import Path

MAX_RECENT = 12
LANGUAGES = ('en', 'fa')
THEMES = ('light', 'dark', 'system')
DEFAULTS = {'cli_path': '', 'results_dir': '', 'language': '', 'theme': 'system'}


def data_dir():
    """%LOCALAPPDATA%/GreenhouseLab on Windows, ~/.greenhouse-lab elsewhere (GREENHOUSE_LAB_HOME overrides)."""
    override = os.environ.get('GREENHOUSE_LAB_HOME')
    if override:
        return Path(override)
    if os.name == 'nt' and os.environ.get('LOCALAPPDATA'):
        return Path(os.environ['LOCALAPPDATA']) / 'GreenhouseLab'
    return Path.home() / '.greenhouse-lab'


def _read(name, default):
    try:
        with open(data_dir() / name, encoding='utf-8') as f:
            value = json.load(f)
        return value if isinstance(value, type(default)) else default
    except (OSError, ValueError):
        return default


def _write(name, value):
    folder = data_dir()
    folder.mkdir(parents=True, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=folder, suffix='.tmp')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as f:
            json.dump(value, f, ensure_ascii=False, indent=2)
        os.replace(temp, folder / name)
    except BaseException:
        try:
            os.unlink(temp)
        except OSError:
            pass
        raise


def load_settings():
    stored = _read('settings.json', {})
    return {key: (stored[key] if isinstance(stored.get(key), str) else default) for key, default in DEFAULTS.items()}


def save_settings(update):
    """Validate and store the settings keys in `update`; returns the full settings."""
    if not isinstance(update, dict):
        raise ValueError('settings must be an object')
    settings = load_settings()
    for key, value in update.items():
        if key not in DEFAULTS:
            continue
        if not isinstance(value, str) or len(value) > 1024 or '\x00' in value:
            raise ValueError('invalid value for ' + key)
        value = value.strip()
        if key == 'language' and value not in LANGUAGES + ('',):
            raise ValueError('language must be en or fa')
        if key == 'theme' and value not in THEMES:
            raise ValueError('theme must be light, dark or system')
        settings[key] = value
    _write('settings.json', settings)
    return settings


def load_recent():
    items = _read('recent.json', [])
    clean = []
    for item in items:
        if isinstance(item, dict) and isinstance(item.get('path'), str) and isinstance(item.get('name'), str):
            clean.append({'path': item['path'], 'name': item['name'],
                          'kind': item['kind'] if item.get('kind') in ('results', 'study') else 'results',
                          'time': item['time'] if isinstance(item.get('time'), (int, float)) else 0,
                          'weather': item['weather'] if isinstance(item.get('weather'), str) else ''})
    return clean[:MAX_RECENT]


def add_recent(path, name, kind='results', weather=''):
    path = str(path)
    items = [i for i in load_recent() if (i['path'], i['kind']) != (path, kind)]
    items.insert(0, {'path': path, 'name': name, 'kind': kind, 'time': int(time.time()), 'weather': str(weather or '')})
    items = items[:MAX_RECENT]
    _write('recent.json', items)
    return items


def remove_recent(path):
    items = [i for i in load_recent() if i['path'] != path]
    _write('recent.json', items)
    return items


def clear_recent():
    _write('recent.json', [])
    return []
