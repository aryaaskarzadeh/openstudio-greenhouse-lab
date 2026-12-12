"""web/data/weather/stations.json, the index of the Weather files page.

Checks the schema, that every link is https on an allow-listed official host,
that the climate explorer's cities and Iran's provincial capitals are there,
and that no weather file itself is kept in the repository.
"""
import importlib.util
import json
import re
import unittest
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'web' / 'data' / 'weather' / 'stations.json'
WORLD = ROOT / 'web' / 'data' / 'world' / 'index.json'
SCRIPT = ROOT / 'tools' / 'weather' / 'build_index.py'

# Official sources only. The site links to them and hosts no copies.
ALLOWED_HOSTS = {'climate.onebuilding.org'}
PERIODS = {'2011-2025', '2009-2023', '2007-2021', '2004-2018', 'all'}
REGIONS = {'africa', 'asia', 'south-america', 'north-america', 'pacific', 'europe'}
FILES = {'epw', 'ddy', 'stat', 'clm', 'wea', 'pvsyst', 'rain'}
IRAN_PROVINCES = 31

STATION_KEYS = {
    'id': str, 'name': dict, 'country': str, 'country_name': dict, 'province': (dict, type(None)),
    'region': str, 'explorer': (str, type(None)), 'station': str, 'wmo': str, 'lat': (int, float),
    'lon': (int, float), 'tz': (int, float), 'elevation': (int, float), 'files': list, 'epw_bytes': int,
    'climate_zone': (str, type(None)), 'koppen': (str, type(None)), 'hdd18': (int, type(None)),
    'cdd18': (int, type(None)), 'heating_db': (int, float, type(None)), 'cooling_db': (int, float, type(None)),
    'zip_bytes': int, 'page': str, 'downloads': list,
}


def load():
    return json.loads(DATA.read_text(encoding='utf-8'))


class WeatherIndexTest(unittest.TestCase):
    def assert_official(self, url, where):
        parts = urlsplit(url)
        self.assertEqual(parts.scheme, 'https', f'{where}: {url}')
        self.assertIn(parts.hostname, ALLOWED_HOSTS, f'{where}: {url}')
        self.assertFalse(parts.username or parts.password or parts.port or parts.query or parts.fragment, f'{where}: {url}')

    def test_top_level(self):
        data = load()
        self.assertEqual(data['schema'], 1)
        self.assertEqual(data['dataset'], 'TMYx')
        self.assertRegex(data['checked'], r'^\d{4}-\d{2}-\d{2}$')
        source = data['source']
        self.assert_official(source['url'], 'source')
        self.assertIn('Lawrie', source['citation'])
        self.assertIn('Crawley', source['citation'])
        self.assertIn('no copies', source['terms'])

    def test_stations_schema(self):
        stations = load()['stations']
        ids = [s['id'] for s in stations]
        self.assertEqual(len(ids), len(set(ids)), 'duplicate station id')
        for s in stations:
            sid = s.get('id', '?')
            self.assertEqual(set(s), set(STATION_KEYS), sid)
            for key, kind in STATION_KEYS.items():
                self.assertIsInstance(s[key], kind, f'{sid}.{key}')
            self.assertRegex(sid, r'^[a-z0-9]+(-[a-z0-9]+)*$')
            for field in ('name', 'country_name') + (('province',) if s['province'] else ()):
                self.assertEqual(set(s[field]), {'en', 'fa'}, f'{sid}.{field}')
                self.assertTrue(s[field]['en'] and s[field]['fa'], f'{sid}.{field}')
                self.assertRegex(s[field]['fa'], r'[؀-ۿ]', f'{sid}.{field} is not Persian')
            self.assertRegex(s['country'], r'^[A-Z]{3}$')
            self.assertIn(s['region'], REGIONS, sid)
            self.assertTrue(-90 <= s['lat'] <= 90 and -180 <= s['lon'] <= 180, sid)
            self.assertTrue(-500 < s['elevation'] < 6000, sid)
            self.assertTrue(-12 <= s['tz'] <= 14, sid)
            self.assertIn('epw', s['files'], sid)
            self.assertLessEqual(set(s['files']), FILES, sid)
            self.assertGreater(s['zip_bytes'], 100_000, sid)
            self.assertGreater(s['epw_bytes'], 1_000_000, sid)
            if s['climate_zone'] is not None:
                self.assertRegex(s['climate_zone'], r'^[0-8][ABC]?$', sid)
            if s['koppen'] is not None:
                self.assertRegex(s['koppen'], r'^[A-E][A-Za-z]{1,2}$', sid)
            if s['heating_db'] is not None and s['cooling_db'] is not None:
                self.assertLess(s['heating_db'], s['cooling_db'], sid)

    def test_every_url_is_official_https(self):
        for s in load()['stations']:
            self.assert_official(s['page'], s['id'])
            self.assertTrue(s['downloads'], s['id'])
            periods = [d['period'] for d in s['downloads']]
            self.assertEqual(len(periods), len(set(periods)), s['id'])
            self.assertLessEqual(set(periods), PERIODS, s['id'])
            base = s['page'].rsplit('/', 1)[0] + '/'
            for d in s['downloads']:
                self.assertEqual(set(d), {'period', 'url'}, s['id'])
                self.assert_official(d['url'], s['id'])
                self.assertTrue(d['url'].startswith(base), f"{s['id']}: {d['url']}")
                suffix = '_TMYx.zip' if d['period'] == 'all' else f"_TMYx.{d['period']}.zip"
                self.assertTrue(d['url'].endswith(suffix), d['url'])

    def test_newest_period_first(self):
        order = ['2011-2025', '2009-2023', '2007-2021', '2004-2018', 'all']
        for s in load()['stations']:
            periods = [d['period'] for d in s['downloads']]
            self.assertEqual(periods, sorted(periods, key=order.index), s['id'])

    def test_coverage(self):
        stations = load()['stations']
        ids = {s['id'] for s in stations}
        world = {c['key'] for c in json.loads(WORLD.read_text(encoding='utf-8'))['cities']}
        self.assertLessEqual(world, ids, 'every climate explorer city has a weather card')
        explorer = {s['explorer'] for s in stations if s['explorer']}
        self.assertEqual(explorer, world)
        provinces = {s['province']['en'] for s in stations if s['country'] == 'IRN'}
        self.assertEqual(len(provinces), IRAN_PROVINCES, 'one station or more in every Iranian province')

    def test_script_matches_data(self):
        spec = importlib.util.spec_from_file_location('build_index', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual([s[0] for s in module.STATIONS], [s['id'] for s in load()['stations']])
        self.assertTrue(module.BASE.startswith('https://'))
        self.assertIn(urlsplit(module.BASE).hostname, ALLOWED_HOSTS)

    def test_no_weather_files_in_repository(self):
        heavy = re.compile(r'\.(epw|ddy|stat|clm|wea|pvsyst|rain)$', re.I)
        for folder in ('web/static', 'web/data', 'web/public'):
            root = ROOT / folder
            if root.exists():
                found = [p for p in root.rglob('*') if heavy.search(p.name)]
                self.assertEqual(found, [], f'weather files are linked, not hosted: {found[:3]}')


if __name__ == '__main__':
    unittest.main()
