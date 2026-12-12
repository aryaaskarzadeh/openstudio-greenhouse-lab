"""Every element id the scripts use exists in index.html, and the shell and report export stay consistent."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "persian_sunspace" / "web"


class UiIds(unittest.TestCase):
    html = (WEB / "index.html").read_text(encoding="utf-8")
    ids = set(re.findall(r'\bid="([^"]+)"', html))

    def used(self, name):
        text = (WEB / name).read_text(encoding="utf-8")
        found = set(re.findall(r"\$\('([\w-]+)'\)", text)) | set(re.findall(r"getElementById\('([\w-]+)'\)", text))
        return found

    def test_app_js_ids_exist(self):
        self.assertEqual(self.used("app.js") - self.ids, set())

    def test_shell_js_ids_exist(self):
        self.assertEqual(self.used("shell.js") - self.ids, set())

    def test_ids_are_unique(self):
        all_ids = re.findall(r'\bid="([^"]+)"', self.html)
        self.assertEqual(len(all_ids), len(set(all_ids)))

    def test_each_nav_view_has_a_section(self):
        for view in re.findall(r'data-view="(\w+)"', self.html):
            self.assertIn('id="view-%s"' % view, self.html)

    def test_logo_is_inline_brand_green(self):
        self.assertIn('fill="#13694a"', self.html)

    def test_no_inline_event_handlers_or_remote_scripts(self):
        self.assertNotRegex(self.html, r"\son\w+=")
        self.assertNotRegex(self.html, r'src="https?://')

    def test_shell_script_loads_after_app(self):
        self.assertLess(self.html.index('/app.js'), self.html.index('/shell.js'))


if __name__ == "__main__":
    unittest.main()
