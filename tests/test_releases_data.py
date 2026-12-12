"""web/data/releases.json carries our own latest release for the Downloads page."""
import json
from pathlib import Path
import re
import unittest

DATA = Path(__file__).resolve().parents[1] / 'web' / 'data' / 'releases.json'
HEX64 = re.compile(r'[0-9a-f]{64}')


class ReleasesDataTest(unittest.TestCase):
    def test_greenhouse_lab_entry(self):
        data = json.loads(DATA.read_text(encoding='utf-8'))
        gl = data['greenhouse_lab']
        self.assertTrue(gl['tag'].startswith('v'))
        self.assertRegex(gl['date'], r'^\d{4}-\d{2}-\d{2}$')
        self.assertTrue(gl['page'].startswith('https://github.com/'))
        self.assertTrue(gl['assets'])
        for asset in gl['assets']:
            self.assertGreater(asset['size'], 0, asset['name'])
            self.assertTrue(asset['url'].startswith('https://'), asset['name'])
            if asset['sha256']:
                self.assertRegex(asset['sha256'], HEX64, asset['name'])

    def test_existing_products_kept(self):
        data = json.loads(DATA.read_text(encoding='utf-8'))
        self.assertEqual(set(data['products']), {'app', 'sdk', 'sketchup', 'energyplus'})


if __name__ == '__main__':
    unittest.main()
