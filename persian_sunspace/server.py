"""Local app server. 127.0.0.1 only, no external service, no third-party Python dependency.

Security model (see SECURITY.md):
  * a random session token per run; the first page load uses a one-time ?t= URL that sets an HttpOnly,
    SameSite=Strict cookie; every request after that must carry the cookie (or the X-GL-Token header);
  * the Host and Origin headers must be this server's own address;
  * upload sizes are limited per kind of file; user-given paths are opened read-only and copied into the
    results folder; outputs are written only under the results folder.
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import sys
import tempfile
import threading
import time
import zipfile
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import __version__, appdata, appwin, safepath, study
from .data import InputError, UserError, load
from .model import cli_version, detected_installs, find_cli, inspect_model, run_scenarios, usable_cli, validate_request, version_from_path
from .study import Job

ROOT = Path(__file__).parent.resolve()
LIMITS = {'/api/outputs': 250 * 1024 * 1024, '/api/model': study.MAX_OSM_BYTES, '/api/weather': study.MAX_EPW_BYTES}
JSON_LIMIT = 65536
NONCE_SECONDS = 60
MAX_CONNECTIONS = 32
DRAIN_LIMIT = 64 * 1024  # bytes read from a refused request so the 403 arrives intact
SOCKET_TIMEOUT = 30
RESULT_SUFFIXES = {'.sql', '.csv'}
STATIC = {'/locale.js': 'locale.js', '/app.js': 'app.js', '/shell.js': 'shell.js', '/style.css': 'style.css'}
MIME = {'html': 'text/html', 'js': 'text/javascript', 'css': 'text/css'}
APP_CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; "
           "object-src 'none'; base-uri 'none'; form-action 'none'")
REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; sandbox allow-scripts allow-modals"


def export_html(data):
    html = (ROOT / 'web/index.html').read_text(encoding='utf-8')
    html = html.replace('<link rel="stylesheet" href="/style.css">', '<style>' + (ROOT / 'web/style.css').read_text(encoding='utf-8') + '</style>')
    html = html.replace('<script src="/locale.js"></script>', '<script>' + (ROOT / 'web/locale.js').read_text(encoding='utf-8') + '</script>')
    html = html.replace('<script src="/shell.js"></script>', '')
    payload = json.dumps(data, ensure_ascii=False).replace('<', '\\u003c')
    return html.replace('<script src="/app.js"></script>', '<script>window.EMBEDDED_DATA=' + payload + ';</script><script>' + (ROOT / 'web/app.js').read_text(encoding='utf-8') + '</script>')


def valid_name(name):
    return Path(unquote(name or 'input')).name[:200] or 'input'


class State:
    def __init__(self, folder, token=None):
        self.folder = Path(folder).resolve()
        self.folder.mkdir(parents=True, exist_ok=True)
        self.token = token or secrets.token_urlsafe(32)
        self.files = {}          # upload id -> stored copy
        self.inspections = {}    # model id -> zones found by OpenStudio
        self.jobs = {}           # job id -> Job
        self.studies = {}        # study id -> {'dir', 'name'}
        self.data = None
        self.lock = threading.Lock()
        self._cli = (0, None)
        self._installs = (0, [])
        self.nonces = {}

    def new_nonce(self):
        """A single-use value for the first page load of a window; it is valid for 60 s and is not the session secret."""
        now = time.time()
        with self.lock:
            self.nonces = {n: t for n, t in self.nonces.items() if t > now}
            if len(self.nonces) >= 16:
                self.nonces.pop(min(self.nonces, key=self.nonces.get))
            nonce = secrets.token_urlsafe(24)
            self.nonces[nonce] = now + NONCE_SECONDS
            return nonce

    def use_nonce(self, nonce):
        with self.lock:
            expires = self.nonces.pop(nonce, None)
        return expires is not None and expires >= time.time()

    def installs(self):
        when, found = self._installs
        if time.time() - when > 30:
            found = detected_installs()
            self._installs = (time.time(), found)
        return found

    def cli(self):
        """The OpenStudio CLI to use, looked up at most every 30 s."""
        when, path = self._cli
        if time.time() - when > 30:
            path = find_cli(appdata.load_settings().get('cli_path') or None)
            self._cli = (time.time(), path)
        return path

    def forget_cli(self):
        self._cli = (0, None)
        self._installs = (0, [])

    def busy(self):
        return any(j.status == 'running' for j in self.jobs.values())


class Handler(BaseHTTPRequestHandler):
    server_version = 'GreenhouseLab/' + __version__
    protocol_version = 'HTTP/1.0'
    timeout = SOCKET_TIMEOUT  # a client that stops sending is dropped, so unauthenticated slow connections cannot pile up

    def log_message(self, *args):
        pass

    # ------------------------------------------------------------- plumbing
    def send(self, value, status=200, content_type='application/json; charset=utf-8', attachment=None, frame='DENY', csp=None, headers=()):
        body = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', frame)
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cache-Control', 'no-store')
        if csp:
            self.send_header('Content-Security-Policy', csp)
        if attachment:
            self.send_header('Content-Disposition', 'attachment; filename="' + attachment + '"')
        for key, val in headers:
            self.send_header(key, val)
        self.end_headers()
        self.wfile.write(body)

    def address(self):
        return '127.0.0.1:' + str(self.server.server_address[1])

    def local(self):
        """Host must be this server and Origin, when sent, must be the same origin (blocks DNS rebinding and CSRF)."""
        expected = self.address()
        return self.headers.get('Host') == expected and self.headers.get('Origin', 'http://' + expected) == 'http://' + expected

    def cookie_name(self):
        return 'gl_session_' + str(self.server.server_address[1])

    def authed(self):
        token = self.server.state.token
        given = self.headers.get('X-GL-Token')
        if not given:
            jar = SimpleCookie()
            try:
                jar.load(self.headers.get('Cookie', ''))
            except Exception:
                return False
            morsel = jar.get(self.cookie_name())
            given = morsel.value if morsel else ''
        return bool(given) and secrets.compare_digest(given.encode(), token.encode())

    def fail(self, error, status=400):
        body = {'error': str(error)}
        if isinstance(error, UserError):
            body['error_fa'] = error.fa
        self.send(body, status)

    # ------------------------------------------------------------- GET
    def do_GET(self):
        if not self.local():
            return self.send({'error': 'Local access only'}, 403)
        url = urlparse(self.path)
        path, query = url.path, parse_qs(url.query)
        state = self.server.state
        if path == '/' and 'n' in query:
            if state.use_nonce(query['n'][0]):
                cookie = f'{self.cookie_name()}={state.token}; HttpOnly; SameSite=Strict; Path=/'
                return self.send(b'', 303, 'text/plain', headers=[('Location', '/'), ('Set-Cookie', cookie)])
            return self.send({'error': 'Invalid session'}, 403)
        if not self.authed():
            if path == '/':
                page = b'<!doctype html><meta charset="utf-8"><title>Greenhouse Lab</title><p>This session is not open. Start Greenhouse Lab again.</p>'
                return self.send(page, 403, 'text/html; charset=utf-8')
            return self.send({'error': 'Session required'}, 403)
        try:
            return self.route_get(path, query, state)
        except (InputError, ValueError, KeyError, OSError) as e:
            self.fail(e)
        except Exception:
            self.send({'error': 'Processing error; check the application log.'}, 500)

    def route_get(self, path, query, state):
        if path == '/':
            return self.send((ROOT / 'web/index.html').read_bytes(), content_type='text/html; charset=utf-8', csp=APP_CSP)
        if path in STATIC:
            file = ROOT / 'web' / STATIC[path]
            return self.send(file.read_bytes(), content_type=MIME[file.suffix[1:]] + '; charset=utf-8')
        if path == '/api/status':
            return self.send(self.status(state))
        if path == '/api/settings':
            return self.send(self.settings_payload(state))
        if path == '/api/recommended':
            rec = study.recommended()
            return self.send({'settings': rec['settings'], 'parts': rec['parts'], 'objective': rec['objective'], 'tutorial': study.TUTORIAL})
        if path == '/api/recent':
            return self.send({'recent': appdata.load_recent()})
        if path == '/api/templates':
            return self.send({'templates': templates_list()})
        if path == '/api/update-check':
            try:
                return self.send(appwin.check_for_updates())
            except (OSError, ValueError) as e:
                raise UserError('Could not reach GitHub: ' + str(e)[:200], 'اتصال به GitHub ممکن نشد.') from e
        if path == '/api/report' and state.data is not None:
            return self.send(export_html(state.data).encode(), content_type='text/html; charset=utf-8', attachment='OpenStudio_Temperature_Report.html')
        if path.startswith('/api/job/'):
            job = state.jobs.get(path.rsplit('/', 1)[1])
            if not job:
                return self.send({'error': 'Job not found'}, 404)
            return self.send(job.public(query.get('since', ['0'])[0]))
        if path.startswith('/api/archive/'):
            id = path.rsplit('/', 1)[1]
            job = state.jobs.get(id)
            archive = state.folder / id / 'scenarios.zip'
            if not job or job.status != 'complete' or not archive.is_file():
                return self.send({'error': 'Not ready'}, 404)
            return self.send(archive.read_bytes(), content_type='application/zip', attachment='OpenStudio_Scenarios.zip')
        if path.startswith('/api/result/'):
            parts = path.split('/')
            if len(parts) != 5:
                return self.send({'error': 'Result not found'}, 404)
            id, case = parts[3:]
            job = state.jobs.get(id)
            ok = job and job.result and case in {r['id'] for r in job.result.get('results', []) if r['status'] == 'success'}
            if not ok:
                return self.send({'error': 'Result not found'}, 404)
            state.data = load(state.folder / id / case / 'run/eplusout.sql')
            return self.send(state.data)
        if path.startswith('/api/study/'):
            return self.route_study_get(path.split('/')[3:], query, state)
        return self.send({'error': 'Not found'}, 404)

    def route_study_get(self, parts, query, state):
        if len(parts) != 2 or parts[0] not in state.studies:
            return self.send({'error': 'Study not found'}, 404)
        folder, name = state.studies[parts[0]]['dir'], state.studies[parts[0]]['name']
        if parts[1] == 'report':
            which = query.get('which', ['performance'])[0]
            if which == 'doctor':
                found = study.doctor_findings(folder)
                file = Path(found['report']) if found else None
            else:
                file = study.find_report(folder)
            if not file or not file.is_file():
                return self.send({'error': 'Report not found'}, 404)
            return self.send(file.read_bytes(), content_type='text/html; charset=utf-8', frame='SAMEORIGIN', csp=REPORT_CSP)
        if parts[1] == 'data':
            sql = folder / 'run' / 'eplusout.sql'
            if not sql.is_file():
                raise UserError('This study has no results database.', 'این مطالعه پایگاه نتایج ندارد.')
            state.data = load(sql)
            state.data['source'] = name
            return self.send(state.data)
        return self.send({'error': 'Not found'}, 404)

    def status(self, state):
        cli = state.cli()
        installs = state.installs() if cli else []
        found = next((i for i in installs if i['cli'] == cli), None)
        energyplus = found['energyplus'] if found else None
        # A program is run (--version) only when the user chose it: the Settings path or OPENSTUDIO_CLI. One that was merely
        # found shows the version read from its install folder.
        chosen = {usable_cli(c) for c in (appdata.load_settings().get('cli_path'), os.environ.get('OPENSTUDIO_CLI')) if c}
        version = (cli_version(cli) if cli in chosen else ((found and found['version']) or version_from_path(cli))) if cli else ''
        return {'openstudio': bool(cli), 'cli': cli or '', 'version': version, 'version_checked': bool(cli) and cli in chosen, 'energyplus': energyplus or '',
                'app_version': __version__, 'recommended': True, 'templates': bool(study.templates_catalog()),
                'platform': sys.platform, 'results_dir': str(state.folder), 'has_exe': bool(os.environ.get('GREENHOUSE_LAB_EXE')),
                'busy': state.busy()}

    def settings_payload(self, state):
        return {'settings': appdata.load_settings(), 'effective': {'cli': state.cli() or '', 'results_dir': str(state.folder)},
                'installs': detected_installs(), 'shortcuts': os.name == 'nt'}

    # ------------------------------------------------------------- POST
    def refuse_post(self, message):
        """Refuse before reading the request: drain a small body first, so Windows does not turn the
        403 into a connection reset, and close the connection instead of keeping it alive."""
        self.close_connection = True
        try:
            length = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            length = 0
        if 0 < length <= DRAIN_LIMIT and 'Transfer-Encoding' not in self.headers:
            try:
                self.rfile.read(length)
            except OSError:
                pass
        return self.send({'error': message}, 403, headers=(('Connection', 'close'),))

    def do_POST(self):
        if not self.local():
            return self.refuse_post('Local access only')
        if not self.authed():
            return self.refuse_post('Session required')
        state = self.server.state
        path = urlparse(self.path).path
        try:
            if 'Transfer-Encoding' in self.headers:
                return self.send({'error': 'Chunked uploads are not accepted'}, 411)
            length = int(self.headers.get('Content-Length', '0'))
            limit = LIMITS.get(path, JSON_LIMIT)
            if not 0 <= length <= limit or (path in LIMITS and length == 0):
                raise UserError(f'The file must be between 1 byte and {limit // (1024 * 1024) or 1} MB.', f'حجم فایل باید بین ۱ بایت و {limit // (1024 * 1024) or 1} مگابایت باشد.')
            if path in LIMITS:
                return self.upload(path, length, state)
            body = self.rfile.read(length) if length else b''
            return self.route_post(path, body, state)
        except UserError as e:
            self.fail(e)
        except (InputError, ValueError, KeyError, TypeError) as e:
            self.fail(e)
        except OSError as e:
            self.fail(UserError('File problem: ' + str(e)[:200], 'مشکل فایل: ' + str(e)[:200]))
        except Exception:
            self.send({'error': 'Processing error; check the application log.'}, 500)

    def json_body(self, body):
        data = json.loads(body or b'{}')
        if not isinstance(data, dict):
            raise InputError('The request must be a JSON object.')
        return data

    def new_folder(self, state):
        id = secrets.token_hex(12)
        folder = state.folder / id
        folder.mkdir()
        return id, folder

    def upload(self, path, length, state):
        name = valid_name(self.headers.get('X-Filename'))
        suffix = Path(name).suffix.lower()
        allowed = {'/api/outputs': RESULT_SUFFIXES, '/api/model': {'.osm'}, '/api/weather': {'.epw'}}[path]
        if suffix not in allowed:
            raise InputError('نوع فایل برای این بخش مناسب نیست.')
        id, folder = self.new_folder(state)
        file = folder / ('input' + suffix)
        remaining = length
        try:
            with open(file, 'wb') as out:
                while remaining:
                    chunk = self.rfile.read(min(1 << 20, remaining))
                    if not chunk:
                        raise InputError('The upload ended early.')
                    out.write(chunk)
                    remaining -= len(chunk)
            return self.send(self.register(path, id, file, name, folder, state))
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise

    def register(self, path, id, file, name, folder, state, recent=True):
        """Handle a stored copy of a results, model or weather file."""
        if path == '/api/outputs':
            state.data = load(file)
            state.data['source'] = name
            state.files[id] = file
            if recent:
                appdata.add_recent(file, name, 'results')
            return state.data
        if path == '/api/model':
            info = inspect_model(file, folder, state.cli())
            state.files[id] = file
            state.inspections[id] = [z['name'] for z in info.get('zones', [])]
            return {'id': id, 'name': name, **info}
        with open(file, 'rb') as f:
            head = f.read(16)
        if head.removeprefix(b'\xef\xbb\xbf')[:9] != b'LOCATION,':
            raise InputError('فایل EPW معتبر نیست.')
        state.files[id] = file
        return {'id': id, 'name': name}

    def open_path(self, config, state):
        """Open a file the user named by path, read-only: copy it into the results folder, then treat it like an upload."""
        kind, raw = config.get('kind'), config.get('path')
        if kind == 'study':
            return self.open_study(raw, state)
        route = {'results': '/api/outputs', 'model': '/api/model', 'weather': '/api/weather'}.get(kind)
        if not route or not isinstance(raw, str) or not raw.strip() or '\x00' in raw:
            raise UserError('Choose a file to open.', 'یک فایل برای باز کردن انتخاب کنید.')
        source = local_file(raw)
        allowed = {'/api/outputs': RESULT_SUFFIXES, '/api/model': {'.osm'}, '/api/weather': {'.epw'}}[route]
        if source.suffix.lower() not in allowed:
            raise InputError('نوع فایل برای این بخش مناسب نیست.')
        if source.stat().st_size > LIMITS[route]:
            raise UserError('That file is larger than the limit for this kind of file.', 'حجم این فایل از حد مجاز بیشتر است.')
        id, folder = self.new_folder(state)
        file = folder / ('input' + source.suffix.lower())
        try:
            with open(source, 'rb') as src, open(file, 'wb') as dst:
                shutil.copyfileobj(src, dst)
            result = self.register(route, id, file, source.name, folder, state, recent=False)
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        if route == '/api/outputs':
            appdata.add_recent(source, source.name, 'results')
        return result

    def open_study(self, raw, state):
        if not isinstance(raw, str) or '\x00' in raw:
            raise UserError('Choose a study folder.', 'پوشهٔ مطالعه را انتخاب کنید.')
        folder = safepath.local_path(raw)
        marker = folder / 'study.json'
        if not folder.is_dir() or not marker.is_file():
            raise UserError('That folder is not a Greenhouse Lab study.', 'این پوشه مطالعهٔ Greenhouse Lab نیست.')
        name = str(json.loads(marker.read_text(encoding='utf-8')).get('name', folder.name))[:200]
        id = secrets.token_hex(12)
        state.studies[id] = {'dir': folder, 'name': name}
        appdata.add_recent(folder, name, 'study')
        return {'id': id, 'name': name, 'report': study.find_report(folder) is not None, 'sql': (folder / 'run/eplusout.sql').is_file()}

    def start_job(self, state, job, target):
        with state.lock:
            if state.busy():
                raise UserError('Another task is running; wait for it to finish.', 'کار دیگری در حال اجراست؛ تا پایان آن صبر کنید.')
            state.jobs[job.id] = job

        def work():
            try:
                target()
            except InputError as e:
                job.update(status='failed', message=str(e), message_fa=getattr(e, 'fa', str(e)))
            except Exception as e:
                job.update(status='failed', message='The task stopped unexpectedly: ' + type(e).__name__, message_fa='کار ناگهان متوقف شد.')
        threading.Thread(target=work, daemon=True).start()
        return self.send({'id': job.id}, 202)

    def route_post(self, path, body, state):
        if path == '/api/shutdown':
            config = self.json_body(body)
            if state.busy():
                if not config.get('force'):
                    raise UserError('Wait for the running task to finish before closing.', 'برای بستن ابزار تا پایان کار در حال اجرا صبر کنید.')
                for job in state.jobs.values():
                    job.cancel()
            self.send({'status': 'closed'})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if path == '/api/session-link':
            return self.send({'url': f'http://{self.address()}/?n={state.new_nonce()}'})
        if path == '/api/open-path':
            return self.send(self.open_path(self.json_body(body), state))
        if path == '/api/settings':
            config = self.json_body(body)
            if config.get('cli_path') and not usable_cli(config['cli_path']):
                raise UserError('That is not an OpenStudio command-line program (openstudio.exe).', 'این فایل برنامهٔ خط فرمان OpenStudio (openstudio.exe) نیست.')
            folder = config.get('results_dir')
            if folder:
                target = safepath.local_path(folder, strict=False)
                target.mkdir(parents=True, exist_ok=True)
                state.folder = safepath.local_path(str(target))
            elif 'results_dir' in config:
                state.folder = Path(os.environ.get('GREENHOUSE_LAB_RESULTS') or Path.home() / 'OpenStudio-Greenhouse-Lab-Results').resolve()
                state.folder.mkdir(parents=True, exist_ok=True)
            appdata.save_settings(config)
            state.forget_cli()
            return self.send(self.settings_payload(state))
        if path == '/api/recent/remove':
            return self.send({'recent': appdata.remove_recent(str(self.json_body(body).get('path', '')))})
        if path == '/api/recent/clear':
            return self.send({'recent': appdata.clear_recent()})
        if path == '/api/template/open':
            return self.send(self.open_template(self.json_body(body), state))
        if path == '/api/shortcuts':
            where = self.json_body(body).get('where')
            if where not in ('startmenu', 'desktop'):
                raise InputError('where must be startmenu or desktop')
            try:
                return self.send({'path': appwin.create_shortcut(where)})
            except OSError as e:
                raise UserError('Could not create the shortcut: ' + str(e)[:200], 'ساخت میان‌بر ممکن نشد.') from e
        if path.startswith('/api/job/') and path.endswith('/cancel'):
            job = state.jobs.get(path.split('/')[3])
            if not job:
                return self.send({'error': 'Job not found'}, 404)
            job.cancel()
            return self.send({'status': 'cancelling'})
        if path == '/api/study/check':
            return self.study_check(self.json_body(body), state)
        if path == '/api/study/run':
            return self.study_run(self.json_body(body), state)
        if path == '/api/run':
            return self.compare_run(body, state)
        return self.send({'error': 'Not found'}, 404)

    def inputs(self, config, state):
        model = state.files.get(config.get('model_id')) if isinstance(config.get('model_id'), str) else None
        weather = state.files.get(config.get('weather_id')) if isinstance(config.get('weather_id'), str) else None
        if model is None or weather is None or model.suffix != '.osm' or weather.suffix != '.epw':
            raise UserError('Choose a model and a weather file first.', 'ابتدا مدل و فایل آب‌وهوا را انتخاب کنید.')
        return model, weather

    def study_check(self, config, state):
        model, weather = self.inputs(config, state)
        cli = state.cli()
        language = 'fa' if config.get('language') == 'fa' else 'en'
        zone = config.get('zone') if isinstance(config.get('zone'), str) else ''
        job = Job('check')
        folder = state.folder / ('check-' + job.id[:12])
        folder.mkdir(parents=True, exist_ok=True)
        state.studies[job.id] = {'dir': folder, 'name': 'check'}
        return self.start_job(state, job, lambda: study.run_doctor(job, cli, folder, model, weather, zone, language))

    def study_run(self, config, state):
        model, weather = self.inputs(config, state)
        cli = state.cli()
        if not cli:
            raise UserError('OpenStudio was not found. Set its path in Settings.', 'OpenStudio پیدا نشد. مسیر آن را در تنظیمات بگذارید.')
        zones = state.inspections.get(config['model_id'], [])
        settings, parts, report = study.study_request(config, zones)
        steps = study.build_steps(parts, settings, report)
        name = str(config.get('name') or model.parent.name)[:120]
        job = Job('study')
        folder = state.folder / ('study-' + job.id[:12])
        folder.mkdir(parents=True)
        shutil.copyfile(model, folder / 'model.osm')
        shutil.copyfile(weather, folder / 'weather.epw')
        state.studies[job.id] = {'dir': folder, 'name': name}

        def work():
            study.run_study(job, cli, folder, folder / 'model.osm', folder / 'weather.epw', steps, name,
                            on_success=lambda: appdata.add_recent(folder, name, 'study'))
        return self.start_job(state, job, work)

    def compare_run(self, body, state):
        config = json.loads(body)
        if not isinstance(config, dict) or not all(isinstance(config.get(key), str) for key in ('model_id', 'weather_id')):
            raise InputError('شناسهٔ مدل و آب‌وهوا معتبر نیست.')
        model, weather = self.inputs(config, state)
        config.pop('model_id')
        config.pop('weather_id')
        validate_request(config)
        cli = state.cli()
        job = Job('compare')
        job.update(message='آماده‌سازی سناریوها')

        def work():
            d = state.folder / job.id
            d.mkdir(exist_ok=True)
            report = run_scenarios(model, weather, config, d, lambda msg: job.update(message=msg), cli, job)
            shutil.copy2(weather, d / 'weather.epw')
            with zipfile.ZipFile(d / 'scenarios.zip', 'w', zipfile.ZIP_DEFLATED) as z:
                for p in d.rglob('*'):
                    if p.is_file() and p.suffix in {'.osm', '.idf', '.sql', '.json', '.epw', '.err', '.end', '.log'}:
                        z.write(p, p.relative_to(d))
            job.update(status='complete', result=report)
        return self.start_job(state, job, work)

    def open_template(self, config, state):
        """Copy a template (its OSM, workflow.osw folder, README and preview) into a new project folder under
        the results folder and load its model as the study's model. The template itself is never modified."""
        found = next((t for t in templates_list(full=True) if t['id'] == config.get('id')), None)
        if not found:
            raise UserError('That template was not found.', 'این الگو پیدا نشد.')
        project = state.folder / ('project-' + found['slug'] + '-' + secrets.token_hex(4))
        shutil.copytree(found['dir'], project, symlinks=False, ignore=shutil.ignore_patterns('*.epw', '*.sql', '*.idf'))
        id, folder = self.new_folder(state)
        file = folder / 'input.osm'
        shutil.copyfile(project / found['osm_path'].name, file)
        model = self.register('/api/model', id, file, found['osm_path'].name, folder, state)
        weather = ''
        try:
            weather = str(json.loads((project / found['slug'] / 'workflow.osw').read_text(encoding='utf-8')).get('weather_file', ''))[:200]
        except (OSError, ValueError):
            pass
        return {'name': found['name'], 'project': str(project), 'model': model, 'weather_name': weather}


def local_file(raw):
    """A path the user typed: an existing local regular file (no network shares), resolved but never modified."""
    path = safepath.local_path(raw)
    if not path.is_file():
        raise UserError('That path is not a file.', 'این مسیر فایل نیست.')
    return path


def templates_list(full=False):
    """Templates of templates/catalog.json (schema 1): id, slug, name/summary in English and Persian, climate, form.
    The model must lie inside the template's folder and match the SHA-256 the catalog pins."""
    catalog = study.templates_catalog()
    if not catalog:
        return []
    try:
        entries = json.loads(catalog.read_text(encoding='utf-8')).get('templates', [])
    except (OSError, ValueError):
        return []
    base = catalog.parent.resolve()
    out = []
    for entry in entries if isinstance(entries, list) else []:
        try:
            slug, osm, pinned = entry['slug'], entry['osm'], entry['osm_sha256']
            if not isinstance(entry['id'], str) or not re.fullmatch(r'T\d{2}_[a-z0-9_]{1,60}', slug) or osm != f'{slug}/{slug}.osm':
                continue
            model = (base / osm).resolve(strict=True)
            model.relative_to(base)
            if hashlib.sha256(model.read_bytes().replace(b'\r\n', b'\n')).hexdigest() != pinned:
                continue
        except (KeyError, TypeError, OSError, ValueError):
            continue
        item = {'id': entry['id'], 'slug': slug, 'name': entry.get('name') or entry['id'], 'description': entry.get('summary') or '',
                'climate': entry.get('climate') or '', 'form': entry.get('form') or '', 'dir': base / slug, 'osm_path': model}
        out.append(item)
    if not full:
        for item in out:
            item.pop('dir')
            item.pop('osm_path')
    return out


class GuardedServer(ThreadingHTTPServer):
    """Loopback only, no address sharing, and a cap on simultaneous connections (extra ones are closed at once)."""
    allow_reuse_address = False
    daemon_threads = True

    def __init__(self, *args, **kwargs):
        self._slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        super().__init__(*args, **kwargs)

    def server_bind(self):
        if os.name == 'nt' and hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def process_request(self, request, client_address):
        if not self._slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()


def create_server(folder, port=0, token=None):
    server = GuardedServer(('127.0.0.1', port), Handler)
    server.state = State(folder, token)
    return server


def session_url(server):
    """The one-time URL of a first page load: it carries a fresh single-use nonce, never the session token."""
    return f'http://127.0.0.1:{server.server_address[1]}/?n={server.state.new_nonce()}'


def write_ready(path, server):
    """Tell the launcher where the app is. The file appears only when the server is listening."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump({'url': session_url(server), 'token': server.state.token, 'port': server.server_address[1], 'pid': os.getpid()}, f)
    os.replace(temp, path)


def default_workspace():
    saved = appdata.load_settings().get('results_dir')
    saved = saved if saved and safepath.is_local(saved) else ''
    return saved or os.environ.get('GREENHOUSE_LAB_RESULTS') or str(Path.home() / 'OpenStudio-Greenhouse-Lab-Results')


def main(argv=None):
    try:
        run(argv)
    except SystemExit:
        raise
    except Exception:
        # pythonw has no console: leave the traceback where the launcher's error message points.
        import traceback
        try:
            appdata.data_dir().mkdir(parents=True, exist_ok=True)
            (appdata.data_dir() / 'error.log').write_text(traceback.format_exc(), encoding='utf-8')
        except OSError:
            pass
        raise


def run(argv=None):
    p = argparse.ArgumentParser(description='Greenhouse Lab companion app')
    p.add_argument('--port', type=int, default=0, help='port on 127.0.0.1 (0 picks a free one)')
    p.add_argument('--no-browser', action='store_true', help='do not open a window')
    p.add_argument('--browser', action='store_true', help='use the normal default browser instead of an app window')
    p.add_argument('--workspace', default=None, help='results folder')
    p.add_argument('--ready-file', default=None, help='write {"url": ...} here once the server is listening')
    args = p.parse_args(argv)
    server = create_server(args.workspace or default_workspace(), args.port)
    url = session_url(server)
    if sys.stdout is None:
        sys.stdout = open(server.state.folder / 'application.log', 'a', encoding='utf-8')
    if sys.stderr is None:
        sys.stderr = sys.stdout
    print(url.split('?')[0], flush=True)
    if args.ready_file:
        write_ready(args.ready_file, server)
    window = None
    if not args.no_browser:
        window = appwin.open_window(url, force_browser=args.browser)
    if window is not None:
        def watch():
            started = time.time()
            window.wait()
            # An app window that exits at once handed over to a running browser; only a real close ends the server.
            if time.time() - started > 5:
                while server.state.busy():  # let a running job finish first
                    time.sleep(1)
                server.shutdown()
        threading.Thread(target=watch, daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
