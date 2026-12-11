"""Check the exact static deployment and the downloadable native measures."""
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from build_site import build


ROOT = Path(__file__).resolve().parents[1]


class SiteTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name)
        build(None, None, self.out)

    def test_links_and_demo(self):
        page = (self.out / 'index.html').read_text(encoding='utf-8')
        for link in re.findall(r'(?:src|href)="([^"]+)"', page):
            if link.startswith('#'):
                self.assertIn('id="' + link[1:] + '"', page)
            elif not link.startswith('https://github.com/'):
                self.assertTrue((self.out / link).is_file(), link)
        demo = (self.out / 'review.html').read_text(encoding='utf-8')
        self.assertIn('Synthetic example', demo)
        self.assertNotIn('__GREENHOUSE_DATA__', demo)
        data = json.loads(demo.split('const data=')[1].split(';\n')[0])
        period, = data['periods']
        self.assertEqual(len(period['dates']), 72)
        self.assertEqual(len(period['zones']), 3)
        self.assertGreater(max(period['zones'][0]['temp']), data['high'])
        self.assertNotIn('C:\\Users\\', demo)
        self.assertEqual(json.loads((ROOT / 'vercel.json').read_text())['outputDirectory'], 'site-dist')

    def test_zip_uses_only_public_measure_files(self):
        names = {'LICENSE', 'persian_sunspace_retrofit/resources/retrofit.rb'}
        for folder in ('greenhouse_performance_report', 'greenhouse_window_control', 'persian_sunspace_retrofit'):
            names.update({folder + '/measure.rb', folder + '/measure.xml'})
        with ZipFile(self.out / 'Greenhouse-Lab-OpenStudio-Measures.zip') as archive:
            self.assertIsNone(archive.testzip())
            self.assertCountEqual(archive.namelist(), names)
            for name in names:
                src = ROOT if name == 'LICENSE' else ROOT / 'measures'
                self.assertEqual(archive.read(name), (src / name).read_bytes())
