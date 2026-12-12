"""The guided study: step building, settings, pre-check, job log, and a run through a fake OpenStudio CLI."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

from persian_sunspace import study
from persian_sunspace.data import InputError, UserError

ROOT = Path(__file__).resolve().parents[1]
REPORT = dict(minimum_c=5.0, maximum_c=35.0, sunspace_zone='Sunspace', room_zone='Studio', room_minimum_c=20.0, room_maximum_c=28.0,
              plant_minimum_c=10.0, plant_maximum_c=30.0, language='en')

FAKE_CLI = textwrap.dedent('''
    import json, os, sys
    from pathlib import Path
    open(Path(__file__).parent / 'calls.txt', 'a').write('called')
    if sys.argv[1:2] == ['--version']:
        print('3.11.0'); sys.exit(0)
    osw = Path(sys.argv[-1]); folder = osw.parent
    doc = json.loads(osw.read_text())
    names = [s['measure_dir_name'] for s in doc['steps']]
    run = folder / 'run'; run.mkdir(exist_ok=True)
    if names == ['greenhouse_doctor']:
        sub = run / '000_greenhouse_doctor'; sub.mkdir(exist_ok=True)
        finding = {'severity': 'warning', 'id': 'x', 'object': 'Sunspace',
                   'en': {'title': 'Fake warning', 'explain': 'Because.', 'fix': 'Do it.'},
                   'fa': {'title': 'هشدار', 'explain': 'چون.', 'fix': 'انجام بده.'}, 'details': {}}
        (sub / 'doctor.json').write_text(json.dumps({'findings': [finding], 'counts': {'error': 0, 'warning': 1, 'info': 0}, 'sunspace_zone': 'Sunspace'}))
        (sub / 'report.html').write_text('<html>doctor</html>')
        sys.exit(0)
    (run / 'stdout-energyplus').write_text('EnergyPlus Starting\\nWarming up {1}\\nContinuing Simulation at 06/15/2006 for X\\n')
    if os.environ.get('GL_FAKE_FAIL'):
        (run / 'eplusout.err').write_text('Program Version,EnergyPlus, Version 25.2.0\\n   ** Severe  ** Something broke\\n   **  Fatal  ** Halted\\n   ************* EnergyPlus Terminated--Fatal Error Detected. 0 Warning; 1 Severe Errors; Elapsed Time=00hr 00min  1.00sec\\n')
        (folder / 'out.osw').write_text(json.dumps({'steps': [{'measure_dir_name': n, 'result': {'step_result': 'Success'}} for n in names]}))
        sys.exit(1)
    (run / 'eplusout.err').write_text('Program Version,EnergyPlus, Version 25.2.0\\n   ************* EnergyPlus Completed Successfully-- 0 Warning; 0 Severe Errors; Elapsed Time=00hr 00min  1.00sec\\n')
    (run / 'eplusout.sql').write_bytes(b'')
    sub = run / '002_greenhouse_performance_report'; sub.mkdir(exist_ok=True)
    (sub / 'report.html').write_text('<html>report</html>')
    (folder / 'out.osw').write_text(json.dumps({'steps': [{'measure_dir_name': n, 'result': {'step_result': 'Success', 'step_warnings': ['w1']}} for n in names]}))
''')


CSC = Path('C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe')
STUB = r"""
using System; using System.Diagnostics; using System.IO;
class Stub { static int Main(string[] a) {
  string dir = AppDomain.CurrentDomain.BaseDirectory;
  var psi = new ProcessStartInfo(File.ReadAllText(Path.Combine(dir, "python.txt")).Trim());
  psi.UseShellExecute = false;
  string args = "\"" + Path.Combine(dir, "fake.py") + "\"";
  foreach (string x in a) args += " \"" + x + "\"";
  psi.Arguments = args;
  using (Process p = Process.Start(psi)) { p.WaitForExit(); return p.ExitCode; }
} }
"""
_stub = []


def stub_exe():
    """On Windows only a real .exe is accepted as the OpenStudio CLI, so the fake is a tiny compiled program that runs fake.py."""
    if not _stub:
        if not CSC.is_file():
            raise unittest.SkipTest('needs the .NET Framework compiler to build a fake openstudio.exe')
        folder = Path(tempfile.mkdtemp(prefix='fakecli-'))
        (folder / 'stub.cs').write_text(STUB, encoding='utf-8')
        done = subprocess.run([str(CSC), '/nologo', '/out:' + str(folder / 'openstudio.exe'), str(folder / 'stub.cs')], capture_output=True, text=True)
        if done.returncode:
            raise unittest.SkipTest('could not build the fake CLI: ' + done.stdout)
        _stub.append(folder / 'openstudio.exe')
    return _stub[0]


def make_fake_cli(folder):
    """An 'openstudio' program that fakes just what the app reads."""
    folder = Path(folder)
    (folder / 'fake.py').write_text(FAKE_CLI, encoding='utf-8')
    if os.name == 'nt':
        cli = folder / 'openstudio.exe'
        shutil.copyfile(stub_exe(), cli)
        (folder / 'python.txt').write_text(sys.executable, encoding='utf-8')
    else:
        cli = folder / 'openstudio'
        cli.write_text('#!/bin/sh\nexec "%s" "%s" "$@"\n' % (sys.executable, folder / 'fake.py'), encoding='utf-8')
        cli.chmod(0o755)
    return cli


class StepTests(unittest.TestCase):
    def test_recommended_copy_matches_the_site_data(self):
        site = ROOT / 'web/data/models/studio-01-optimized.json'
        if not site.is_file():
            self.skipTest('web/ is not in this bundle')
        full = json.loads(site.read_text(encoding='utf-8'))
        mine = study.recommended()
        self.assertEqual(mine['settings'], full['settings'])
        self.assertEqual(mine['parts'], full['parts'])

    def test_steps_match_run_scenarios_for_all_sixteen_keys(self):
        script = ROOT / 'tools/models/run_scenarios.py'
        if not script.is_file():
            self.skipTest('tools/ is not in this bundle')
        sys.path.insert(0, str(script.parent))
        try:
            import run_scenarios
        finally:
            sys.path.remove(str(script.parent))
        for label, settings in (('recommended', study.recommended()['settings']), ('tutorial', study.TUTORIAL)):
            for key in run_scenarios.keys():
                parts = dict(zip(study.PARTS, (bool(int(key[i])) for i in (1, 3, 5, 7))))
                mine = study.build_steps(parts, settings, REPORT)
                theirs = run_scenarios.steps(key, settings)
                for step in mine:  # the app names the receiving room; the script leaves it automatic
                    step['arguments'].pop('exchange_zone', None)
                self.assertEqual(mine, theirs, label + ' ' + key)

    def test_tutorial_constants_match_the_script(self):
        script = ROOT / 'tools/models/run_scenarios.py'
        if not script.is_file():
            self.skipTest('tools/ is not in this bundle')
        sys.path.insert(0, str(script.parent))
        try:
            import run_scenarios
        finally:
            sys.path.remove(str(script.parent))
        self.assertEqual(study.TUTORIAL, run_scenarios.TUTORIAL)

    def test_parts_off_are_left_out(self):
        s = study.recommended()['settings']
        off = study.build_steps({p: False for p in study.PARTS}, s, REPORT)
        self.assertEqual([x['measure_dir_name'] for x in off], ['greenhouse_performance_report'])
        only_vent = study.build_steps({'barrels': False, 'shade': False, 'vent': True, 'exchange': False}, s, REPORT)
        self.assertEqual([x['measure_dir_name'] for x in only_vent], ['greenhouse_window_control', 'greenhouse_performance_report'])
        no_barrels = study.build_steps({'barrels': False, 'shade': True, 'vent': False, 'exchange': False}, s, REPORT)
        self.assertEqual(no_barrels[0]['arguments']['mass_type'], 'none')
        self.assertTrue(no_barrels[0]['arguments']['seasonal_shade'])
        self.assertFalse(no_barrels[0]['arguments']['winter_exchange'])

    def test_report_step_carries_limits_and_language(self):
        steps = study.build_steps({p: True for p in study.PARTS}, study.TUTORIAL, dict(REPORT, language='fa', room_zone=None, minimum_c=3.0))
        args = steps[-1]['arguments']
        self.assertEqual(args['report_language'], 'Persian')
        self.assertEqual(args['room_zone'], 'None')
        self.assertEqual(args['minimum_c'], 3.0)
        self.assertEqual(args['focus_zone'], 'Sunspace')

    def test_study_request_validation(self):
        zones = ['Studio', 'Sunspace']
        base = {'sunspace_zone': 'sunspace', 'room_zone': 'studio', 'profile': 'recommended'}
        settings, parts, report = study.study_request(base, zones)
        self.assertEqual(report['sunspace_zone'], 'Sunspace')
        self.assertEqual(report['room_zone'], 'Studio')
        self.assertTrue(all(parts.values()))
        for bad in ({'sunspace_zone': 'Nope'}, dict(base, room_zone='Sunspace'), dict(base, room_zone='Nope'), dict(base, profile='x'),
                    dict(base, limits={'sun_min': 40, 'sun_max': 30}), dict(base, limits={'sun_min': 'a'}), dict(base, vent_window='')):
            with self.assertRaises(UserError, msg=str(bad)):
                study.study_request(bad, zones)
        settings, parts, report = study.study_request({'sunspace_zone': 'Sunspace', 'project_type': 'standalone'}, zones)
        self.assertFalse(parts['exchange'])
        self.assertIsNone(report['room_zone'])

    def test_custom_profile_changes_only_whitelisted_numbers(self):
        settings, parts = study.resolve_settings('custom', {'barrels_count': 3, 'shade_start': '04-01', 'vent_threshold': 25.5, 'evil': 9}, {'vent': False})
        self.assertEqual(settings['barrels']['count'], 3)
        self.assertEqual(settings['shade']['summer_start'], '04-01')
        self.assertEqual(settings['vent']['threshold'], 25.5)
        self.assertFalse(parts['vent'])
        self.assertTrue(parts['barrels'])
        self.assertNotIn('evil', json.dumps(settings))
        for bad in ({'barrels_count': 0}, {'barrels_count': 2.5}, {'shade_start': '13-40'}, {'vent_area_m2': float('nan')}, {'shade_transmittance': True}, {'barrels_liters': '5'}):
            with self.assertRaises(UserError, msg=str(bad)):
                study.resolve_settings('custom', bad)

    def test_recommended_and_tutorial_profiles(self):
        rec, _ = study.resolve_settings('recommended', window='West Vent')
        self.assertEqual(rec['barrels']['count'], 8)
        self.assertEqual(rec['vent']['window'], 'West Vent')
        tut, _ = study.resolve_settings('tutorial')
        self.assertEqual(tut['barrels']['count'], 2)
        self.assertEqual(study.TUTORIAL['vent']['window'], 'East Vent')  # the constant is never edited in place


class PrecheckTests(unittest.TestCase):
    def test_precheck_reads_both_files(self):
        with tempfile.TemporaryDirectory() as t:
            osm = Path(t) / 'm.osm'
            osm.write_text('OS:Version,\n  {x};\nOS:ThermalZone,\n  {y};\nOS:SubSurface,\n  {z};\n', encoding='utf-8')
            epw = Path(t) / 'w.epw'
            epw.write_text('LOCATION,Rasht,GI,IRN,TMYx,1,37.3,49.6,3.5,-6.0\n' + 'x\n' * 7 + 'row\n' * 100, encoding='utf-8')
            found = {f['id']: f for f in study.precheck(osm, epw)}
            self.assertEqual(set(found), {'osm-ok', 'epw-ok', 'epw-short'})
            self.assertEqual(found['epw-short']['severity'], 'warning')
            self.assertIn('Rasht', found['epw-ok']['en']['title'])
            self.assertTrue(found['osm-ok']['fa']['title'])

    def test_precheck_flags_wrong_files(self):
        with tempfile.TemporaryDirectory() as t:
            osm = Path(t) / 'm.osm'
            osm.write_text('hello', encoding='utf-8')
            epw = Path(t) / 'w.epw'
            epw.write_text('nothing', encoding='utf-8')
            ids = {f['id'] for f in study.precheck(osm, epw)}
            self.assertEqual(ids, {'osm-format', 'epw-format'})
            self.assertEqual(study.count_severity(study.precheck(osm, epw))['error'], 2)


class JobTests(unittest.TestCase):
    def test_log_since_and_trim(self):
        job = study.Job('study')
        for i in range(study.MAX_LOG_LINES + 50):
            job.say('line %d' % i)
        first = job.public(0)
        self.assertEqual(first['log'][0], 'line 50')
        self.assertEqual(first['next'], study.MAX_LOG_LINES + 50)
        self.assertEqual(job.public(first['next'])['log'], [])
        job.say('last')
        self.assertEqual(job.public(first['next'])['log'], ['last'])

    def test_progress_from_energyplus_day(self):
        self.assertAlmostEqual(study.day_fraction('Continuing Simulation at 07/01/2006 for X'), 182 / 365)
        self.assertIsNone(study.day_fraction('Warming up {1}'))

    def test_tail_reads_only_complete_new_lines(self):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / 'a.log'
            tail = study.Tail(p)
            self.assertEqual(tail.lines(), [])
            p.write_bytes(b'one\ntwo\npart')
            self.assertEqual(tail.lines(), ['one', 'two'])
            p.write_bytes(b'one\ntwo\npartial\nthree\n')
            self.assertEqual(tail.lines(), ['partial', 'three'])


class FakeCliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.cli = make_fake_cli(self.root)
        (self.root / 'm.osm').write_text('OS:Version,\n', encoding='utf-8')
        (self.root / 'w.epw').write_text('LOCATION,x\n', encoding='utf-8')

    def tearDown(self):
        os.environ.pop('GL_FAKE_FAIL', None)
        self.tmp.cleanup()

    def test_doctor_through_the_cli(self):
        job = study.Job('check')
        folder = self.root / 'check'
        folder.mkdir()
        study.run_doctor(job, self.cli, folder, self.root / 'm.osm', self.root / 'w.epw', 'Sunspace', 'en')
        self.assertEqual(job.status, 'complete')
        self.assertEqual(job.result['engine'], 'doctor')
        self.assertEqual(job.result['findings'][0]['en']['title'], 'Fake warning')
        self.assertEqual(job.result['counts']['warning'], 1)
        workflow = json.loads((folder / 'workflow.osw').read_text())
        self.assertEqual(workflow['steps'][0]['measure_dir_name'], 'greenhouse_doctor')
        self.assertEqual(workflow['steps'][0]['arguments']['check_zone'], 'Sunspace')
        self.assertTrue(Path(workflow['measure_paths'][0], 'greenhouse_doctor', 'measure.rb').is_file())

    def test_doctor_without_the_cli_uses_the_python_precheck(self):
        job = study.Job('check')
        folder = self.root / 'check'
        folder.mkdir()
        study.run_doctor(job, None, folder, self.root / 'm.osm', self.root / 'w.epw', '', 'fa')
        self.assertEqual(job.result['engine'], 'python')
        self.assertTrue(job.result['findings'])
        self.assertFalse((folder / 'workflow.osw').exists())

    def run_study(self):
        job = study.Job('study')
        folder = self.root / 'study'
        folder.mkdir()
        steps = study.build_steps({p: True for p in study.PARTS}, study.recommended()['settings'], REPORT)
        study.run_study(job, self.cli, folder, self.root / 'm.osm', self.root / 'w.epw', steps, 'Demo')
        return job, folder

    def test_successful_study(self):
        job, folder = self.run_study()
        self.assertEqual(job.status, 'complete')
        self.assertEqual(job.progress, 1.0)
        self.assertTrue(job.result['report'])
        self.assertTrue(job.result['sql'])
        self.assertEqual(job.result['explain']['status'], 'completed')
        self.assertEqual(job.result['steps'][0]['warnings'], ['w1'])
        self.assertTrue(any('Continuing Simulation' in line for line in job.public(0)['log']))
        self.assertEqual(json.loads((folder / 'study.json').read_text())['name'], 'Demo')

    def test_failed_study_is_explained(self):
        os.environ['GL_FAKE_FAIL'] = '1'
        job, _ = self.run_study()
        self.assertEqual(job.status, 'failed')
        explained = job.result['explain']
        self.assertEqual(explained['status'], 'fatal')
        self.assertEqual(explained['counts']['severe'], 1)
        for lang in ('en', 'fa'):
            self.assertTrue(explained['fatal']['title'][lang])
        self.assertFalse(job.result['report'])

    def test_cli_version_and_detection_by_setting(self):
        from persian_sunspace.model import cli_version, find_cli
        self.assertEqual(find_cli(str(self.cli)), str(self.cli.resolve()))
        self.assertEqual(cli_version(str(self.cli)), '3.11.0')

    def test_not_a_cli_is_ignored(self):
        from persian_sunspace.model import usable_cli
        self.assertIsNone(usable_cli(self.root / 'm.osm'))
        self.assertIsNone(usable_cli(self.root / 'missing.exe'))


if __name__ == '__main__':
    unittest.main()
