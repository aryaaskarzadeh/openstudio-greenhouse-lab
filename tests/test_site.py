"""Check the exact static deployment and the downloadable native measures."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from build_site import build, local_metadata


ROOT = Path(__file__).resolve().parents[1]


class SiteTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name)
        build(None, None, self.out)

    def test_metadata_rejects_entities_and_oversize(self):
        path = self.out / 'measure.xml'
        for raw in (b'<!DOCTYPE x [<!ENTITY a SYSTEM "file:///test">]><x>&a;</x>',
                    b'<x/>\x00', b'x' * 256001):
            path.write_bytes(raw)
            with self.assertRaises(ValueError):
                local_metadata(path)

    def test_illustrated_docs_and_search(self):
        guide = (self.out/'guide.html').read_text(encoding='utf-8')
        self.assertEqual(guide.count('class="enlarge"'), 6)
        for file in ('guide.md', 'guide-fa.md'):
            content = (self.out/file).read_text(encoding='utf-8')
            self.assertEqual(content.count('!['), 6)
            self.assertEqual(content.count('## '), 7)
            self.assertIn(content, (self.out/'llms-full.txt').read_text(encoding='utf-8'))
        for family in ('geist-latin', 'geist-mono-latin'):
            self.assertEqual((self.out/(family+'.woff2')).read_bytes()[:4], b'wOF2')
        self.assertIn('SIL OPEN FONT LICENSE', (self.out/'geist-OFL.txt').read_text(encoding='utf-8'))
        from html import unescape
        for file in ('guide.html','index.html','csv.html'):
            page = (self.out/file).read_text(encoding='utf-8')
            self.assertIn('href="dimah.css"', page)
            entries = json.loads(unescape(page.split('<template id="catalog">')[1].split('</template>')[0]))
            self.assertEqual(len(entries),80)  # Geometry and Preset share 7 inputs: one entry each
            for key, label, fa, help_text in entries:
                self.assertIn('id="arg-'+key+'"',guide)
                self.assertTrue(label and fa and help_text)
        self.assertNotIn('C:/Users/', guide)

    def test_hardened_static_reports(self):
        for name in ('review.html','annual.html','demo.html'):
            text=(self.out/name).read_text(encoding='utf-8')
            policy=text.split('Content-Security-Policy" content="')[1].split('"')[0]
            self.assertNotIn('unsafe-inline',policy)
            self.assertIn("connect-src 'none'",policy)
            for block in re.findall(r'<(?:script|style)(?: [^>]*)?>(.*?)</(?:script|style)>',text,re.S):
                self.assertIn(base64.b64encode(hashlib.sha256(block.encode()).digest()).decode(),policy)

    def test_demo_pair(self):
        home=(self.out/'index.html').read_text(encoding='utf-8')
        self.assertIn('58.7 °C',home)
        self.assertIn('35.2 °C',home)
        self.assertIn('735 h',home)
        self.assertIn('531 h',home)
        configs=[json.loads(re.sub('<[^>]+>','',s)) for s in re.findall('<pre[^>]*>(.*?)</pre>',home,re.S)]
        self.assertEqual([x.pop('start_date') for x in configs],['06-01','03-01'])
        self.assertEqual(configs[0],configs[1])

    def test_links_and_demo(self):
        page = (self.out / 'index.html').read_text(encoding='utf-8')
        self.assertNotIn('filePick', page)
        self.assertIn('href="/docs/quickstart', page)
        self.assertNotIn('href="guide.html', page)
        guide = (self.out / 'guide.html').read_text(encoding='utf-8')
        self.assertEqual(guide.count('class="panel"'), 6)
        self.assertIn('Export hourly CSV', guide)
        for file in ('index.html', 'guide.html', 'csv.html'):
            self.check_links(file)
        self.check_demo()

    def test_installer_and_creator_footer(self):
        home = (self.out/'index.html').read_text(encoding='utf-8')
        self.assertIn('id="install"', home)
        self.assertIn('uv run https://greenhouselab.dev/install.py', home)
        self.assertIn('Repeat downloads are counted.', home)
        self.assertIn('connect-src https://api.github.com/repos/aryaaskarzadeh/openstudio-greenhouse-lab/releases;', home)
        for name in ('index.html', 'guide.html', 'csv.html', 'review.html', 'annual.html'):
            page = (self.out/name).read_text(encoding='utf-8')
            self.assertEqual(page.count('<footer class="site-footer">'), 1)
            self.assertIn('آریا عسکرزاده">Arya Askarzadeh</a>', page)
            self.check_links(name)
            if name != 'index.html':
                self.assertIn("connect-src 'none'", page)

    def test_build_on_custom_domain(self):
        destination = self.out / 'migration'
        with patch.dict(os.environ, {'GREENHOUSE_LAB_SITE_URL': 'https://lab.example.org/'}):
            build(None, None, destination)
        for name in ('index.html', 'guide.html', 'guide-fa.md', 'guide.md', 'START.txt', 'llms.txt', 'llms-full.txt', 'ui.js'):
            text = (destination/name).read_text(encoding='utf-8')
            self.assertIn('https://lab.example.org', text)
            self.assertNotIn('https://greenhouselab.dev', text)
        self.assertEqual((destination/'install.py').read_bytes(), (self.out/'install.py').read_bytes())

    def test_bilingual_lessons_and_local_assets(self):
        home = (self.out / 'index.html').read_text(encoding='utf-8')
        guide = (self.out / 'guide.html').read_text(encoding='utf-8')
        self.assertIn('id="learn"', home)
        self.assertIn('src="guide.js"', guide)
        self.assertIn("font-src 'self'", guide)
        self.assertEqual((self.out / 'vazirmatn.woff2').read_bytes()[:4], b'wOF2')
        self.assertIn('SIL OPEN FONT LICENSE', (self.out / 'OFL.txt').read_text(encoding='utf-8'))
        ids = re.findall(r' id="([^"]+)"', guide)
        self.assertEqual(len(ids), len(set(ids)))
        for number in range(1, 7):
            self.assertIn(f'href="/docs/quickstart#step{number}"', home)
            self.assertIn(f'href="#step{number}"', guide)
            chapter = guide.split(f'id="step{number}"', 1)[1].split('</section>', 1)[0]
            self.assertEqual(chapter.count('<li data-fa='), 3)
            for item in ('<summary data-fa=', 'class="verify"', 'type="checkbox"', 'class="panel"'):
                self.assertIn(item, chapter)
        for key in ('gross', 'clear', 'fraction', 'count', 'done', 'inputs'):
            self.assertIn(key, ids)

    def check_links(self, file):
        page = (self.out / file).read_text(encoding='utf-8')
        for link in re.findall(r'(?:src|href)="([^"]+)"', page):
            if link.startswith('#'):
                self.assertIn('id="' + link[1:] + '"', page)
            elif re.match(r'/(?:fa)?(?:$|[#/]|docs(?:[/#]|$))', link):
                continue  # a route of the Next.js site, not a file in site-dist
            elif not link.startswith('https://github.com/'):
                path, _, anchor = link.partition('#')
                self.assertTrue((self.out / path).is_file(), link)
                if anchor:
                    self.assertIn('id="' + anchor + '"', (self.out / path).read_text(encoding='utf-8'))

    def check_demo(self):
        demo = (self.out / 'review.html').read_text(encoding='utf-8')
        self.assertIn('Studio 01', demo)
        self.assertNotIn('__GREENHOUSE_DATA__', demo)
        data = json.loads(demo.split('const data=')[1].split(';\n')[0])
        period, = data['periods']
        self.assertEqual(len(period['dates']), 72)
        self.assertEqual(len(period['zones']), 2)
        self.assertGreater(max(period['zones'][0]['temp']), data['high'])
        self.assertNotIn('C:\\Users\\', demo)
        # The Next.js site in web/ is deployed; it copies site-dist beside its pages
        # and replaces the old landing and guide, whose URLs redirect to the docs.
        vercel = json.loads((ROOT / 'vercel.json').read_text())
        self.assertEqual(vercel['outputDirectory'], 'web/out')
        self.assertTrue(vercel['buildCommand'].startswith('python3 build_site.py && '))
        moved = {r['source']: r['destination'] for r in vercel['redirects'] if 'has' not in r}
        self.assertEqual(moved['/guide.html'], '/docs/quickstart')
        headers = {h['key']: h['value'] for rule in vercel['headers'] if rule['source'] == '/(.*)' for h in rule['headers']}
        csp = headers['Content-Security-Policy']
        for directive in ("object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"):
            self.assertIn(directive, csp)
        # The static export needs inline scripts, so script-src allows 'unsafe-inline' but only same-origin files.
        self.assertIn("script-src 'self' 'unsafe-inline'", csp)
        self.assertNotIn('unsafe-eval', csp)
        self.assertNotIn('preload', headers['Strict-Transport-Security'])

    def test_annual_and_short_report_are_same_simulation(self):
        def period(page):
            html = (self.out / page).read_text(encoding='utf-8')
            self.assertIn('id="loadZone"', html)
            self.assertIn('id="rangeLink"', html)
            self.assertNotIn('__START_FA__', html)
            return json.loads(html.split('const data=')[1].split(';\n')[0])['periods'][0]
        full, brief = period('annual.html'), period('review.html')
        self.assertEqual(len(set(full['dates'])), 8760)
        i = full['dates'].index(brief['dates'][0])
        for key in ('dates','outside'):
            self.assertEqual(full[key][i:i+72], brief[key])
        for a,b in zip(full['zones'], brief['zones']):
            self.assertEqual(a['name'],b['name'])
            for key, series in b.items():
                if isinstance(series, list) and len(series)==72:
                    self.assertEqual(a[key][i:i+72], series)
        room = full['zones'][full['room']]
        self.assertAlmostEqual(sum(room['heat']), 2242.35, places=2)
        self.assertAlmostEqual(sum(room['cool']), 537.41, places=2)
        self.assertEqual(sum(full['zones'][full['focus']]['heat']), 0)

    def test_zip_uses_only_public_measure_files(self):
        names = {'LICENSE', 'persian_sunspace_retrofit/resources/retrofit.rb'}
        for folder in ('greenhouse_geometry', 'greenhouse_preset'):
            names.update({folder + '/resources/greenhouse_data.json', folder + '/resources/greenhouse_presets.rb'})
        for folder in ('greenhouse_performance_report', 'greenhouse_window_control', 'persian_sunspace_retrofit', 'greenhouse_doctor',
                       'greenhouse_geometry', 'greenhouse_preset'):
            names.update({folder + '/measure.rb', folder + '/measure.xml'})
        with ZipFile(self.out / 'Greenhouse-Lab-OpenStudio-Measures.zip') as archive:
            self.assertIsNone(archive.testzip())
            self.assertCountEqual(archive.namelist(), names | {'START.txt', 'Studio-01.osm', 'measures.json'})
            for member in ('START.txt', 'Studio-01.osm', 'measures.json'):
                self.assertEqual(archive.read(member), (self.out/member).read_bytes())
            for name in names:
                src = ROOT if name == 'LICENSE' else ROOT / 'measures'
                # The ZIP stores LF line endings whatever the checkout uses.
                self.assertEqual(archive.read(name), (src / name).read_bytes().replace(b'\r\n', b'\n'))

    def test_served_doctor_and_explainer(self):
        from importlib.util import module_from_spec, spec_from_file_location
        from persian_sunspace.installer import UIDS
        loaded = {}
        for name in ('openstudio.py', 'explain.py'):
            body = (self.out / name).read_bytes()
            self.assertEqual(hashlib.sha256(body).hexdigest(), (self.out / (name + '.sha256')).read_text().split()[0])
            spec = spec_from_file_location('served_' + name[:-3], self.out / name)
            loaded[name] = module_from_spec(spec)
            spec.loader.exec_module(loaded[name])
        shipped = loaded['openstudio.py'].MEASURES
        self.assertEqual(set(shipped), set(UIDS))
        for folder, info in shipped.items():
            xml = local_metadata(ROOT / 'measures' / folder / 'measure.xml')
            self.assertEqual((info['uid'], info['version_id']), (UIDS[folder], xml.findtext('version_id')))
        rules = json.loads(loaded['explain.py'].RULES_JSON)
        self.assertEqual(rules, json.loads((ROOT / 'persian_sunspace/eplus_err_rules.json').read_text(encoding='utf-8')))
        result = loaded['explain.py'].explain(ROOT / 'tests/fixtures/err/fatal-weather.err')
        self.assertEqual(result['first_problem']['rule'], 'weather-file-missing')

    def test_agent_reference_and_sample(self):
        meta = json.loads((self.out/'measures.json').read_text(encoding='utf-8'))
        ref = (self.out/'llms-full.txt').read_text(encoding='utf-8')
        guide = (self.out/'guide.html').read_text(encoding='utf-8')
        self.assertNotIn('<!-- INPUTS -->', guide)
        self.assertEqual([len(x['arguments']) for x in meta['steps']], [28, 16, 9, 4, 20, 10])
        self.assertEqual(guide.count('class="field"'), 87)
        for step in meta['steps']:
            self.assertIn(step['measure_dir_name'], ref)
            for field in step['arguments']:
                self.assertIn(field['name'], ref)
                self.assertTrue(field['description'])
                if field['model_dependent']:
                    self.assertNotIn('choices',field)
        osm = (self.out/'Studio-01.osm').read_text(encoding='utf-8')
        self.assertNotIn('OS:WeatherFile,',osm)
        self.assertNotIn('Users',osm)
        self.assertEqual(osm.count('OS:ThermalZone,'),2)
        self.assertIn('East Vent',osm)
        self.assertIn('Roof Glass',osm)
        self.assertIn('Skylight',osm)
        for needle in ('Studio floor infiltration','Sunspace floor infiltration','Concrete topping 100 mm','OS:Site:GroundTemperature:BuildingSurface'):
            self.assertIn(needle,osm)
        d = json.loads((ROOT/'site/study.json').read_text(encoding='utf-8'))['periods'][0]
        self.assertEqual(d['dates'][38], '03-18 14:00')
        self.assertAlmostEqual(d['zones'][0]['temp'][38],58.67323)
        self.assertEqual(d['zones'][0]['allowed'][38],0)
        self.assertEqual(d['zones'][1]['band'],[20,28])

    def test_local_report_integrity(self):
        js = (self.out / 'lab.js').read_text(encoding='utf-8')
        page = (self.out / 'csv.html').read_text(encoding='utf-8')
        self.assertIn("connect-src 'none'", page)
        template, _ = json.JSONDecoder().raw_decode(js.split('window.labTemplate=', 1)[1])
        self.assertEqual(template.count('__GREENHOUSE_DATA__'), 1)
        self.assertIn('type="application/json" id="results">__GREENHOUSE_DATA__</script>', template)
        script = template.split('<script>', 1)[1].split('</script>', 1)[0]
        self.assertNotIn('__GREENHOUSE_DATA__', script)
        for mode in ('true', 'false'):
            code = script.replace('__START_FA__', mode).encode()
            digest = base64.b64encode(hashlib.sha256(code).digest()).decode()
            self.assertIn("'sha256-" + digest + "'", page)
        self.assertIn('Copyright (c) 2026 dimah\n', (self.out / 'notices.txt').read_text(encoding='utf-8'))
