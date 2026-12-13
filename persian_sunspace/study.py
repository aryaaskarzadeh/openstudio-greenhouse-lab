"""The guided study: check a model, build the measure steps, run the OpenStudio CLI, explain a failure.

Nothing here changes the user's model or weather file. A study works on copies inside the results folder.
"""
import copy
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from pathlib import Path

from .data import InputError, UserError

HERE = Path(__file__).parent
PARTS = ('barrels', 'shade', 'vent', 'exchange')
MAX_LOG_LINES = 3000
MAX_OSM_BYTES = 100 * 1024 * 1024
MAX_EPW_BYTES = 40 * 1024 * 1024


# --------------------------------------------------------------------------- locations

def measures_path():
    """The folder that holds the four measure folders: the repository's or the Windows bundle's `measures`,
    else the copy inside the installed package."""
    for candidate in (HERE.parent / 'measures', HERE / 'native'):
        if (candidate / 'greenhouse_doctor' / 'measure.rb').is_file():
            return candidate
    raise UserError('The Greenhouse Lab measures were not found next to the application.',
                    'اندازه‌گیرهای Greenhouse Lab کنار برنامه پیدا نشدند.')


def templates_catalog():
    """Path of templates/catalog.json when the bundle or repository has one, else None."""
    for candidate in (os.environ.get('GREENHOUSE_LAB_TEMPLATES'), HERE.parent / 'templates', HERE / 'templates'):
        if candidate and (Path(candidate) / 'catalog.json').is_file():
            return Path(candidate) / 'catalog.json'
    return None


def recommended():
    """The automatic settings (`settings` and `parts`) of tools/models/optimize.py for Studio 01."""
    with open(HERE / 'recommended.json', encoding='utf-8') as f:
        return json.load(f)


# --------------------------------------------------------------------------- settings -> measure steps

# The tutorial's measure arguments (site/studio-settings.json); same values as tools/models/run_scenarios.py.
TUTORIAL = {
    'barrels': {'mass_type': 'water', 'water_mixing': 'solid', 'count': 2, 'liters_each': 200.0, 'diameter_m': 0.58},
    'shade': {'solar_transmittance': 0.1, 'solar_reflectance': 0.5, 'summer_start': '03-23', 'summer_end': '10-31',
              'shade_start_hour': 9, 'shade_end_hour': 17},
    'vent': {'window': 'East Vent', 'fraction': 0.25, 'clear_area_m2': 1.125, 'threshold': 26.0, 'delta': 1.0, 'height': 1.0,
             'wind_limit': 12.0, 'min_outdoor_c': -100.0, 'max_outdoor_c': 100.0, 'start_date': '06-01', 'end_date': '09-30',
             'vent_start_hour': 8, 'vent_end_hour': 20},
    'exchange': {'exchange_flow_m3s': 0.15, 'exchange_delta_c': 2.0, 'exchange_max_c': 24.0,
                 'winter_start': '11-01', 'winter_end': '03-15'},
}

DATE = re.compile(r'^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$')

# Custom profile: field -> (part, measure argument, minimum, maximum, integer?)
CUSTOM_NUMBERS = {
    'barrels_count': ('barrels', 'count', 1, 100, True),
    'barrels_liters': ('barrels', 'liters_each', 1, 2000, False),
    'shade_transmittance': ('shade', 'solar_transmittance', 0, 1, False),
    'shade_setpoint_c': ('shade', 'shade_setpoint_c', 5, 50, False),
    'vent_threshold': ('vent', 'threshold', -30, 60, False),
    'vent_area_m2': ('vent', 'clear_area_m2', 0, 100, False),
    'exchange_flow_m3s': ('exchange', 'exchange_flow_m3s', 0.001, 5, False),
    'exchange_delta_c': ('exchange', 'exchange_delta_c', 0, 30, False),
    'exchange_max_c': ('exchange', 'exchange_max_c', 5, 40, False),
}
CUSTOM_DATES = {'shade_start': ('shade', 'summer_start'), 'shade_end': ('shade', 'summer_end')}


def number_in(value, low, high, label):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or not low <= value <= high:
        raise UserError(f'{label} must be a number from {low} to {high}.', f'{label}: عددی بین {low} تا {high} وارد کنید.')
    return value


def limits_from(raw, standalone):
    """Validate the temperature limits and the plant band the wizard sends."""
    raw = raw if isinstance(raw, dict) else {}
    out = {
        'minimum_c': number_in(raw.get('sun_min', 5.0), -50, 100, 'Greenhouse minimum'),
        'maximum_c': number_in(raw.get('sun_max', 35.0), -50, 100, 'Greenhouse maximum'),
        'plant_minimum_c': number_in(raw.get('plant_min', 10.0), -50, 100, 'Plant band minimum'),
        'plant_maximum_c': number_in(raw.get('plant_max', 30.0), -50, 100, 'Plant band maximum'),
        'room_minimum_c': number_in(raw.get('room_min', 20.0), -50, 100, 'Room minimum'),
        'room_maximum_c': number_in(raw.get('room_max', 28.0), -50, 100, 'Room maximum'),
    }
    for low, high in (('minimum_c', 'maximum_c'), ('plant_minimum_c', 'plant_maximum_c'), ('room_minimum_c', 'room_maximum_c')):
        if not out[low] < out[high]:
            raise UserError('Each lower temperature limit must be below its upper limit.', 'کران پایین دما باید از کران بالا کمتر باشد.')
    return out


def resolve_settings(profile, custom=None, parts=None, window=None):
    """Return (settings, parts) for a profile: recommended, tutorial or custom."""
    if profile not in ('recommended', 'tutorial', 'custom'):
        raise UserError('Unknown settings profile.', 'نوع تنظیمات ناشناخته است.')
    base = recommended()['settings'] if profile in ('recommended', 'custom') else TUTORIAL
    settings = copy.deepcopy(base)
    if profile == 'custom':
        custom = custom if isinstance(custom, dict) else {}
        for key, (part, arg, low, high, integer) in CUSTOM_NUMBERS.items():
            if key in custom and custom[key] not in (None, ''):
                value = number_in(custom[key], low, high, key)
                if integer and int(value) != value:
                    raise UserError(f'{key} must be a whole number.', f'{key} باید عدد صحیح باشد.')
                settings[part][arg] = int(value) if integer else float(value)
        for key, (part, arg) in CUSTOM_DATES.items():
            if custom.get(key):
                if not isinstance(custom[key], str) or not DATE.match(custom[key]):
                    raise UserError('Dates must look like MM-DD.', 'تاریخ‌ها باید به شکل MM-DD باشند.')
                settings[part][arg] = custom[key]
    if window is not None:
        if not isinstance(window, str) or not window.strip() or len(window) > 200:
            raise UserError('Choose a valid vent window.', 'پنجرهٔ تهویه را درست انتخاب کنید.')
        settings['vent']['window'] = window.strip()
    chosen = {p: True for p in PARTS}
    if isinstance(parts, dict):
        for p in PARTS:
            if p in parts:
                chosen[p] = bool(parts[p])
    return settings, chosen


def build_steps(parts, settings, report):
    """Measure steps for the parts that are on. Same shape as tools/models/run_scenarios.steps():
    a part that is off is simply left out, and the Performance Report is always last."""
    b, s, v, x = (bool(parts.get(p)) for p in PARTS)
    steps = []
    if b or s or x:
        args = {'sunspace_zone': report['sunspace_zone'], 'replace_existing': False}
        args.update(settings['barrels'])
        if not b:
            args['mass_type'] = 'none'
        args.update(settings['shade'])
        args['seasonal_shade'] = s
        args.update(settings['exchange'])
        args['winter_exchange'] = x
        if x and report.get('room_zone'):
            args['exchange_zone'] = report['room_zone']
        steps.append({'measure_dir_name': 'persian_sunspace_retrofit', 'arguments': args})
    if v:
        steps.append({'measure_dir_name': 'greenhouse_window_control', 'arguments': dict(settings['vent'])})
    steps.append({'measure_dir_name': 'greenhouse_performance_report', 'arguments': {
        'minimum_c': report['minimum_c'], 'maximum_c': report['maximum_c'],
        'focus_zone': report['sunspace_zone'], 'room_zone': report.get('room_zone') or 'None',
        'room_minimum_c': report['room_minimum_c'], 'room_maximum_c': report['room_maximum_c'],
        'plant_minimum_c': report['plant_minimum_c'], 'plant_maximum_c': report['plant_maximum_c'],
        'report_language': 'Persian' if report.get('language') == 'fa' else 'English'}})
    return steps


def doctor_steps(zone, language):
    return [{'measure_dir_name': 'greenhouse_doctor', 'arguments': {
        'check_zone': zone or 'auto', 'expect_free_running': True, 'stop_on_errors': False,
        'message_language': 'Persian' if language == 'fa' else 'English'}}]


def study_request(config, zones):
    """Validate the wizard's run request. `zones` are the names found in the model."""
    if not isinstance(config, dict):
        raise UserError('The study settings are not valid.', 'تنظیمات مطالعه معتبر نیست.')
    names = {z.casefold(): z for z in zones}
    sun = names.get(str(config.get('sunspace_zone', '')).casefold())
    if not sun:
        raise UserError('Choose the greenhouse zone from the model.', 'زون گلخانه را از مدل انتخاب کنید.')
    standalone = config.get('project_type', 'attached') == 'standalone'
    room = None
    if not standalone:
        room = names.get(str(config.get('room_zone', '')).casefold())
        if not room or room == sun:
            raise UserError('Choose a main room that differs from the greenhouse zone.', 'اتاق اصلی باید غیر از زون گلخانه باشد.')
    report = limits_from(config.get('limits'), standalone)
    report.update(sunspace_zone=sun, room_zone=room, language=config.get('language', 'en'))
    settings, parts = resolve_settings(config.get('profile', 'recommended'), config.get('custom'), config.get('parts'),
                                       config.get('vent_window'))
    if standalone:
        parts['exchange'] = False
    return settings, parts, report


# --------------------------------------------------------------------------- lightweight pre-check (no CLI)

def finding(severity, key, en, fa, fix_en='', fix_fa=''):
    return {'severity': severity, 'id': key, 'en': {'title': en, 'explain': '', 'fix': fix_en},
            'fa': {'title': fa, 'explain': '', 'fix': fix_fa}, 'object': '', 'details': {}}


def precheck(osm, epw):
    """Look at the two files without OpenStudio. Reads at most the first few megabytes of the model."""
    out = []
    try:
        head = Path(osm).read_bytes()[:MAX_OSM_BYTES]
    except OSError:
        head = b''
    text = head.decode('utf-8', 'replace')
    if not text.lstrip().startswith('OS:Version'):
        out.append(finding('error', 'osm-format', 'This does not look like an OpenStudio model.', 'این فایل شبیه مدل OpenStudio نیست.',
                           'Choose a .osm file saved by OpenStudio Application.', 'فایل .osm ذخیره‌شده با OpenStudio Application را انتخاب کنید.'))
    else:
        zones = len(re.findall(r'^OS:ThermalZone,', text, re.M))
        surfaces = len(re.findall(r'^OS:Surface,', text, re.M))
        out.append(finding('info', 'osm-ok', f'Model file read: {zones} thermal zone(s), {surfaces} surface(s).',
                           f'فایل مدل خوانده شد: {zones} زون حرارتی و {surfaces} سطح.'))
        if not zones:
            out.append(finding('error', 'osm-no-zones', 'The model has no thermal zones.', 'مدل زون حرارتی ندارد.',
                               'Assign spaces to thermal zones in OpenStudio Application.', 'فضاها را در OpenStudio Application به زون حرارتی اختصاص دهید.'))
        if not re.search(r'^OS:SubSurface,', text, re.M):
            out.append(finding('warning', 'osm-no-glass', 'The model has no windows or glazing.', 'مدل پنجره یا شیشه ندارد.',
                               'A greenhouse needs glazing; add windows or skylights.', 'گلخانه به شیشه نیاز دارد؛ پنجره یا نورگیر اضافه کنید.'))
    try:
        with open(epw, 'rb') as f:
            first = f.readline(2000).decode('utf-8-sig', 'replace').split(',')
            lines = 1 + sum(1 for _ in f)
    except OSError:
        first, lines = [], 0
    if first[:1] != ['LOCATION'] or len(first) < 10:
        out.append(finding('error', 'epw-format', 'The weather file does not start with a LOCATION line.', 'فایل آب‌وهوا با خط LOCATION شروع نمی‌شود.',
                           'Download the EPW file again.', 'فایل EPW را دوباره دانلود کنید.'))
    else:
        out.append(finding('info', 'epw-ok', f'Weather file: {first[1]}, {first[3]} (latitude {first[6]}, longitude {first[7]}).',
                           f'فایل آب‌وهوا: {first[1]}، {first[3]} (عرض {first[6]}، طول {first[7]}).'))
        if lines < 8 + 8760:
            out.append(finding('warning', 'epw-short', f'The weather file has {max(lines - 8, 0)} data rows; a full year has 8760.',
                               f'فایل آب‌وهوا {max(lines - 8, 0)} ردیف دارد؛ یک سال کامل ۸۷۶۰ ردیف است.',
                               'Use a complete typical-year EPW file.', 'یک فایل EPW سال معمولی کامل استفاده کنید.'))
    return out


def doctor_findings(folder):
    """The Model Doctor's own findings (English and Persian text), found under the run folder."""
    for path in sorted(Path(folder).glob('run/*/doctor.json')):
        try:
            doc = json.loads(path.read_text(encoding='utf-8'))
        except ValueError:  # a doctor.json cut short
            return None
        return {'findings': doc.get('findings', []), 'counts': doc.get('counts', {}), 'zone': doc.get('sunspace_zone', ''),
                'report': str(path.with_name('report.html'))}
    return None


# --------------------------------------------------------------------------- jobs

class Job:
    """One background task: the doctor, a study or a comparison. Safe to read from the HTTP threads."""
    def __init__(self, kind):
        self.id = secrets.token_hex(12)
        self.kind = kind
        self.status = 'running'
        self.message = ''
        self.message_fa = ''
        self.base = 0
        self.progress = 0.0
        self.result = None
        self.log = []
        self.proc = None
        self.cancelled = False
        self.lock = threading.Lock()

    def update(self, **fields):
        with self.lock:
            for key, value in fields.items():
                setattr(self, key, value)

    def say(self, line):
        with self.lock:
            self.log.append(line[:400])
            if len(self.log) > MAX_LOG_LINES:
                self.base += len(self.log) - MAX_LOG_LINES
                del self.log[:len(self.log) - MAX_LOG_LINES]

    def cancel(self):
        self.cancelled = True
        proc = self.proc
        if proc and proc.poll() is None:
            kill_tree(proc)

    def public(self, since=0):
        with self.lock:
            start = max(0, min(int(since) - self.base, len(self.log)))
            return {'id': self.id, 'kind': self.kind, 'status': self.status, 'message': self.message, 'message_fa': self.message_fa,
                    'progress': round(self.progress, 3), 'result': self.result, 'log': self.log[start:], 'next': self.base + len(self.log)}


# --------------------------------------------------------------------------- running the CLI

def _flags():
    return subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0


def popen_kwargs():
    """Popen options that let kill_tree reach the child's own children (EnergyPlus under OpenStudio)."""
    if os.name == 'nt':
        return {'creationflags': _flags()}
    return {'start_new_session': True}


def kill_tree(proc):
    """Stop a process and everything it started. Windows: taskkill /T; POSIX: the process group."""
    try:
        if os.name == 'nt':
            taskkill = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'taskkill.exe')
            subprocess.run([taskkill, '/PID', str(proc.pid), '/T', '/F'], capture_output=True, timeout=15,  # nosec B603
                           creationflags=_flags(), check=False)
        else:
            import signal
            os.killpg(proc.pid, signal.SIGTERM)
    except (OSError, subprocess.SubprocessError, ProcessLookupError):
        pass
    try:
        if proc.poll() is None:
            proc.kill()
    except OSError:
        pass


def write_workflow(folder, seed, epw, steps):
    folder = Path(folder)
    osw = folder / 'workflow.osw'
    osw.write_text(json.dumps({'seed_file': str(seed), 'weather_file': str(epw), 'measure_paths': [str(measures_path())],
                               'steps': steps}, indent=2), encoding='utf-8')
    return osw


class Tail:
    """Reads the new complete lines of a growing text file."""
    def __init__(self, path):
        self.path, self.offset, self.rest = Path(path), 0, b''

    def lines(self):
        try:
            with open(self.path, 'rb') as f:
                f.seek(self.offset)
                data = f.read(1 << 20)
        except OSError:
            return []
        self.offset += len(data)
        data = self.rest + data
        *done, self.rest = data.split(b'\n')
        return [x.decode('utf-8', 'replace').rstrip('\r') for x in done if x.strip()]


DAY = re.compile(r'Continuing Simulation at (\d\d)/(\d\d)')
DAYS_BEFORE = (0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334)


def day_fraction(line):
    found = DAY.search(line)
    if not found or not 1 <= int(found[1]) <= 12:
        return None
    return (DAYS_BEFORE[int(found[1]) - 1] + int(found[2])) / 365.0


def run_workflow(job, cli, osw, folder, measures_only=False, timeout=3600):
    """Run `openstudio run -w` and stream its log and an estimate of progress into `job`.
    Returns the exit code. Output stays under `folder`."""
    folder = Path(folder)
    log_path = folder / 'openstudio.log'
    cmd = [str(cli), 'run'] + (['-m'] if measures_only else []) + ['-w', str(osw)]
    with open(log_path, 'wb') as out:
        proc = subprocess.Popen(cmd, cwd=str(folder), stdout=out, stderr=subprocess.STDOUT, **popen_kwargs())  # nosec B603
    job.proc = proc
    tails = [Tail(log_path), Tail(folder / 'run' / 'stdout-energyplus')]
    started = time.time()
    stage = ''

    def pump():
        nonlocal stage
        for tail in tails:
            for line in tail.lines():
                job.say(line)
                fraction = day_fraction(line)
                if fraction is not None:
                    job.update(progress=0.25 + 0.65 * fraction)
                elif line.startswith('Warming up'):
                    stage = 'warmup'
        if (folder / 'run' / 'in.idf').exists() and not stage:
            stage = 'idf'
        names = {'': ('Applying the measures', 'در حال اعمال اندازه‌گیرها'), 'idf': ('Starting EnergyPlus', 'شروع EnergyPlus'),
                 'warmup': ('Simulating the year', 'شبیه‌سازی سال')}
        if not measures_only:
            job.update(message=names[stage][0], message_fa=names[stage][1])
            if stage == 'idf':
                job.update(progress=max(job.progress, 0.2))

    while proc.poll() is None:
        pump()
        if job.cancelled or time.time() - started > timeout:
            job.cancel()
            try:
                proc.wait(timeout=30)
            except subprocess.TimeoutExpired:
                proc.kill()
            break
        time.sleep(0.4)
    pump()
    return proc.returncode


def step_results(folder):
    """Per-measure outcome from out.osw: name, result, errors and warnings."""
    try:
        doc = json.loads((Path(folder) / 'out.osw').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    rows = []
    for step in doc.get('steps', []):
        result = step.get('result') or {}
        rows.append({'measure': step.get('measure_dir_name', ''), 'result': result.get('step_result', ''),
                     'errors': [str(e)[:500] for e in result.get('step_errors', [])][:10],
                     'warnings': [str(w)[:500] for w in result.get('step_warnings', [])][:10]})
    return rows


def find_report(folder):
    for pattern in ('run/*greenhouse_performance_report*/report.html', 'reports/greenhouse_performance_report_report.html'):
        found = sorted(Path(folder).glob(pattern))
        if found:
            return found[0]
    return None


def explain_err(folder):
    """err_explain on the run's eplusout.err; None when there is no err file."""
    from . import err_explain
    err = Path(folder) / 'run' / 'eplusout.err'
    if not err.is_file():
        return None
    try:
        return err_explain.explain(str(err))
    except (err_explain.ErrExplainError, OSError) as e:
        return {'status': 'incomplete', 'error': str(e)}


def run_doctor(job, cli, folder, osm, epw, zone, language):
    """The Model Doctor through the CLI, or the lightweight pre-check when there is no CLI."""
    folder = Path(folder)
    pre = precheck(osm, epw)
    if not cli:
        job.update(status='complete', progress=1.0, result={'engine': 'python', 'findings': pre,
                                                              'counts': count_severity(pre), 'report': None})
        return
    job.update(message='Running the Model Doctor', message_fa='اجرای بررسی مدل')
    osw = write_workflow(folder, osm, epw, doctor_steps(zone, language))
    code = run_workflow(job, cli, osw, folder, measures_only=True, timeout=300)
    doc = doctor_findings(folder)
    if not doc:
        detail = [r for r in step_results(folder) if r['errors']]
        message = detail[0]['errors'][0] if detail else f'The doctor stopped (exit code {code}).'
        job.update(status='complete', progress=1.0, result={'engine': 'python', 'findings': pre + [finding(
            'warning', 'doctor-failed', 'The Model Doctor could not run: ' + message, 'بررسی‌کنندهٔ مدل اجرا نشد: ' + message)],
            'counts': count_severity(pre), 'report': None})
        return
    findings = doc['findings']
    job.update(status='complete', progress=1.0, result={'engine': 'doctor', 'findings': findings, 'counts': doc['counts'],
                                                          'zone': doc['zone'], 'report': 'doctor'})


def count_severity(findings):
    counts = {'error': 0, 'warning': 0, 'info': 0}
    for f in findings:
        counts[f['severity']] = counts.get(f['severity'], 0) + 1
    return counts


def run_study(job, cli, folder, osm, epw, steps, name, on_success=None):
    """Run the whole study and fill job.result with the report, the step outcomes and, on failure, the explanation."""
    folder = Path(folder)
    job.update(message='Preparing the run', message_fa='آماده‌سازی اجرا', progress=0.05)
    osw = write_workflow(folder, osm, epw, steps)
    code = run_workflow(job, cli, osw, folder)
    results = step_results(folder)
    explained = explain_err(folder)
    report = find_report(folder)
    ok = code == 0 and not job.cancelled and report is not None and not any(r['result'] == 'Fail' for r in results)
    outcome = {'folder': str(folder), 'name': name, 'steps': results, 'explain': explained,
               'report': bool(report), 'sql': (folder / 'run' / 'eplusout.sql').is_file(), 'exit_code': code}
    (folder / 'study.json').write_text(json.dumps({'name': name, 'steps': [s['measure_dir_name'] for s in steps], 'report': bool(report)}),
                                       encoding='utf-8')
    if job.cancelled:
        job.update(status='failed', message='Cancelled', message_fa='لغو شد', result=outcome)
    elif ok:
        if on_success:
            on_success()  # before the job reads as complete, so anything polling the job sees its effects
        job.update(status='complete', message='Finished', message_fa='تمام شد', progress=1.0, result=outcome)
    else:
        job.update(status='failed', message='The run did not finish', message_fa='اجرا کامل نشد', result=outcome)
