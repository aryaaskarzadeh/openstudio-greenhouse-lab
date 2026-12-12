"""Argument contract of every measure in measures/.

Compares measures/*/measure.xml with tests/measure_contract.json. Names, types,
defaults, required flags, model dependence and fixed choices are the contract;
display names, descriptions and order are not. After a deliberate change run
    python tests/test_measure_contract.py --update
and commit the new snapshot.
"""
import json
import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "tests" / "measure_contract.json"


def live_contract():
    result = {}
    for xml_path in sorted((ROOT / "measures").glob("*/measure.xml")):
        args = {}
        for arg in ET.parse(xml_path).getroot().findall("./arguments/argument"):
            model_dependent = (arg.findtext("model_dependent") or "").strip() == "true"
            choices = [] if model_dependent else [
                (c.text or "") for c in arg.findall("./choices/choice/value")]
            default = arg.find("default_value")
            args[arg.findtext("name")] = {
                "type": arg.findtext("type"),
                "default_value": None if default is None else (default.text or ""),
                "required": (arg.findtext("required") or "").strip() == "true",
                "model_dependent": model_dependent,
                "choices": choices,
            }
        result[xml_path.parent.name] = args
    return result


def render(contract):
    return json.dumps(contract, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def diff(old, new):
    lines = []
    for measure in sorted(set(old) | set(new)):
        if measure not in new:
            lines.append(f"{measure}: measure removed")
            continue
        if measure not in old:
            lines.append(f"{measure}: measure added")
            continue
        for name in sorted(set(old[measure]) | set(new[measure])):
            a, b = old[measure].get(name), new[measure].get(name)
            if a is None:
                lines.append(f"{measure}.{name}: argument added {b}")
            elif b is None:
                lines.append(f"{measure}.{name}: argument removed")
            else:
                for field in sorted(set(a) | set(b)):
                    if a.get(field) != b.get(field):
                        lines.append(f"{measure}.{name}.{field}: snapshot {a.get(field)!r} -> live {b.get(field)!r}")
    return lines


class MeasureContractTest(unittest.TestCase):
    def test_arguments_match_snapshot(self):
        live = live_contract()
        snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        # A measure added or removed must be in the snapshot too (run --update).
        self.assertEqual(sorted(live), sorted(snapshot), "measures differ from the snapshot")
        changes = diff(snapshot, live)
        if changes:
            self.fail("Measure argument contract changed:\n  " + "\n  ".join(changes)
                      + "\nIf this is deliberate, run: python tests/test_measure_contract.py --update")


if __name__ == "__main__":
    if "--update" in sys.argv:
        SNAPSHOT.write_text(render(live_contract()), encoding="utf-8", newline="\n")
        print(f"wrote {SNAPSHOT}")
    else:
        unittest.main()
