"""OpenStudio Application must list the report by its <title>, not as "Custom Report 1".

The App's Results Summary (ResultsTabView.cpp, populateComboBox) loads each
report into a QDomDocument, an XML parser, then reads the text between
"<title>" and "</title>" of the parsed document. A page that is not
well-formed XML yields no title, so the App falls back to "Custom Report N".
This test parses the report template the same way, with a strict XML parser.
"""
import json
import re
import textwrap
import unittest
import xml.dom.minidom
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MEASURE = ROOT / "measures" / "greenhouse_performance_report" / "measure.rb"
TITLE = "Greenhouse Lab Performance Report"


def report(data):
    src = MEASURE.read_text(encoding="utf-8")
    template = textwrap.dedent(src.split("TEMPLATE = <<~'HTML'\n", 1)[1].split("\n  HTML", 1)[0])
    # Same escaping as measure.rb, so model names cannot break the page.
    payload = (json.dumps(data, ensure_ascii=False)
               .replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
               .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))
    return template.replace("__GREENHOUSE_DATA__", payload)


class ReportTitleTest(unittest.TestCase):
    def test_report_parses_as_xml_and_keeps_its_title(self):
        data = {"periods": [{"name": "Zone <A> & ]]> 'B'", "dates": ["01-01 01:00"],
                             "outside": [1], "zones": [{"name": "گلخانه & <x>", "temp": [20]}]}],
                "low": 5, "high": 35}
        html = report(data)
        self.assertNotIn("__GREENHOUSE_DATA__", html)
        doc = xml.dom.minidom.parseString(html.encode("utf-8"))
        text = doc.toxml()
        start, end = text.find("<title>"), text.find("</title>")
        self.assertTrue(0 <= start < end, "no <title> in the parsed report")
        self.assertEqual(text[start + 7:end], TITLE)

    def test_hostile_names_keep_the_page_well_formed_and_the_data_intact(self):
        zone = "Z  </script>]]><!--&amp;\"'گلخانه"
        period = "P </script><!--]]>&amp; 'q' \"d\" فصل"
        data = {"periods": [{"name": period, "dates": ["01-01 01:00"], "outside": [1],
                             "zones": [{"name": zone, "temp": [20]}]}], "low": 5, "high": 35}
        html = report(data)
        doc = xml.dom.minidom.parseString(html.encode("utf-8"))
        text = doc.toxml()
        start, end = text.find("<title>"), text.find("</title>")
        self.assertEqual(text[start + 7:end], TITLE)
        self.assertNotIn(" ", html)
        self.assertNotIn(" ", html)
        decoded, _ = json.JSONDecoder().raw_decode(html.split("const data=", 1)[1])
        self.assertEqual(decoded, data)

    def test_template_rules(self):
        html = report({"periods": [], "low": 5, "high": 35})
        markup, script = html.split("<script>", 1)
        ids = re.findall(r' id="([^"]+)"', markup)
        self.assertEqual(len(ids), len(set(ids)), "duplicate ids in the markup")
        used = set(re.findall(r"\$\('([A-Za-z][A-Za-z0-9]*)'\)", script))
        self.assertGreater(len(used), 40)
        self.assertEqual(sorted(used - set(ids)), [], "$() ids missing from the markup")
        for needed in ("monthChart", "monthTable", "monthRows", "compareFile", "compareStatus", "exportVar",
                       "exportGo", "verdict", "glanceBody", "loadRows", "csv", "json", "print", "lang", "theme"):
            self.assertIn(needed, ids)
        self.assertNotRegex(markup, r"\sstyle=")  # sealed pages forbid inline style attributes
        self.assertNotRegex(html, r"&(?!amp;|lt;|gt;|quot;|apos;|#)\w+;")  # no HTML named entities
        self.assertNotRegex(html.lower(), r"#975615|#efb574|#fff7e9|#33271c")
        self.assertIn("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'", html)
        self.assertEqual(html.count("__GREENHOUSE_DATA__"), 0)
        self.assertNotIn("http://", re.sub(r"http://www\.w3\.org/2000/svg", "", html))
        self.assertNotIn("data:", script)
        self.assertIn('<b class="brand" dir="ltr">Greenhouse Lab</b>', html)
        self.assertEqual(html.count("<footer data-fa="), 1)


if __name__ == "__main__":
    unittest.main()
