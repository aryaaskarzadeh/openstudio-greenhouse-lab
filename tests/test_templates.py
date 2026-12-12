"""Check the template library: sourced data, catalog, workflows, recorded results and site ZIPs.

Runs without OpenStudio. The Ruby measure tests are tests/template_measures.rb, and the
simulations are run with templates/tools/build_templates.py run.
"""
import hashlib
import importlib.util
import json
import math
import re
import sys
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ROOT / 'templates'
DATA = TEMPLATES / 'data'
sys.path.insert(0, str(TEMPLATES / 'tools'))
import build_templates  # noqa: E402
from build_site import measure_files  # noqa: E402
import sync_data  # noqa: E402


def load(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def measure_arguments(folder):
    """{name: (type, [choices])} from a measure.xml."""
    xml = ET.fromstring((ROOT / 'measures' / folder / 'measure.xml').read_bytes())  # nosec B314: repository file
    out = {}
    for arg in xml.findall('arguments/argument'):
        choices = [c.findtext('value') for c in arg.findall('choices/choice')]
        model_dependent = arg.findtext('model_dependent') == 'true'
        out[arg.findtext('name')] = (arg.findtext('type'), [] if model_dependent else choices)
    return out


class DataTest(unittest.TestCase):
    """Every value in templates/data has a source, and the measures read the same values."""

    FILES = ('covers', 'crops', 'screens', 'infiltration', 'materials', 'geometries')

    def test_sources_are_https_and_used(self):
        for name in self.FILES:
            data = load(DATA / (name + '.json'))
            self.assertEqual(data['schema'], 1, name)
            sources = data['sources']
            self.assertTrue(sources, name)
            for key, src in sources.items():
                self.assertTrue(src['url'].startswith('https://'), (name, key))
                self.assertTrue(src['title'], (name, key))
            used = set(re.findall(r'"source(?:_id)?": "([^"]+)"', (DATA / (name + '.json')).read_text(encoding='utf-8')))
            used |= set(re.findall(r'"context_source": "([^"]+)"', (DATA / (name + '.json')).read_text(encoding='utf-8')))
            self.assertTrue(used, name)
            self.assertEqual(used - set(sources), set(), f'{name}: unknown source ids')

    def test_cover_layers_are_sourced_and_physical(self):
        covers = load(DATA / 'covers.json')
        layers = covers['layers']
        for lid, layer in layers.items():
            keys = {'glazing': sync_data.GLAZING_KEYS, 'gas': ('thickness_m',),
                    'simple': ('u_w_m2k', 'shgc', 'visible_transmittance')}[layer['type']]
            for key in keys:
                field = layer[key]
                self.assertIsInstance(field, dict, (lid, key))
                self.assertIn(field['source'], covers['sources'], (lid, key))
                self.assertIsInstance(field['value'], (int, float), (lid, key))
            if layer['type'] == 'glazing':
                v = {k: layer[k]['value'] for k in keys}
                v.update({k: x for k, x in layer.get('energyplus', {}).items() if k in keys})
                self.assertLessEqual(v['solar_transmittance'] + max(v['solar_reflectance_front'], v['solar_reflectance_back']), 1, lid)
                self.assertLessEqual(v['visible_transmittance'] + max(v['visible_reflectance_front'], v['visible_reflectance_back']), 1, lid)
                self.assertLessEqual(v['ir_transmittance'] + max(v['emissivity_front'], v['emissivity_back']), 1, lid)
                self.assertGreater(v['thickness_m'], 0)
                self.assertTrue(0 < v['conductivity_w_mk'] < 2, lid)
        for cover in covers['covers']:
            self.assertTrue(cover['name']['en'] and cover['name']['fa'])
            self.assertTrue(set(cover['layers']) <= set(layers), cover['id'])
            kinds = [layers[i]['type'] for i in cover['layers']]
            self.assertNotEqual(kinds[0], 'gas')
            self.assertNotEqual(kinds[-1], 'gas')
            for ref in cover['reference'].values():
                self.assertLessEqual(ref['min'], ref['max'])
                self.assertIn(ref['source'], covers['sources'])
        # Films: EnergyPlus ignores a layer's IR transmittance toward room and sky, so the model
        # enters them opaque with emissivity 1 - IR reflectance (see covers.json energyplus_note).
        for lid in ('pe_film_150', 'pe_film_100'):
            self.assertGreater(layers[lid]['ir_transmittance']['value'], 0.5)
            self.assertEqual(layers[lid]['energyplus']['ir_transmittance'], 0.0)
        self.assertIn('IR transmittance 0', covers['energyplus_note'])

    def test_crop_setpoints_come_from_cited_ranges(self):
        crops = load(DATA / 'crops.json')
        ids = [c['id'] for c in crops['crops']]
        self.assertEqual(len(ids), len(set(ids)))
        groups = {c['group'] for c in crops['crops']}
        self.assertEqual(groups, {'tomato_cucumber', 'leafy_greens', 'strawberry_flowers', 'home_sunspace'})
        for crop in crops['crops']:
            for key in ('day_c', 'night_c', 'ceiling_c'):
                if key in crop:
                    r = crop[key]
                    self.assertIn(r['source'], crops['sources'])
                    if 'min' in r and 'max' in r:
                        self.assertLessEqual(r['min'], r['max'], crop['id'])
            for name, sp in crop['setpoints'].items():
                if sp['value'] is None:
                    self.assertIsNone(sp['from'])
                    continue
                field, end = sp['from'].split('.')
                self.assertEqual(sp['value'], crop[field][end], (crop['id'], name))
            s = {k: v['value'] for k, v in crop['setpoints'].items()}
            self.assertLessEqual(s['heating_night_c'], s['heating_day_c'], crop['id'])
            self.assertLessEqual(s['heating_day_c'], s['vent_c'], crop['id'])

    def test_infiltration_is_the_cited_midpoint(self):
        data = load(DATA / 'infiltration.json')
        for c in data['classes']:
            lo, hi = c['range']
            self.assertIn(c['source'], data['sources'])
            if c['derived'] == 'midpoint':
                self.assertAlmostEqual(c['ach'], (lo + hi) / 2)
            else:
                self.assertEqual(lo, hi)
                self.assertEqual(c['ach'], lo)

    def test_screens_and_materials(self):
        screens = load(DATA / 'screens.json')
        for s in screens['screens']:
            self.assertLessEqual(s['solar_transmittance'] + s['solar_reflectance'], 1)
            self.assertIn(s['source'], screens['sources'])
        mats = load(DATA / 'materials.json')
        ids = {m['id'] for m in mats['materials']}
        for a in mats['assemblies'].values():
            self.assertTrue(set(a['layers']) <= ids)
        for m in mats['materials']:
            self.assertIn(m['source'], mats['sources'])

    def test_measure_choices_follow_the_data(self):
        data = load(ROOT / 'measures' / 'greenhouse_preset' / 'resources' / 'greenhouse_data.json')
        for folder, extra in (('greenhouse_geometry', []), ('greenhouse_preset', ['keep'])):
            args = measure_arguments(folder)
            self.assertEqual(args['cover'][1], extra + list(data['covers']), folder)
            self.assertEqual(args['infiltration'][1], extra + list(data['infiltration']), folder)
            crops = args['crop'][1]
            self.assertEqual([c for c in crops if c not in ('keep', 'none')], list(data['crops']), folder)
            self.assertEqual([c for c in args['screen'][1] if c not in ('keep', 'none')], list(data['screens']), folder)

    def test_measure_copies_are_current(self):
        self.assertEqual(sync_data.main(check=True), 0, 'run python templates/tools/sync_data.py')
        for name in ('greenhouse_data.json', 'greenhouse_presets.rb'):
            a, b = (ROOT / 'measures' / m / 'resources' / name for m in ('greenhouse_geometry', 'greenhouse_preset'))
            self.assertEqual(a.read_bytes(), b.read_bytes(), name)


class CatalogTest(unittest.TestCase):
    """templates/catalog.json, each template folder and its workflow.osw (CI-friendly OSW check)."""

    @classmethod
    def setUpClass(cls):
        cls.catalog = load(TEMPLATES / 'catalog.json')
        cls.templates = build_templates.templates()
        cls.tables = build_templates.tables()

    def test_catalog_matches_templates(self):
        self.assertTrue(8 <= len(self.templates) <= 12)
        self.assertEqual([t['id'] for t in self.catalog['templates']], [t['id'] for t in self.templates])
        for entry, t in zip(self.catalog['templates'], self.templates):
            self.assertRegex(t['slug'], r'^T\d{2}_[a-z0-9_]+$')
            self.assertTrue(t['slug'].startswith(t['id'] + '_'))
            osm = TEMPLATES / t['slug'] / (t['slug'] + '.osm')
            digest = hashlib.sha256(osm.read_bytes().replace(b'\r\n', b'\n')).hexdigest()
            self.assertEqual(entry['osm_sha256'], digest, 'run build_templates.py docs after a build')
            self.assertEqual(entry['results'], t.get('results'))
            for name in ('README.en.md', 'README.fa.md', 'preview.svg'):
                self.assertTrue((TEMPLATES / t['slug'] / name).is_file(), (t['id'], name))
            self.assertIn('<svg', (TEMPLATES / t['slug'] / 'preview.svg').read_text(encoding='utf-8'))

    def test_specification_fields(self):
        covers = {c['id'] for c in self.tables['covers']['covers']}
        crops = {c['id'] for c in self.tables['crops']['crops']}
        infil = {c['id'] for c in self.tables['infiltration']['classes']}
        users = set()
        for t in self.templates:
            users.update(t['users'])
            self.assertTrue(set(t['users']) <= {'architects', 'growers', 'researchers'})
            for lang in ('en', 'fa'):
                self.assertTrue(t['name'][lang] and t['summary'][lang] and t['climate']['label'][lang])
            self.assertTrue(t['climate']['url'].startswith('https://climate.onebuilding.org/'))
            self.assertTrue(t['climate']['file'].endswith('.epw'))
            self.assertTrue(t['sources'] and t['choices'])
            if t['form'] != 'studio':
                self.assertIn(t['cover'], covers)
                self.assertIn(t['crop'], crops)
                self.assertIn(t['infiltration'], infil)
                g = t['geometry']
                self.assertEqual((g['cover'], g['crop'], g['infiltration']), (t['cover'], t['crop'], t['infiltration']))
                geo_args = measure_arguments('greenhouse_geometry')
                self.assertTrue(set(g) <= set(geo_args), set(g) - set(geo_args))
        self.assertEqual(users, {'architects', 'growers', 'researchers'})
        forms = {t['form'] for t in self.templates}
        self.assertTrue({'lean_to', 'gable', 'quonset', 'gothic', 'venlo', 'studio'} <= forms)
        groups = {c['group'] for c in self.tables['crops']['crops'] if c['id'] in {t['crop'] for t in self.templates}}
        self.assertEqual(groups, {'tomato_cucumber', 'leafy_greens', 'strawberry_flowers', 'home_sunspace'})

    def test_no_local_paths(self):
        """Nothing machine-specific leaks into what is published: models, workflows, specs or READMEs."""
        local = re.compile(r'\b[A-Za-z]:[\\/]|/Users/|/home/|AppData', re.I)
        for t in self.templates:
            folder = TEMPLATES / t['slug']
            for path in (folder / (t['slug'] + '.osm'), folder / t['slug'] / 'workflow.osw', folder / 'template.json',
                         folder / 'README.en.md', folder / 'README.fa.md', folder / 'preview.svg'):
                text = path.read_text(encoding='utf-8')
                self.assertIsNone(local.search(text), f'{path.relative_to(ROOT)}: {local.search(text)}')
        self.assertIsNone(local.search((TEMPLATES / 'catalog.json').read_text(encoding='utf-8')))

    def test_models_are_saved_at_3_10(self):
        for t in self.templates:
            text = (TEMPLATES / t['slug'] / (t['slug'] + '.osm')).read_text(encoding='utf-8')
            self.assertRegex(text[:300], r'3\.10\.0;\s*!- Version Identifier', t['id'])
            self.assertNotIn('OS:WeatherFile,', text)
            for name in ('Zone Infiltration Current Density Air Change Rate', 'Zone Ventilation Current Density Air Change Rate'):
                self.assertIn(name, text)

    def test_workflows_are_valid_and_current(self):
        for t in self.templates:
            folder = TEMPLATES / t['slug']
            osw = load(folder / t['slug'] / 'workflow.osw')
            self.assertEqual(osw, build_templates.workflow(t), 'run build_templates.py build')
            self.assertEqual(osw['seed_file'], '../' + t['slug'] + '.osm')
            self.assertTrue((folder / t['slug'] / osw['seed_file']).resolve().is_file())
            self.assertEqual(osw['weather_file'], t['climate']['file'])
            self.assertEqual((folder / t['slug'] / osw['measure_paths'][0]).resolve(), (ROOT / 'measures').resolve())
            osm = (folder / (t['slug'] + '.osm')).read_text(encoding='utf-8')
            names = {f[1] for kind, f, _ in build_templates.osm_objects(osm)
                     if kind in ('OS:ThermalZone', 'OS:SubSurface', 'OS:Space')}
            for zone in t['greenhouse_zones']:
                self.assertIn(zone, names, t['id'])
            for step in osw['steps']:
                args = measure_arguments(step['measure_dir_name'])
                self.assertEqual(step['name'], build_templates.MEASURE_NAMES[step['measure_dir_name']])
                for key, value in step['arguments'].items():
                    self.assertIn(key, args, (t['id'], step['measure_dir_name'], key))
                    kind, choices = args[key]
                    if choices and kind == 'Choice':
                        self.assertIn(value, choices, (t['id'], key))
                    if kind == 'Boolean':
                        self.assertIsInstance(value, bool, (t['id'], key))
                    if kind == 'Double':
                        self.assertIsInstance(value, (int, float), (t['id'], key))
                    if kind == 'Integer':
                        self.assertIsInstance(value, int, (t['id'], key))
                for key in ('window', 'sunspace_zone'):
                    if key in step['arguments']:
                        self.assertIn(step['arguments'][key], names, (t['id'], key))
                for key in ('focus_zone', 'room_zone'):
                    value = step['arguments'].get(key)
                    if value and value not in ('Auto', 'None'):
                        self.assertIn(value, names, (t['id'], key))

    def test_template_one_is_studio_01(self):
        """T01 is site/Studio-01.osm saved at 3.10: same surfaces, windows and vertices."""
        def geometry(path):
            return sorted((s['kind'], s['name'], s['type'], tuple(s['verts']))
                          for s in build_templates.surfaces(path.read_text(encoding='utf-8')))
        t01 = next(t for t in self.templates if t['id'] == 'T01')
        self.assertEqual(geometry(TEMPLATES / t01['slug'] / (t01['slug'] + '.osm')), geometry(ROOT / 'site' / 'Studio-01.osm'))
        studio = (ROOT / 'site' / 'Studio-01.osm').read_text(encoding='utf-8')
        mine = (TEMPLATES / t01['slug'] / (t01['slug'] + '.osm')).read_text(encoding='utf-8')
        for needle in ('Studio floor infiltration', 'Sunspace floor infiltration', 'Concrete topping 100 mm', 'Roof Glass', 'East Vent'):
            self.assertIn(needle, studio)
            self.assertIn(needle, mine)
        settings = load(ROOT / 'site' / 'studio-settings.json')
        for step, example in zip(t01['workflow'], settings):
            for key, value in example.items():
                self.assertEqual(step['arguments'][key], value)

    def test_recorded_results_are_sane(self):
        for t in self.templates:
            res = t.get('results')
            self.assertIsNotNone(res, t['id'] + ' has no results: run build_templates.py run --record')
            self.assertEqual(build_templates.check_sane(t, res), [], t['id'])
            self.assertEqual(res['severe_errors'], 0)
            # Written by build_templates.py run --compare-with (the second SDK).
            self.assertTrue(res['also_run']['same_results'], t['id'])
            self.assertEqual(res['also_run']['compared'], list(build_templates.COMPARED))
            self.assertEqual(res['also_run']['severe_errors'], 0)
            self.assertEqual({res['sdk'], res['also_run']['sdk']}, {'3.11.0', '3.10.0'})
            self.assertLess(res['min_c'], res['peak_c'])
            if t.get('geometry', {}).get('hvac') == 'ideal_heating':
                crop = next(c for c in self.tables['crops']['crops'] if c['id'] == t['crop'])
                night = crop['setpoints']['heating_night_c']['value']
                self.assertGreaterEqual(res['min_c'], night - 0.5, t['id'])
                self.assertGreater(res['heating_kwh'], 0, t['id'])
        studio = next(t for t in self.templates if t['id'] == 'T01')['results']
        self.assertEqual((studio['peak_c'], studio['hours_above_35']), (58.7, 735))  # the tutorial's numbers
        self.assertEqual(studio['other_zones']['Studio']['heating_kwh'], 2242)

    def test_readmes_are_bilingual(self):
        for t in self.templates:
            en = (TEMPLATES / t['slug'] / 'README.en.md').read_text(encoding='utf-8')
            fa = (TEMPLATES / t['slug'] / 'README.fa.md').read_text(encoding='utf-8')
            self.assertIn(t['name']['en'], en)
            self.assertIn(t['name']['fa'], fa)
            self.assertIn(t['climate']['url'], en)
            self.assertIn('openstudio run -w', fa)
            self.assertNotRegex(fa.split('## ')[1], r'\d,\d')  # Persian digits and separators in the tables


class SiteZipTest(unittest.TestCase):
    """build_site.py publishes one ZIP per template, the previews and the catalog."""

    @classmethod
    def setUpClass(cls):
        from build_site import build_templates as build_site_templates
        cls.tmp = TemporaryDirectory()
        cls.out = Path(cls.tmp.name)
        build_site_templates(ROOT, cls.out)
        cls.templates = build_templates.templates()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_zip_per_template(self):
        index = load(self.out / 'templates' / 'index.json')
        self.assertEqual(index, load(TEMPLATES / 'catalog.json'))
        for t in self.templates:
            slug = t['slug']
            self.assertTrue((self.out / 'templates' / (slug + '.svg')).is_file())
            with zipfile.ZipFile(self.out / 'templates' / (slug + '.zip')) as z:
                self.assertIsNone(z.testzip())
                names = set(z.namelist())
                osm = z.read(f'{slug}/{slug}.osm')
                self.assertEqual(hashlib.sha256(osm).hexdigest(), next(e for e in index['templates'] if e['id'] == t['id'])['osm_sha256'])
                osw = json.loads(z.read(f'{slug}/{slug}/workflow.osw'))
                self.assertNotIn('measure_paths', osw)
                for step in osw['steps']:
                    for f in ('measure.rb', 'measure.xml'):
                        self.assertIn(f"{slug}/{slug}/measures/{step['measure_dir_name']}/{f}", names)
                packed = {n.split('/measures/', 1)[1] for n in names if '/measures/' in n}
                for m in {n.split('/')[0] for n in packed}:
                    # Only measure.xml and the files its manifest lists, never stray local files.
                    self.assertEqual({n for n in packed if n.startswith(m + '/')}, {f'{m}/{f}' for f in measure_files(ROOT, m)})
                for m in ('greenhouse_geometry', 'greenhouse_preset'):
                    self.assertIn(f'{slug}/{slug}/measures/{m}/resources/greenhouse_data.json', names)
                for f in ('README.en.md', 'README.fa.md', 'template.json', 'preview.svg', 'LICENSE', 'THIRD_PARTY_NOTICES.md'):
                    self.assertIn(f'{slug}/{f}', names)
                self.assertFalse(any(n.endswith(('.epw', '.sql', '.idf')) for n in names))
                self.assertTrue(all(i.date_time == (2026, 1, 1, 0, 0, 0) for i in z.infolist()))

    def test_malicious_workflow_is_rejected(self):
        import shutil
        from build_site import build_templates as build_site_templates
        t = self.templates[1]
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(TEMPLATES / t['slug'], root / 'templates' / t['slug'])
            catalog = load(TEMPLATES / 'catalog.json')
            catalog['templates'] = [e for e in catalog['templates'] if e['id'] == t['id']]
            (root / 'templates' / 'catalog.json').write_text(json.dumps(catalog), encoding='utf-8')
            shutil.copytree(ROOT / 'measures', root / 'measures')
            for name in ('LICENSE', 'THIRD_PARTY_NOTICES.md'):
                shutil.copyfile(ROOT / name, root / name)
            osw_path = root / 'templates' / t['slug'] / t['slug'] / 'workflow.osw'
            (root / 'out').mkdir()
            for evil in ('../..', '../../templates', 'greenhouse_preset/../../x', 'not_a_measure'):
                osw = load(osw_path)
                osw['steps'][0]['measure_dir_name'] = evil
                osw_path.write_text(json.dumps(osw), encoding='utf-8')
                with self.assertRaises(ValueError, msg=evil):
                    build_site_templates(root, root / 'out')
            # A stray file in a measure folder is never packed.
            (root / 'measures' / 'greenhouse_preset' / 'notes.txt').write_text('local', encoding='utf-8')
            self.assertNotIn('notes.txt', measure_files(root, 'greenhouse_preset'))

    def test_release_check_accepts_only_catalogued_models(self):
        spec = importlib.util.spec_from_file_location('build_release', ROOT / 'tools' / 'releases' / 'build_release.py')
        release = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(release)
        from build_site import STUDIO_HASH, template_hashes
        hashes = template_hashes(ROOT)
        t = self.templates[1]
        path = f"templates/{t['slug']}/{t['slug']}.osm"
        good = (ROOT / path).read_bytes()
        for data, ok in ((good, True), (good + b'\n', False)):
            archive = self.out / 'check.zip'
            with zipfile.ZipFile(archive, 'w') as z:
                z.writestr('openstudio-greenhouse-lab/' + path, data)
            if ok:
                release.check_safe(archive, STUDIO_HASH, hashes)
            else:
                with self.assertRaises(SystemExit):
                    release.check_safe(archive, STUDIO_HASH, hashes)
        with zipfile.ZipFile(archive, 'w') as z:
            z.writestr('openstudio-greenhouse-lab/templates/T99_x/T99_x.osm', good)
        with self.assertRaises(SystemExit):
            release.check_safe(archive, STUDIO_HASH, hashes)


if __name__ == '__main__':
    unittest.main()
