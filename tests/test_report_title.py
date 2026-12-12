"""OpenStudio Application must list the report by its <title>, not as "Custom Report 1".

The App's Results Summary (ResultsTabView.cpp, populateComboBox) loads each
report into a QDomDocument, an XML parser, then reads the text between
"<title>" and "</title>" of the parsed document. A page that is not
well-formed XML yields no title, so the App falls back to "Custom Report N".
This test parses the report template the same way, with a strict XML parser.
"""
import json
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
               .replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026"))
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


if __name__ == "__main__":
    unittest.main()
