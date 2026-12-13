"""Build, run and document the Greenhouse Lab template library.

  python templates/tools/build_templates.py build --openstudio C:/openstudioapplication-1.10.0/bin/openstudio.exe
      Regenerate the measures' data file, every template model (saved by SDK 3.10),
      workflow.osw, preview.svg, the two READMEs and templates/catalog.json.
  python templates/tools/build_templates.py run --openstudio PATH --epw-dir DIR [--only T03,T05] [--jobs 3]
          [--compare-with PATH_OF_ANOTHER_SDK] [--record]
      Run every template with `openstudio run -w` on a copy in a temporary folder,
      check that the results are sane and, with --record, store them in template.json.
      --compare-with runs them on a second SDK too and records whether the results agree
      (results.also_run); the library is recorded with 3.11 and compared with 3.10.
      DIR holds the TMYx weather files named <climate key>.epw (tools/world/fetch_epw.py).
  python templates/tools/build_templates.py docs
      Rewrite the READMEs and catalog.json from template.json only.

Each template folder holds template.json (the hand-written specification plus the
recorded results), <slug>.osm, <slug>/workflow.osw, preview.svg, README.en.md and
README.fa.md. Weather files are linked, never committed.
"""
import argparse
import concurrent.futures
import hashlib
import json
import math
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TEMPLATES = ROOT / 'templates'
DATA = TEMPLATES / 'data'
MEASURES = ROOT / 'measures'
sys.path.insert(0, str(Path(__file__).resolve().parent))
import sync_data  # noqa: E402

MEASURE_NAMES = {
    'greenhouse_preset': 'Greenhouse Lab - Greenhouse Preset',
    'persian_sunspace_retrofit': 'Greenhouse Lab - Thermal Mass and Shade',
    'greenhouse_window_control': 'Greenhouse Lab - Summer Window',
    'greenhouse_performance_report': 'Greenhouse Lab - Performance Report',
}


def load_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def write_json(path, data):
    Path(path).write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')


def templates():
    return [load_json(p) for p in sorted(TEMPLATES.glob('T*/template.json'))]


def folder(t):
    return TEMPLATES / t['slug']


def tables():
    return {name: load_json(DATA / (name + '.json')) for name in
            ('covers', 'crops', 'screens', 'infiltration', 'materials', 'geometries')}


# ---------------------------------------------------------------- workflow

def polygon_area(verts):
    n = len(verts)
    cx = sum((verts[i][1] * verts[(i + 1) % n][2] - verts[i][2] * verts[(i + 1) % n][1]) for i in range(n))
    cy = sum((verts[i][2] * verts[(i + 1) % n][0] - verts[i][0] * verts[(i + 1) % n][2]) for i in range(n))
    cz = sum((verts[i][0] * verts[(i + 1) % n][1] - verts[i][1] * verts[(i + 1) % n][0]) for i in range(n))
    return 0.5 * math.sqrt(cx * cx + cy * cy + cz * cz)


def zone_areas(osm_text):
    """{zone name: {'floor': m2, 'vent': m2 of the '<zone> Vent' window}} from an OSM file."""
    zones, spaces = {}, {}
    for kind, fields, _ in osm_objects(osm_text):
        if kind == 'OS:ThermalZone':
            zones[fields[0]] = fields[1]
        elif kind == 'OS:Space':
            spaces[fields[0]] = fields[10]
    out = {name: {'floor': 0.0, 'vent': None} for name in zones.values()}
    items = surfaces(osm_text)
    space_of = {s['handle']: s['space'] for s in items if s['kind'] == 'OS:Surface'}
    for s in items:
        if s['kind'] == 'OS:Surface' and s['type'] == 'Floor':
            out[zones[spaces[s['space']]]]['floor'] += polygon_area(s['verts'])
        elif s['kind'] == 'OS:SubSurface':
            zone = zones[spaces[space_of[s['base']]]]
            if s['name'] == zone + ' Vent':
                out[zone]['vent'] = polygon_area(s['verts'])
                zs = [v[2] for v in s['verts']]
                out[zone]['vent_rise'] = max(zs) - min(zs)
    return out


def workflow(t, measure_paths=('../../../measures',), weather=None, areas=None):
    """The OSW of a template. A step with per_zone repeats once for each greenhouse zone:
    the Summer Window on the zone's '<zone> Vent' with a clear area of floor_fraction x floor area."""
    if areas is None:
        areas = zone_areas((folder(t) / (t['slug'] + '.osm')).read_text(encoding='utf-8'))
    steps = []
    for step in t['workflow']:
        zones = t['greenhouse_zones'] if step.get('per_zone') else [None]
        for zone in zones:
            args = dict(step['arguments'])
            if zone:
                a = areas[zone]
                if not a['vent']:
                    raise SystemExit(f"{t['id']}: zone {zone} has no '{zone} Vent' window")
                clear = step['floor_fraction'] * a['floor']
                if clear > a['vent'] and step.get('cap_to_window', True):
                    clear = math.floor(a['vent'] * 100) / 100  # the whole window opens (a roll-up side)
                if clear > a['vent']:
                    raise SystemExit(f"{t['id']}: {zone} Vent ({a['vent']:.1f} m2) is smaller than the clear area {clear:.1f} m2")
                args = dict({'window': zone + ' Vent', 'clear_area_m2': math.floor(clear * 100) / 100}, **args)
                if args.get('height') == 'half_vent':
                    # One opening: the neutral plane sits at mid-height, so the stack height is half its rise.
                    args['height'] = max(round(a['vent_rise'] / 2, 2), 0.1)
            steps.append({'measure_dir_name': step['measure'], 'name': MEASURE_NAMES[step['measure']], 'arguments': args})
    osw = {'seed_file': '../' + t['slug'] + '.osm', 'weather_file': weather or t['climate']['file'],
           'steps': steps}
    if measure_paths:
        osw['measure_paths'] = list(measure_paths)
    return osw


# ---------------------------------------------------------------- preview

def osm_objects(text):
    """Yield (type, fields) for each object of an OSM file."""
    for block in text.replace('\r\n', '\n').split('\n\n'):
        lines = [l.split('!-')[0].strip() for l in block.strip().splitlines()]
        if not lines or not lines[0].endswith(','):
            continue
        body = ' '.join(lines[1:]).rstrip(';')
        yield lines[0][:-1], [f.strip() for f in body.split(',')], block


def surfaces(text):
    """Base surfaces and sub-surfaces with vertices (all Greenhouse Lab models use a zero space origin)."""
    out = []
    for kind, fields, block in osm_objects(text):
        if kind not in ('OS:Surface', 'OS:SubSurface'):
            continue
        verts = []
        for line in block.splitlines():
            if 'Vertex' in line:
                verts.append(tuple(float(v) for v in line.split('!-')[0].strip().rstrip(',;').split(',')))
        out.append({'kind': kind, 'name': fields[1], 'type': fields[2],
                    'boundary': fields[5] if kind == 'OS:Surface' else None,
                    'space': fields[4] if kind == 'OS:Surface' else None,
                    'base': fields[4] if kind == 'OS:SubSurface' else None, 'handle': fields[0], 'verts': verts})
    return out


def preview_svg(osm_text, width=480, height=300):
    az, el = math.radians(215), math.radians(28)
    d = (math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el))
    r = (-math.cos(az), math.sin(az), 0.0)
    u = (d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0])
    dot = lambda a, b: a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    items = surfaces(osm_text)
    by_handle = {s['handle']: s for s in items}
    shapes = []
    for s in items:
        if s['kind'] == 'OS:Surface':
            if s['boundary'] == 'Surface':
                continue  # interior partitions and air boundaries
            if s['type'] == 'Floor':
                style = 'fill="#d8c7a5" stroke="#8a7a5c"'
            elif s['boundary'] == 'Adiabatic' or not any(x['base'] == s['name'] or x['base'] == s['handle'] for x in items):
                style = 'fill="#c8beae" stroke="#6f665a"'
            else:
                style = 'fill="#6f7d74" fill-opacity="0.18" stroke="#47554d"'
            bias = 0.0
        else:
            base = by_handle.get(s['base'])
            if base and base['boundary'] == 'Surface':
                continue
            style = ('fill="#f0b25a" fill-opacity="0.55" stroke="#b9772a"' if s['type'] == 'OperableWindow'
                     else 'fill="#7fd1ae" fill-opacity="0.32" stroke="#2f8a62"')
            bias = 0.01
        pts = [(dot(v, r), -dot(v, u)) for v in s['verts']]
        depth = sum(dot(v, d) for v in s['verts']) / len(s['verts']) + bias
        shapes.append((depth, pts, style))
    xs = [p[0] for _, pts, _ in shapes for p in pts]
    ys = [p[1] for _, pts, _ in shapes for p in pts]
    pad = 16
    scale = min((width - 2 * pad) / (max(xs) - min(xs)), (height - 2 * pad) / (max(ys) - min(ys)))
    ox = (width - scale * (max(xs) - min(xs))) / 2 - scale * min(xs)
    oy = (height - scale * (max(ys) - min(ys))) / 2 - scale * min(ys)
    body = []
    for _, pts, style in sorted(shapes, key=lambda s: s[0]):
        coords = ' '.join(f'{ox + scale * x:.1f},{oy + scale * y:.1f}' for x, y in pts)
        body.append(f'<polygon points="{coords}" {style} stroke-width="0.8" stroke-linejoin="round"/>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">'
            + '\n' + '\n'.join(body) + '\n</svg>\n')


# ---------------------------------------------------------------- docs

FA_DIGITS = str.maketrans('0123456789.,', '۰۱۲۳۴۵۶۷۸۹٫٬')
USERS = {'architects': ('Architects', 'معماران'), 'growers': ('Commercial growers', 'گلخانه‌داران تجاری'),
         'researchers': ('Researchers and students', 'پژوهشگران و دانشجویان')}
FORMS = {'lean_to': ('Lean-to', 'یک‌طرفه (تکیه بر دیوار)'), 'gable': ('Gable', 'شیروانی'),
         'quonset': ('Quonset (round arch)', 'کوانست (قوس گرد)'), 'gothic': ('Gothic arch', 'قوس گوتیک'),
         'venlo': ('Venlo', 'ونلو'), 'studio': ('Lean-to sunspace on a studio', 'گلخانهٔ یک‌طرفه چسبیده به استودیو')}


def fa(value):
    return str(value).translate(FA_DIGITS)


def fmt(v, digits=1):
    if v is None:
        return '–'
    if isinstance(v, float):
        v = round(v, 2 if abs(v) < 10 and digits == 1 else digits)
        if digits == 0 or v == int(v) and abs(v) >= 100:
            v = int(round(v))
    return f'{v:,}' if isinstance(v, int) else str(v)


def describe(t, tab):
    cover = next((c for c in tab['covers']['covers'] if c['id'] == t.get('cover')), None)
    crop = next((c for c in tab['crops']['crops'] if c['id'] == t.get('crop')), None)
    infil = next((c for c in tab['infiltration']['classes'] if c['id'] == t.get('infiltration')), None)
    return cover, crop, infil


RESULT_ROWS = [
    ('peak_c', 'Peak greenhouse air temperature', 'بیشینهٔ دمای هوای گلخانه', '°C'),
    ('min_c', 'Lowest greenhouse air temperature', 'کمینهٔ دمای هوای گلخانه', '°C'),
    ('hours_above_35', 'Hours above 35 °C', 'ساعت‌های بالای ۳۵ درجه', 'h'),
    ('hours_below_5', 'Hours below 5 °C', 'ساعت‌های زیر ۵ درجه', 'h'),
    ('heating_kwh_m2', 'Heating per floor area', 'گرمایش به ازای مساحت کف', 'kWh/m²'),
    ('heating_kwh', 'Heating, whole greenhouse', 'گرمایش کل گلخانه', 'kWh'),
    ('infiltration_ach', 'Infiltration, mean', 'نفوذ هوا، میانگین', 'ACH'),
    ('vent_ach_mean', 'Window ventilation, mean', 'تهویهٔ پنجره، میانگین', 'ACH'),
    ('vent_ach_open_median', 'Window ventilation, median open hour', 'تهویهٔ پنجره، میانهٔ ساعت‌های باز', 'ACH'),
    ('vent_ach_open_p95', 'Window ventilation, 95th percentile open hour', 'تهویهٔ پنجره، صدک ۹۵ ساعت‌های باز', 'ACH'),
    ('vent_ach_max', 'Window ventilation, hourly peak (storm wind)', 'تهویهٔ پنجره، بیشینهٔ ساعتی (باد شدید)', 'ACH'),
]


def readme(t, tab, lang):
    en = lang == 'en'
    L = lambda e, f: e if en else f
    num = (lambda v: fmt(v)) if en else (lambda v: fa(fmt(v)))
    cover, crop, infil = describe(t, tab)
    g = t.get('dimensions', {})
    lines = [f"# {t['id']} · {t['name'][lang]}", '', t['summary'][lang], '',
             '![' + L('Preview', 'پیش‌نمایش') + '](preview.svg)', '']
    lines += [L('| Item | Value |', '| مورد | مقدار |'), '| --- | --- |']
    lines.append(L('| For | ', '| برای | ') + L(', ', '، ').join(USERS[u][0 if en else 1] for u in t['users']) + ' |')
    lines.append(L('| Form | ', '| فرم | ') + FORMS[t['form']][0 if en else 1] + ' |')
    if g:
        dims = L(f"{num(g['span_m'])} m × {num(g['length_m'])} m", f"{num(g['span_m'])} × {num(g['length_m'])} متر")
        if g.get('spans', 1) > 1:
            dims = L(f"{num(g['spans'])} spans of ", f"{num(g['spans'])} دهانهٔ ") + dims
        dims += L(f", gutter {num(g['gutter_height_m'])} m, ridge {num(g['ridge_height_m'])} m",
                  f"، ارتفاع ناودان {num(g['gutter_height_m'])} و تیزه {num(g['ridge_height_m'])} متر")
        lines.append(L('| Size | ', '| ابعاد | ') + dims + ' |')
    if cover:
        lines.append(L('| Cover | ', '| پوشش | ') + cover['name'][lang] + ' |')
    if crop:
        s = crop['setpoints']
        lines.append(L('| Crop | ', '| محصول | ') + crop['name'][lang] + L(
            f" (heating {num(s['heating_day_c']['value'])} °C by day, {num(s['heating_night_c']['value'])} °C at night)",
            f" (گرمایش روز {num(s['heating_day_c']['value'])} و شب {num(s['heating_night_c']['value'])} درجه)") + ' |')
    if infil:
        lines.append(L('| Air leakage | ', '| نشت هوا | ') + infil['name'][lang] + f" ({num(infil['ach'])} ACH) |")
    osw_path = folder(t) / t['slug'] / 'workflow.osw'
    if osw_path.is_file():
        areas = zone_areas((folder(t) / (t['slug'] + '.osm')).read_text(encoding='utf-8'))
        vents = [(s['arguments']['window'], s['arguments'].get('clear_area_m2'))
                 for s in load_json(osw_path)['steps'] if s['measure_dir_name'] == 'greenhouse_window_control']
        if vents and t['form'] != 'studio':
            zone = vents[0][0][:-len(' Vent')]
            share = 100 * vents[0][1] / areas[zone]['floor']
            lines.append(L('| Vent | ', '| دریچه | ') + L(
                f"{num(vents[0][1])} m² clear opening per zone ({num(round(share))} % of its floor; EP406 asks for 15–20 % per vent row)",
                f"{num(vents[0][1])} متر مربع بازشوی آزاد در هر زون ({num(round(share))} درصد کف آن؛ EP406 برای هر ردیف دریچه ۱۵ تا ۲۰ درصد می‌خواهد)") + ' |')
    lines.append(L('| Climate | ', '| اقلیم | ') + t['climate']['label'][lang] + ' |')
    lines.append(L('| Measures | ', '| مژرها | ') + L(', ', '، ').join(MEASURE_NAMES[m].replace('Greenhouse Lab - ', '')
                                                          for m in dict.fromkeys(s['measure'] for s in t['workflow'])) + ' |')
    geo = t.get('geometry', {})
    if geo.get('screen') and geo['screen'] != 'none':
        screen = next(x for x in tab['screens']['screens'] if x['id'] == geo['screen'])
        lines.append(L('| Night screen | ', '| پردهٔ شبانه | ') + screen['name'][lang] + L(' (closed 18:00–06:00)', ' (بسته از ۱۸ تا ۶)') + ' |')
    if geo.get('floor'):
        floors = {'kiva_soil': ('Soil on Kiva ground', 'خاک روی زمین Kiva'), 'kiva_concrete': ('Concrete on Kiva ground', 'بتن روی زمین Kiva'),
                  'ground': ('Ground boundary', 'مرز زمین')}
        lines.append(L('| Floor | ', '| کف | ') + floors[geo['floor']][0 if en else 1] + ' |')
    hvac = {'ideal_heating': ('Ideal heating, no cooling; the vents cool', 'گرمایش ایدئال بدون سرمایش؛ دریچه‌ها خنک می‌کنند'),
            'free_running': ('None (free-running)', 'ندارد (بدون گرمایش و سرمایش)')}
    if geo.get('hvac') in hvac:
        lines.append(L('| Heating | ', '| گرمایش | ') + hvac[geo['hvac']][0 if en else 1] + ' |')
    lines += ['', t['notes'][lang] if t.get('notes') else '', '']
    res = t.get('results')
    lines += ['## ' + L('Key results', 'نتایج اصلی'), '']
    if res:
        lines += [L(f"Annual run with {t['climate']['label']['en']} TMYx weather, OpenStudio {res['sdk']}"
                    f" (EnergyPlus {res['energyplus']}).",
                    f"شبیه‌سازی سالانه با آب‌وهوای TMYx {t['climate']['label']['fa']}، اپن‌استودیو {fa(res['sdk'])}"
                    f" (انرژی‌پلاس {fa(res['energyplus'])})."), '',
                  L('| Result | Value |', '| نتیجه | مقدار |'), '| --- | --- |']
        for key, e, f, unit in RESULT_ROWS:
            if res.get(key) is not None:
                lines.append(f"| {L(e, f)} | {num(res[key])} {unit} |")
        lines.append('')
    else:
        lines += [L('Not run yet.', 'هنوز اجرا نشده است.'), '']
    if res and res.get('covers_rated') and t['form'] != 'studio':
        for name, r in res['covers_rated'].items():
            lines += [L(f"EnergyPlus rates the cover at U {num(r['u_w_m2k'])} W/m²K, SHGC {num(r['shgc'])} and light transmittance {num(r['visible_transmittance'])}.",
                        f"انرژی‌پلاس برای پوشش U برابر {num(r['u_w_m2k'])} وات بر متر مربع کلوین، SHGC برابر {num(r['shgc'])} و عبور نور {num(r['visible_transmittance'])} محاسبه می‌کند."), '']
    lines += ['## ' + L('Modelling choices', 'فرض‌های مدل'), '']
    lines += ['- ' + c for c in t.get('choices', [])] if en else [
        '- مقادیر و منبع هر عدد در `template.json` (فهرست choices، به انگلیسی) آمده است.']
    lines += [L('- Not modelled: crop transpiration (latent heat), so summer peaks are those of an empty or young crop; fan-and-pad or fogging cooling.',
                '- مدل نشده: تعرق گیاه (گرمای نهان)، پس بیشینه‌های تابستان مربوط به گلخانهٔ خالی یا گیاه جوان است؛ و سرمایش تبخیری (پد و فن یا مه‌پاش).'), '']
    w = t['climate']
    lines += ['## ' + L('Open and run', 'باز کردن و اجرا'), '']
    if en:
        lines += [f"1. Download the weather file [{w['file']}]({w['url']}) (ZIP from climate.onebuilding.org) and unzip it.",
                  f"2. In OpenStudio Application 1.10 or later, open `{t['slug']}.osm`. On the Site tab, choose the weather file. The measures are already in the workflow (Measures tab), with their inputs set.",
                  '3. Run. The Performance Report opens under Results.', '',
                  'Or from the command line, with the EPW copied to `' + t['slug'] + '/files/`:', '',
                  '```sh', f"openstudio run -w {t['slug']}/workflow.osw", '```', '']
    else:
        lines += [f"۱. فایل آب‌وهوا [{w['file']}]({w['url']}) را (ZIP از climate.onebuilding.org) دانلود و از حالت فشرده خارج کنید.",
                  f"۲. در OpenStudio Application نسخهٔ ۱٫۱۰ یا بالاتر، فایل `{t['slug']}.osm` را باز کنید. در زبانهٔ Site فایل آب‌وهوا را انتخاب کنید. مژرها با ورودی‌هایشان از پیش در گردش کار (زبانهٔ Measures) هستند.",
                  '۳. اجرا کنید. گزارش عملکرد گلخانه در بخش Results باز می‌شود.', '',
                  'یا در خط فرمان، پس از کپی فایل EPW در پوشهٔ `' + t['slug'] + '/files/`:', '',
                  '```sh', f"openstudio run -w {t['slug']}/workflow.osw", '```', '']
    lines += ['## ' + L('Sources', 'منابع'), '']
    for src in t.get('sources', []):
        lines.append(f"- [{src['title']}]({src['url']})")
    lines += [L('- Cover, crop, screen, infiltration and material values: `templates/data/` in the repository, each with its source.',
                '- مقادیر پوشش، محصول، پرده، نفوذ هوا و مصالح: پوشهٔ `templates/data/` در مخزن، هر کدام با منبعش.'), '']
    lines += [L('Made with [Greenhouse Lab](https://greenhouselab.dev/docs/templates), MIT licence.',
                'ساخته‌شده با [Greenhouse Lab](https://greenhouselab.dev/fa/docs/templates)، با مجوز MIT.'), '']
    text = '\n'.join(lines)
    while '\n\n\n' in text:
        text = text.replace('\n\n\n', '\n\n')
    return text


def write_docs():
    tab = tables()
    entries = []
    for t in templates():
        d = folder(t)
        osm = d / (t['slug'] + '.osm')
        (d / 'README.en.md').write_text(readme(t, tab, 'en'), encoding='utf-8', newline='\n')
        (d / 'README.fa.md').write_text(readme(t, tab, 'fa'), encoding='utf-8', newline='\n')
        cover, crop, infil = describe(t, tab)
        entries.append({
            'id': t['id'], 'slug': t['slug'], 'name': t['name'], 'summary': t['summary'], 'users': t['users'],
            'form': t['form'], 'cover': cover['name'] if cover else None, 'crop': crop['name'] if crop else None,
            'climate': t['climate']['label'], 'measures': list(dict.fromkeys(s['measure'] for s in t['workflow'])),
            'osm': f"{t['slug']}/{t['slug']}.osm",
            'osm_sha256': hashlib.sha256(osm.read_bytes().replace(b'\r\n', b'\n')).hexdigest() if osm.is_file() else None,
            'results': t.get('results'),
        })
    write_json(TEMPLATES / 'catalog.json', {
        'schema': 1, 'title': 'Greenhouse Lab template library', 'sdk_saved': '3.10.0',
        'note': 'Generated by templates/tools/build_templates.py from each template.json.', 'templates': entries})


# ---------------------------------------------------------------- build

def build(openstudio):
    if sync_data.main(False):
        raise SystemExit('Cannot write the measure data')
    jobs = []
    for t in templates():
        d = folder(t)
        (d / t['slug']).mkdir(parents=True, exist_ok=True)
        job = {'slug': t['slug'], 'osm': str(d / (t['slug'] + '.osm')), 'name': 'Greenhouse Lab - ' + t['id'] + ' ' + t['name']['en']}
        if t['form'] == 'studio':
            job['studio'] = str(ROOT / 'site' / 'Studio-01.osm')
        else:
            job['geometry'] = t['geometry']
        jobs.append(job)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'jobs.json'
        path.write_text(json.dumps(jobs), encoding='utf-8')
        subprocess.run([openstudio, str(TEMPLATES / 'tools' / 'build_models.rb'), str(path)], check=True)
    for t in templates():
        d = folder(t)
        osm = d / (t['slug'] + '.osm')
        osm.write_bytes(osm.read_bytes().replace(b'\r\n', b'\n'))
        write_json(d / t['slug'] / 'workflow.osw', workflow(t))
        (d / 'preview.svg').write_text(preview_svg(osm.read_text(encoding='utf-8')), encoding='utf-8', newline='\n')
    write_docs()


# ---------------------------------------------------------------- run

def series(db, name):
    """{zone: [hourly values]} for a variable, weather-file run period only."""
    rows = db.execute(
        'SELECT d.KeyValue, r.Value FROM ReportData r '
        'JOIN ReportDataDictionary d ON r.ReportDataDictionaryIndex = d.ReportDataDictionaryIndex '
        'JOIN Time t ON r.TimeIndex = t.TimeIndex '
        'JOIN EnvironmentPeriods e ON t.EnvironmentPeriodIndex = e.EnvironmentPeriodIndex '
        "WHERE d.Name = ? AND d.ReportingFrequency = 'Hourly' AND e.EnvironmentType = 3 "
        'ORDER BY r.TimeIndex', (name,)).fetchall()
    out = {}
    for key, v in rows:
        out.setdefault(key.upper(), []).append(v)
    return out


def summarize(run_dir, t):
    db = sqlite3.connect(run_dir / 'run' / 'eplusout.sql')
    zones = {z.upper(): (a, v) for z, a, v in db.execute('SELECT ZoneName, FloorArea, Volume FROM Zones')}
    gh = [z.upper() for z in t['greenhouse_zones']]
    missing = [z for z in gh if z not in zones]
    if missing:
        raise RuntimeError(f"{t['id']}: zones {missing} not in the results")
    temp = series(db, 'Zone Mean Air Temperature')
    hot = [max(temp[z][i] for z in gh) for i in range(len(temp[gh[0]]))]
    cold = [min(temp[z][i] for z in gh) for i in range(len(temp[gh[0]]))]
    area = sum(zones[z][0] for z in gh)
    volume = sum(zones[z][1] for z in gh)

    def weighted(name):
        s = series(db, name)
        if not all(z in s for z in gh):
            return None
        return [sum(s[z][i] * zones[z][1] for z in gh) / volume for i in range(len(s[gh[0]]))]
    infil = weighted('Zone Infiltration Current Density Air Change Rate')
    vent = weighted('Zone Ventilation Current Density Air Change Rate')
    opened = sorted(v for v in vent if v > 0.01) if vent else []
    heat = series(db, 'Zone Air System Sensible Heating Energy')
    cool = series(db, 'Zone Air System Sensible Cooling Energy')
    heating = sum(sum(heat.get(z, [])) for z in gh) / 3.6e6
    cooling = sum(sum(cool.get(z, [])) for z in gh) / 3.6e6
    version = db.execute('SELECT EnergyPlusVersion FROM Simulations').fetchone()[0]
    err = (run_dir / 'run' / 'eplusout.err').read_text(encoding='utf-8', errors='replace')
    others = [z for z in zones if z not in gh]
    glass = {}
    for row, col, val in db.execute("SELECT RowName, ColumnName, Value FROM TabularDataWithStrings "
                                    "WHERE TableName = 'Exterior Fenestration' AND ReportName = 'EnvelopeSummary'"):
        glass.setdefault(row, {})[col] = val.strip()
    covers = {}
    for row in glass.values():
        if row.get('Construction') and row.get('Glass U-Factor'):
            covers[row['Construction'].replace('&#44', ',').title()] = {
                'u_w_m2k': float(row['Glass U-Factor']), 'shgc': float(row['Glass SHGC']),
                'visible_transmittance': float(row['Glass Visible Transmittance'])}
    res = {
        'floor_area_m2': round(area, 1), 'volume_m3': round(volume, 1),
        'peak_c': round(max(hot), 1), 'min_c': round(min(cold), 1),
        'hours_above_35': sum(1 for v in hot if v > 35), 'hours_below_5': sum(1 for v in cold if v < 5),
        'heating_kwh': round(heating), 'heating_kwh_m2': round(heating / area, 1),
        'cooling_kwh': round(cooling),
        'infiltration_ach': round(sum(infil) / len(infil), 2) if infil else None,
        'vent_ach_mean': round(sum(vent) / len(vent), 2) if vent else None,
        'vent_ach_max': round(max(vent), 1) if vent else None,
        'vent_open_hours': len(opened),
        'vent_ach_open_median': round(opened[len(opened) // 2], 1) if opened else None,
        'vent_ach_open_p95': round(opened[int(0.95 * len(opened))], 1) if opened else None,
        'energyplus': version.split(',')[1].strip().replace('Version ', '').split('-')[0] if ',' in version else version,
        'severe_errors': err.count('** Severe  **'), 'warnings': err.count('** Warning **'),
        'covers_rated': covers,
    }
    if others:
        res['other_zones'] = {z.title(): {
            'heating_kwh': round(sum(heat.get(z, [])) / 3.6e6), 'cooling_kwh': round(sum(cool.get(z, [])) / 3.6e6),
            'peak_c': round(max(temp[z]), 1), 'min_c': round(min(temp[z]), 1)} for z in others}
    return res


SANE = [('severe_errors', lambda v: v == 0, 'EnergyPlus reported a Severe error'),
        ('peak_c', lambda v: v < 75, 'greenhouse peak above 75 °C'),
        ('min_c', lambda v: v > -40, 'greenhouse minimum below -40 °C'),
        # ASAE EP406 sizes summer ventilation for about one air change per minute. The EnergyPlus
        # wind-and-stack equation gives far more in storm hours, so judge the typical open hour.
        ('vent_ach_open_median', lambda v: v is None or v <= 60, 'median ventilation of the open hours above 60 ACH'),
        ('vent_ach_max', lambda v: v is None or v < 600, 'hourly window ventilation above 600 ACH'),
        ('heating_kwh_m2', lambda v: 0 <= v < 2000, 'heating outside 0–2000 kWh/m²')]


def check_sane(t, res):
    problems = [msg for key, ok, msg in SANE if not ok(res[key])]
    lo, hi = t.get('expect', {}).get('infiltration_ach', (None, None))
    if lo is not None and res['infiltration_ach'] is not None and not lo <= res['infiltration_ach'] <= hi:
        problems.append(f"mean infiltration {res['infiltration_ach']} ACH outside {lo}–{hi}")
    return problems


def run_one(openstudio, t, epw_dir, keep):
    work = Path(tempfile.mkdtemp(prefix=t['id'] + '-'))
    shutil.copyfile(folder(t) / (t['slug'] + '.osm'), work / (t['slug'] + '.osm'))
    (work / t['slug']).mkdir()
    epw = (Path(epw_dir) / (t['climate']['key'] + '.epw')).resolve()
    osw = workflow(t, measure_paths=[str(MEASURES.resolve())], weather=str(epw))
    write_json(work / t['slug'] / 'workflow.osw', osw)
    start = time.time()
    proc = subprocess.run([openstudio, 'run', '-w', str(work / t['slug'] / 'workflow.osw')],
                          capture_output=True, text=True)
    seconds = round(time.time() - start)
    if proc.returncode != 0 or not (work / t['slug'] / 'run' / 'eplusout.sql').is_file():
        return t, None, f'run failed ({proc.returncode}); see {work}', work
    res = summarize(work / t['slug'], t)
    res['seconds'] = seconds
    if not keep:
        shutil.rmtree(work, ignore_errors=True)
    return t, res, None, work


def run_one_safe(openstudio, t, epw_dir, keep):
    """run_one, with any exception returned as that template's error so one failure does not abort the pool."""
    try:
        return run_one(openstudio, t, epw_dir, keep)
    except Exception as e:  # noqa: BLE001
        return t, None, f'{type(e).__name__}: {e}', None


def sdk_version(openstudio):
    out = subprocess.run([openstudio, '--version'], capture_output=True, text=True).stdout.strip()
    return out.split('+')[0]


# Results that must agree between the two SDKs (rounded as recorded).
COMPARED = ('peak_c', 'min_c', 'hours_above_35', 'hours_below_5', 'heating_kwh', 'cooling_kwh',
            'infiltration_ach', 'vent_ach_mean', 'vent_ach_open_median', 'vent_ach_max')


def run_all(openstudio, chosen, epw_dir, jobs, keep):
    sdk = sdk_version(openstudio)
    with concurrent.futures.ThreadPoolExecutor(jobs) as pool:
        for t, res, error, _ in pool.map(lambda t: run_one_safe(openstudio, t, epw_dir, keep), chosen):
            if res is not None:
                res['sdk'] = sdk
            yield t, res, error


def run(openstudio, epw_dir, only, jobs, record, keep, compare_with=None):
    """Run the templates; with compare_with, run them again on a second SDK and record whether
    the results agree (results.also_run). --record without --compare-with drops also_run."""
    chosen = [t for t in templates() if not only or t['id'] in only]
    second = {}
    if compare_with:
        for t, res, error in run_all(compare_with, chosen, epw_dir, jobs, keep):
            second[t['id']] = res if not error else {'error': error}
    failed = False
    for t, res, error in run_all(openstudio, chosen, epw_dir, jobs, keep):
        if error:
            print(f"FAIL {t['id']}: {error}")
            failed = True
            continue
        problems = check_sane(t, res)
        other = second.get(t['id'])
        if other is not None:
            if 'error' in other:
                problems.append('second SDK: ' + other['error'])
            else:
                differ = [k for k in COMPARED if other.get(k) != res.get(k)]
                res['also_run'] = {'sdk': other['sdk'], 'energyplus': other['energyplus'],
                                   'same_results': not differ, 'severe_errors': other['severe_errors'],
                                   'compared': list(COMPARED)}
                if differ:
                    print(f"     {t['id']} differs on {other['sdk']}: " + ', '.join(f"{k} {res.get(k)} vs {other.get(k)}" for k in differ))
                if other['severe_errors']:
                    problems.append(f"second SDK {other['sdk']} reported a Severe error")
        print(f"{'FAIL' if problems else 'OK  '} {t['id']} {json.dumps(res, ensure_ascii=False)}")
        for p_ in problems:
            print('     ' + p_)
        failed |= bool(problems)
        if record and not problems:
            path = folder(t) / 'template.json'
            data = load_json(path)
            data['results'] = res
            write_json(path, data)
    if record:
        write_docs()
    return 1 if failed else 0


def main():
    p = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    sub = p.add_subparsers(dest='cmd', required=True)
    b = sub.add_parser('build')
    b.add_argument('--openstudio', required=True)
    r = sub.add_parser('run')
    r.add_argument('--openstudio', required=True)
    r.add_argument('--epw-dir', required=True)
    r.add_argument('--only', default='')
    r.add_argument('--jobs', type=int, default=3)
    r.add_argument('--record', action='store_true')
    r.add_argument('--keep', action='store_true', help='keep the run folders')
    r.add_argument('--compare-with', help='a second openstudio CLI (another SDK) whose results must agree')
    sub.add_parser('docs')
    a = p.parse_args()
    if a.cmd == 'build':
        build(a.openstudio)
    elif a.cmd == 'run':
        sys.exit(run(a.openstudio, a.epw_dir, set(filter(None, a.only.split(','))), a.jobs, a.record, a.keep,
                     a.compare_with))
    else:
        write_docs()


if __name__ == '__main__':
    main()
