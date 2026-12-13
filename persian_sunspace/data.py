"""Read EnergyPlus SQL, standard CSV and native DView CSV without fixed zone names."""
import csv
import io
import math
import re
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path


def guard_sqlite(connection, seconds=120):
    """A hostile database cannot run code (trusted_schema off) or hold the CPU for long (progress handler)."""
    import time
    connection.execute('PRAGMA trusted_schema=OFF')
    deadline = time.monotonic() + seconds
    connection.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 100000)


class InputError(ValueError):
    pass


class UserError(InputError):
    """An error whose text is shown to the user in English and Persian."""
    def __init__(self, en, fa=None):
        super().__init__(en)
        self.fa = fa or en

MAX_CSV_BYTES=25*1024*1024
MAX_CSV_ROWS=200000
MAX_SQL_ROWS=600000


TEMPERATURES = {
    'Site Outdoor Air Drybulb Temperature', 'Zone Mean Air Temperature',
    'Zone Operative Temperature', 'Zone Thermostat Heating Setpoint Temperature',
    'Zone Thermostat Cooling Setpoint Temperature',
}
ENERGIES = {
    'Zone Air System Sensible Heating Energy': 'heating',
    'Zone Air System Sensible Cooling Energy': 'cooling',
    'Zone Ideal Loads Supply Air Total Heating Energy': 'heating',
    'Zone Ideal Loads Supply Air Total Cooling Energy': 'cooling',
}


FREQUENCY_HOURS = {'hourly': 1.0, 'daily': 24.0}


def number(value):
    try:
        value = float(value)
    except (ValueError, TypeError) as e:
        raise InputError('مقدار عددی نامعتبر در فایل.') from e
    if not math.isfinite(value):
        raise InputError('مقدار NaN یا Infinity قابل تحلیل نیست.')
    return value


def normalize(value, unit):
    unit = unit.strip().replace('°', '')
    if unit.upper() == 'F':
        return (value - 32) * 5 / 9, 'C'
    if unit.upper() == 'K':
        return value - 273.15, 'C'
    if unit.upper() == 'C':
        return value, 'C'
    if unit == 'J':
        return value / 3600000, 'kWh'
    if unit == 'Wh':
        return value / 1000, 'kWh'
    return value, unit


def kind(name, unit):
    name = name.lower()
    if unit == 'C':
        return 'temperature'
    if unit == 'kWh':
        if 'heating' in name:
            return 'heating'
        if 'cooling' in name:
            return 'cooling'
    return 'other'


def aggregate(samples, unit):
    """Interval-end timestamps become start-of-hour bins; conserve interval energy."""
    bins = defaultdict(lambda: [0.0, 0.0])
    for end, value, hours in samples:
        if hours <= 0 or hours > 24:
            raise InputError('بازهٔ زمانی هر رکورد باید بین صفر و ۲۴ ساعت باشد.')
        start = end - timedelta(hours=hours)
        remaining = hours
        while remaining > 1e-8:
            bucket = start.replace(minute=0, second=0, microsecond=0)
            portion = min(remaining, ((bucket + timedelta(hours=1)) - start).total_seconds() / 3600)
            bins[bucket][0] += value * portion / hours if unit == 'kWh' else value * portion
            bins[bucket][1] += portion
            remaining -= portion
            start += timedelta(hours=portion)
    result = []
    for t, (total, hours) in sorted(bins.items()):
        if hours > 1.00001:
            raise InputError('رکوردهای هم‌پوشان یا تکراری در یک سری زمانی وجود دارند.')
        result.append([t.isoformat(timespec='minutes'), total if unit == 'kWh' else total / hours, hours])
    return result


def series(name, zone, raw_unit, samples):
    converted = [(t, normalize(v, raw_unit)[0], h) for t, v, h in samples]
    unit = normalize(0, raw_unit)[1]
    return {'name': name, 'zone': zone or '', 'unit': unit, 'kind': kind(name, unit),
            'points': aggregate(converted, unit)}


def finish(source, items, warnings, calendar):
    if not items or not any(s['kind'] == 'temperature' and s['points'] for s in items):
        raise InputError('خروجی دمای قابل استفاده پیدا نشد؛ متغیر دمای زون را درخواست و مدل را دوباره اجرا کنید.')
    for i, item in enumerate(items):
        item['id'] = str(i)
    return {'schema': 1, 'source': Path(source).name, 'calendar': calendar,
            'warnings': warnings, 'series': items, 'analysis': diagnose(items)}


def read_sql(path, environment=None):
    if Path(path).stat().st_size>250*1024*1024:
        raise InputError('SQL بزرگ‌تر از حد ۲۵۰ مگابایت است؛ خروجی ضروری‌تر انتخاب کنید.')
    try:
        c = sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro', uri=True)
        c.execute('PRAGMA query_only=ON')
        guard_sqlite(c)
        tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {'Time', 'ReportData', 'ReportDataDictionary'} <= tables:
            raise InputError('این فایل، SQL نتایج EnergyPlus نیست.')
        warnings = []
        envs = []
        if 'EnvironmentPeriods' in tables:
            envs = c.execute('SELECT EnvironmentPeriodIndex,EnvironmentName,EnvironmentType FROM EnvironmentPeriods').fetchall()
        weather = [r for r in envs if r[2] == 3]
        if environment is None:
            candidates = weather or envs
            environment = candidates[0][0] if candidates else None
            if len(candidates) > 1:
                warnings.append('چند دورهٔ اجرا وجود دارد؛ اولین دوره انتخاب شده است. سایر دوره‌ها جداگانه انتخاب شوند.')
        elif envs and environment not in {r[0] for r in envs}:
            raise InputError('دورهٔ اجرای انتخاب‌شده وجود ندارد.')
        catalog = c.execute('SELECT ReportDataDictionaryIndex,Name,KeyValue,Units,ReportingFrequency FROM ReportDataDictionary').fetchall()
        wanted = [r for r in catalog if r[1] in TEMPERATURES or r[1] in ENERGIES]
        # Prefer timestep data, then hourly; never sum the same variable at multiple frequencies.
        ranks = {'Zone Timestep': 0, 'Timestep': 0, 'HVAC System Timestep': 1, 'Hourly': 2}
        picked = {}
        for r in wanted:
            if r[4] not in ranks:
                continue
            key = (r[1], r[2])
            if key not in picked or ranks[r[4]] < ranks[picked[key][4]]:
                picked[key] = r
        # System sensible loads take precedence over alternative ideal-load total outputs.
        picked = {k: v for k, v in picked.items() if not (v[1].startswith('Zone Ideal Loads') and
                  ('Zone Air System Sensible ' + ('Heating' if ENERGIES[v[1]] == 'heating' else 'Cooling') + ' Energy', v[2]) in picked)}
        if len(picked)>128:raise InputError('بیش از ۱۲۸ سری ضروری؛ خروجی را به زون‌های موردنظر محدود کنید.')
        items = []
        inferred = False
        for index, name, zone, unit, freq in picked.values():
            query = '''SELECT t.Year,t.Month,t.Day,t.Hour,t.Minute,t.Interval,r.Value
                FROM ReportData r JOIN Time t USING(TimeIndex)
                WHERE r.ReportDataDictionaryIndex=? AND COALESCE(t.WarmupFlag,0)=0'''
            args = [index]
            if environment is not None:
                query += ' AND t.EnvironmentPeriodIndex=?'
                args.append(environment)
            rows = c.execute(query + ' ORDER BY t.TimeIndex LIMIT '+str(MAX_SQL_ROWS+1), args).fetchall()
            if len(rows)>MAX_SQL_ROWS:raise InputError('تعداد رکوردهای یک سری بیش از حد پردازش است.')
            samples = []
            for y, m, d, h, minute, interval, value in rows:
                if not y or y < 1:
                    y = 2000  # leap-safe reference, explicitly labeled below
                    inferred = True
                try:
                    end = datetime(y, m, d) + timedelta(hours=h, minutes=minute)
                except (ValueError, TypeError) as e:
                    raise InputError('تاریخ نامعتبر در خروجی SQL.') from e
                samples.append((end, number(value), number(interval) / 60))
            if samples:
                items.append(series(name, zone, unit, samples))
        result = finish(path, items, warnings, 'reference' if inferred else 'simulation')
        result['environments'] = [{'id': e[0], 'name': e[1], 'type': e[2]} for e in envs]
        result['environment'] = environment
        return result
    except sqlite3.DatabaseError as e:
        raise InputError('فایل SQL خراب، قفل یا ناسازگار است.') from e
    finally:
        if 'c' in locals():
            c.close()


def parse_date(text, reference_year=2000):
    text = text.strip()
    try:
        return datetime.fromisoformat(text.replace('Z', '+00:00')).replace(tzinfo=None)
    except ValueError:
        match = re.fullmatch(r'(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?', text)
        if not match:
            raise InputError('تاریخ CSV باید ISO یا قالب EnergyPlus مثل 01/31 24:00:00 باشد.')
        m, d, h, minute, sec = map(int, match.groups(default='0'))
        if h > 24 or minute > 59 or sec > 59 or (h == 24 and (minute or sec)):
            raise InputError('ساعت نامعتبر در CSV.')
        try:
            return datetime(reference_year, m, d) + timedelta(hours=h, minutes=minute, seconds=sec)
        except ValueError as e:
            raise InputError('روز یا ماه نامعتبر در CSV.') from e


def read_csv(path):
    if Path(path).stat().st_size>MAX_CSV_BYTES:raise InputError('CSV بزرگ‌تر از حد ۲۵ مگابایت است؛ خروجی محدودتر انتخاب کنید.')
    try:
        text = Path(path).read_text(encoding='utf-8-sig')
    except UnicodeError as e:
        raise InputError('CSV را با کدگذاری UTF-8 ذخیره کنید.') from e
    rows=[]
    for r in csv.reader(io.StringIO(text)):
        rows.append(r)
        if len(rows)>MAX_CSV_ROWS:raise InputError('CSV بیش از ۲۰۰ هزار ردیف دارد.')
    if not rows:
        raise InputError('CSV خالی است.')
    if rows[0] == ['wxDVFileHeaderVer.1']:
        if len(rows) < 6:
            raise InputError('سرآیند DView ناقص است.')
        names, offsets, steps, units = rows[1:5]
        n = len(names)
        if not all(len(r) == n for r in rows[2:]):
            raise InputError('تعداد ستون‌های CSV یکسان نیست.')
        items = []
        for j, name in enumerate(names):
            step, offset = number(steps[j]), number(offsets[j])
            if step <= 0:
                raise InputError('گام زمانی باید مثبت باشد.')
            samples = [(datetime(2001, 1, 1) + timedelta(hours=offset + step * (i + .5)), number(r[j]), step)
                       for i, r in enumerate(rows[5:]) if r[j].strip()]
            items.append(series(name, '', units[j], samples))
        return finish(path, items, ['CSV بومی DView سال تقویمی را ذخیره نمی‌کند؛ ۲۰۰۱ محور مرجع است.'], 'reference')
    if len(rows) < 3 or len(rows[0]) < 2:
        raise InputError('CSV باید ستون تاریخ و حداقل یک ستون داده و دو ردیف زمانی داشته باشد.')
    if rows[0][0].strip().lower() not in {'date/time', 'datetime', 'timestamp', 'date', 'time'}:
        raise InputError('ستون اول CSV باید Date/Time یا timestamp باشد.')
    if not all(len(r) == len(rows[0]) for r in rows[1:]):
        raise InputError('تعداد ستون‌های CSV یکسان نیست.')
    times = [parse_date(r[0]) for r in rows[1:]]
    deltas = [(b-a).total_seconds()/3600 for a,b in zip(times,times[1:])]
    if any(d <= 0 for d in deltas):
        raise InputError('تاریخ‌ها باید یکتا و صعودی باشند.')
    inferred = sorted(deltas)[len(deltas)//2]
    if inferred > 24:
        raise InputError('CSV ماهانه برای تحلیل ساعتی مناسب نیست؛ خروجی ساعتی یا کوتاه‌تر انتخاب کنید.')
    warnings = ['CSV فاقد طول بازه است؛ گام پایه از میانهٔ فاصلهٔ رکوردها محاسبه شده است.']
    if any(abs(d-inferred)>1e-8 for d in deltas):
        warnings.append('فاصله‌های نامنظم یا دادهٔ مفقود دیده شد؛ شکاف‌ها با مقدار صفر پر نشده‌اند.')
    items = []
    for j, header in enumerate(rows[0][1:], 1):
        match = re.search(r'\[([^]]+)\]', header)
        if not match:
            raise InputError('واحد هر ستون باید صریح باشد، مثل Room temperature [C].')
        name = header[:match.start()].strip()
        zone, _, variable = name.rpartition(':')
        if not variable:
            variable, zone = name, ''
        filled = [(t, row[j]) for t, row in zip(times, rows[1:]) if row[j].strip()]
        step = FREQUENCY_HOURS.get((re.search(r'\(([A-Za-z ]+)\)\s*$', header) or [None, ''])[1].strip().lower(), inferred)
        # per column: a (TimeStep) and an (Hourly) column can share one file
        samples = [(t, number(v), step) for t, v in filled]
        if len(samples) != len(times):
            warnings.append('دادهٔ خالی در '+name+' حفظ شده و صفر فرض نشده است.')
        items.append(series(variable, zone, match.group(1), samples))
    calendar = 'simulation' if re.match(r'^\d{4}-', rows[1][0].strip()) else 'reference'
    return finish(path, items, warnings, calendar)


def diagnose(items):
    result = []
    for s in items:
        if s['kind'] != 'temperature' or not s['points']:
            continue
        p = s['points']
        hours = sum(x[2] for x in p)
        longest = 0
        run = 0
        target = None
        run_target = None
        previous = None
        for t, v, h in p:
            same = target is not None and abs(v-target) <= .03
            contiguous = previous is None or abs((datetime.fromisoformat(t)-previous).total_seconds()/3600-1)<1e-6
            if not (same and contiguous):
                target, run = v, 0
            run += h
            if run > longest:
                longest, run_target = run, target
            previous = datetime.fromisoformat(t)
        heating = next((x for x in items if x['kind']=='heating' and x['zone']==s['zone']), None)
        cooling = next((x for x in items if x['kind']=='cooling' and x['zone']==s['zone']), None)
        hmap = {x[0]: x[1] for x in heating['points']} if heating else {}
        cmap = {x[0]: x[1] for x in cooling['points']} if cooling else {}
        near = [x for x in p if run_target is not None and abs(x[1]-run_target)<=.03]
        active = sum(x[2] for x in near if hmap.get(x[0],0)>1e-8 or cmap.get(x[0],0)>1e-8)
        result.append({'series':s['id'] if 'id' in s else str(items.index(s)), 'name':s['name'],'zone':s['zone'],
                       'min_C': min(x[1] for x in p),'max_C': max(x[1] for x in p),
                       'mean_C':sum(x[1]*x[2] for x in p)/hours,'covered_hours':hours,
                       'longest_flat_hours':longest,'flat_temperature_C':run_target,
                       'hvac_active_near_flat_temperature_hours':active,
                       'interpretation':'سکوی دما با بار فعال گرمایش/سرمایش هم‌زمان است؛ با کنترل ترموستات سازگار است.' if longest>=6 and active>0 else
                       'بخش ثابت دیده شد؛ برای تشخیص علت، ترموستات، بار HVAC و دادهٔ خام بررسی شوند.' if longest>=6 else 'تغییرات دما وجود دارد؛ از دما به‌تنهایی روشن‌بودن HVAC نتیجه نمی‌شود.'})
    return result


def load(path):
    suffix = Path(path).suffix.lower()
    if suffix == '.sql':
        return read_sql(path)
    if suffix == '.csv':
        return read_csv(path)
    raise InputError('در این بخش فقط SQL یا CSV خروجی انتخاب کنید.')
