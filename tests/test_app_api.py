"""Wizard, settings, recent projects, templates and open-by-path endpoints, with a fake OpenStudio CLI."""
import json
import os
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from app import create_server
from persian_sunspace import appdata, appwin
from test_study import make_fake_cli


class ApiBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.home = self.root / 'home'
        self._env = {k: os.environ.get(k) for k in ('GREENHOUSE_LAB_HOME', 'GREENHOUSE_LAB_TEMPLATES', 'OPENSTUDIO_CLI')}
        os.environ['GREENHOUSE_LAB_HOME'] = str(self.home)
        os.environ.pop('GREENHOUSE_LAB_TEMPLATES', None)
        self.cli = make_fake_cli(self.root)
        os.environ['OPENSTUDIO_CLI'] = str(self.cli)
        self.server = create_server(self.root / 'results')
        self.state = self.server.state
        self.url = 'http://127.0.0.1:%d' % self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        for k, v in self._env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def call(self, path, body=None, headers=None):
        data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
        req = urllib.request.Request(self.url + path, data=data, headers=dict({'X-GL-Token': self.state.token}, **(headers or {})))
        try:
            with urllib.request.urlopen(req) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if 'json' in r.headers.get('Content-Type', '') else raw), r.headers
        except urllib.error.HTTPError as e:
            raw = e.read()
            return e.code, (json.loads(raw) if raw else {}), e.headers

    def add_inputs(self):
        folder = self.state.folder / 'in'
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'input.osm').write_text('OS:Version,\nOS:ThermalZone,\n', encoding='utf-8')
        (folder / 'input.epw').write_text('LOCATION,Test\n', encoding='utf-8')
        self.state.files['m'] = folder / 'input.osm'
        self.state.files['w'] = folder / 'input.epw'
        self.state.inspections['m'] = ['Studio', 'Sunspace']

    def wait(self, id):
        for _ in range(100):
            status, job, _ = self.call('/api/job/' + id)
            if job['status'] != 'running':
                return job
            time.sleep(0.1)
        self.fail('job did not finish')


class StatusAndSettings(ApiBase):
    def test_status_reports_cli_and_version(self):
        status, d, _ = self.call('/api/status')
        self.assertTrue(d['openstudio'])
        self.assertEqual(d['version'], '3.11.0')
        self.assertEqual(d['app_version'], __import__('persian_sunspace').__version__)
        self.assertTrue(d['recommended'])
        self.assertIn('templates', d)

    def test_recommended_endpoint(self):
        _, d, _ = self.call('/api/recommended')
        self.assertEqual(d['settings']['barrels']['count'], 8)
        self.assertIn('en', d['objective'])
        self.assertEqual(d['tutorial']['barrels']['count'], 2)

    def test_settings_roundtrip_and_validation(self):
        status, d, _ = self.call('/api/settings', {'language': 'fa', 'theme': 'dark'})
        self.assertEqual((d['settings']['language'], d['settings']['theme']), ('fa', 'dark'))
        self.assertEqual(self.call('/api/settings')[1]['settings']['theme'], 'dark')
        self.assertEqual(self.call('/api/settings', {'language': 'de'})[0], 400)
        self.assertEqual(self.call('/api/settings', {'cli_path': str(self.root / 'nope.exe')})[0], 400)
        self.assertEqual(self.call('/api/settings', {'cli_path': str(self.root / 'fake.py')})[0], 400)
        status, d, _ = self.call('/api/settings', {'cli_path': str(self.cli)})
        self.assertEqual(status, 200)
        self.assertEqual(d['effective']['cli'], str(self.cli.resolve()))

    def test_results_folder_can_be_changed_and_is_created(self):
        target = self.root / 'elsewhere' / 'deep'
        status, d, _ = self.call('/api/settings', {'results_dir': str(target)})
        self.assertEqual(status, 200)
        self.assertTrue(target.is_dir())
        self.assertEqual(d['effective']['results_dir'], str(target.resolve()))
        # uploads now land there
        self.call('/api/outputs', b'wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20\n21\n', {'X-Filename': 'a.csv'})
        self.assertTrue(any(target.resolve().glob('*/input.csv')))

    def test_error_text_comes_in_both_languages(self):
        status, d, _ = self.call('/api/settings', {'cli_path': str(self.root / 'nope.exe')})
        self.assertEqual(status, 400)
        self.assertTrue(d['error'] and d['error_fa'] and d['error'] != d['error_fa'])

    def test_shortcuts_call_powershell_helper_only_for_known_places(self):
        with mock.patch.object(appwin, 'create_shortcut', return_value='C:/x/Greenhouse Lab.lnk') as m:
            self.assertEqual(self.call('/api/shortcuts', {'where': 'desktop'})[1]['path'], 'C:/x/Greenhouse Lab.lnk')
            m.assert_called_once_with('desktop')
            self.assertEqual(self.call('/api/shortcuts', {'where': 'C:/Windows'})[0], 400)

    def test_update_check_only_on_request(self):
        fake = {'tag_name': 'v9.9.9', 'html_url': 'https://github.com/x/y/releases/tag/v9.9.9'}
        real = appwin.check_for_updates
        with mock.patch('persian_sunspace.server.appwin.check_for_updates', lambda: real(lambda: fake)):
            _, d, _ = self.call('/api/update-check')
        self.assertTrue(d['newer'])
        self.assertEqual(d['latest'], 'v9.9.9')


class OpenPathTests(ApiBase):
    def test_results_open_read_only_and_recorded(self):
        src = self.root / 'my results.csv'
        src.write_bytes(b'wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20\n21\n')
        before = (src.read_bytes(), src.stat().st_mtime_ns)
        status, d, _ = self.call('/api/open-path', {'kind': 'results', 'path': str(src)})
        self.assertEqual((status, d['source']), (200, 'my results.csv'))
        self.assertEqual((src.read_bytes(), src.stat().st_mtime_ns), before)
        recent = self.call('/api/recent')[1]['recent']
        self.assertEqual(recent[0]['name'], 'my results.csv')
        self.assertEqual(recent[0]['path'], str(src.resolve()))
        # a copy is inside the results folder; nothing was written next to the source
        self.assertEqual([p.name for p in self.root.glob('my results*')], ['my results.csv'])

    def test_refuses_wrong_kind_missing_directory_and_network_paths(self):
        (self.root / 'a.txt').write_text('x')
        for body in ({'kind': 'results', 'path': str(self.root / 'a.txt')}, {'kind': 'results', 'path': str(self.root / 'missing.sql')},
                     {'kind': 'results', 'path': str(self.root)}, {'kind': 'results', 'path': '\\\\server\\share\\a.sql'},
                     {'kind': 'results', 'path': '//server/share/a.csv'}, {'kind': 'model', 'path': str(self.root / 'a.txt')},
                     {'kind': 'weather', 'path': str(self.root / 'a.txt')}, {'kind': 'bogus', 'path': 'x'}, {'kind': 'results', 'path': 5},
                     {'kind': 'results', 'path': 'a\x00.csv'}):
            self.assertEqual(self.call('/api/open-path', body)[0], 400, body)

    def test_weather_by_path_is_validated_and_copied(self):
        epw = self.root / 'rasht.epw'
        epw.write_text('LOCATION,Rasht\n')
        status, d, _ = self.call('/api/open-path', {'kind': 'weather', 'path': str(epw)})
        self.assertEqual((status, d['name']), (200, 'rasht.epw'))
        self.assertTrue(self.state.files[d['id']].is_relative_to(self.state.folder))
        bad = self.root / 'bad.epw'
        bad.write_text('not an epw')
        self.assertEqual(self.call('/api/open-path', {'kind': 'weather', 'path': str(bad)})[0], 400)
        self.assertEqual(list(self.state.folder.glob('*')), [self.state.files[d['id']].parent])  # the failed copy was removed

    def test_recent_remove_clear_and_only_paths_and_names(self):
        appdata.add_recent(self.root / 'a.sql', 'a.sql', 'results')
        appdata.add_recent(self.root / 'b.sql', 'b.sql', 'results')
        stored = json.loads((self.home / 'recent.json').read_text())
        self.assertEqual({k for item in stored for k in item}, {'path', 'name', 'kind', 'time', 'weather'})
        self.assertEqual([r['name'] for r in self.call('/api/recent')[1]['recent']], ['b.sql', 'a.sql'])
        self.call('/api/recent/remove', {'path': str(self.root / 'a.sql')})
        self.assertEqual([r['name'] for r in self.call('/api/recent')[1]['recent']], ['b.sql'])
        self.assertEqual(self.call('/api/recent/clear', {})[1]['recent'], [])


class TemplateTests(ApiBase):
    def test_no_catalog_means_no_templates(self):
        with mock.patch('persian_sunspace.study.templates_catalog', return_value=None):
            self.assertEqual(self.call('/api/templates')[1], {'templates': []})

    def test_real_catalog_is_listed_without_paths(self):
        listed = self.call('/api/templates')[1]['templates']
        self.assertGreaterEqual(len(listed), 11)
        self.assertEqual(listed[0]['id'], 'T01')
        self.assertTrue(listed[0]['name']['fa'] and listed[0]['description']['en'])
        self.assertNotIn('osm_path', listed[0])
        self.assertNotIn('dir', listed[0])
        self.assertTrue(self.call('/api/status')[1]['templates'])

    def test_opening_a_template_copies_a_project_and_loads_the_model(self):
        with mock.patch('persian_sunspace.server.inspect_model', return_value={'zones': [{'name': 'Sunspace'}, {'name': 'Studio'}], 'schedules': []}):
            status, d, _ = self.call('/api/template/open', {'id': 'T01'})
        self.assertEqual(status, 200)
        project = Path(d['project'])
        self.assertTrue(project.is_relative_to(self.state.folder))
        self.assertTrue((project / 'T01_attached_sunspace.osm').is_file())
        self.assertTrue((project / 'T01_attached_sunspace' / 'workflow.osw').is_file())
        self.assertIn('rasht', d['weather_name'].lower())
        self.assertEqual(d['model']['name'], 'T01_attached_sunspace.osm')
        self.assertEqual(self.state.inspections[d['model']['id']], ['Sunspace', 'Studio'])
        # the template in the repository is untouched
        from persian_sunspace import study
        self.assertFalse(list(study.templates_catalog().parent.rglob('input.osm')))
        self.assertEqual(self.call('/api/template/open', {'id': 'nope'})[0], 400)

    def test_template_with_wrong_hash_or_escaping_path_is_not_offered(self):
        from persian_sunspace import study
        real = study.templates_catalog().parent
        fake = self.root / 'templates'
        (fake / 'T01_attached_sunspace').mkdir(parents=True)
        data = json.loads((real / 'catalog.json').read_text(encoding='utf-8'))
        entry = dict(data['templates'][0])
        (fake / entry['osm']).write_bytes(b'changed')
        bad_path = dict(entry, id='T98', slug='T98_x', osm='../outside.osm')
        data['templates'] = [entry, bad_path]
        (fake / 'catalog.json').write_text(json.dumps(data))
        os.environ['GREENHOUSE_LAB_TEMPLATES'] = str(fake)
        self.assertEqual(self.call('/api/templates')[1], {'templates': []})


class WizardTests(ApiBase):
    def test_check_and_report(self):
        self.add_inputs()
        status, d, _ = self.call('/api/study/check', {'model_id': 'm', 'weather_id': 'w', 'zone': 'Sunspace', 'language': 'fa'})
        self.assertEqual(status, 202)
        job = self.wait(d['id'])
        self.assertEqual(job['status'], 'complete')
        self.assertEqual(job['result']['findings'][0]['fa']['title'], 'هشدار')
        status, body, headers = self.call('/api/study/%s/report?which=doctor' % d['id'])
        self.assertEqual((status, body), (200, b'<html>doctor</html>'))
        self.assertEqual(headers['X-Frame-Options'], 'SAMEORIGIN')
        self.assertIn('sandbox', headers['Content-Security-Policy'])

    def test_check_needs_owned_inputs(self):
        self.assertEqual(self.call('/api/study/check', {'model_id': '../x', 'weather_id': 'w'})[0], 400)
        self.assertEqual(self.call('/api/study/check', {})[0], 400)

    def test_full_study_then_report_and_data_routes(self):
        self.add_inputs()
        status, d, _ = self.call('/api/study/run', {'model_id': 'm', 'weather_id': 'w', 'name': 'Demo', 'sunspace_zone': 'Sunspace', 'room_zone': 'Studio',
                                                     'profile': 'recommended', 'parts': {'vent': False}, 'language': 'en'})
        self.assertEqual(status, 202)
        job = self.wait(d['id'])
        self.assertEqual(job['status'], 'complete', job)
        self.assertTrue(job['result']['report'])
        folder = Path(job['result']['folder'])
        self.assertTrue(folder.is_relative_to(self.state.folder))
        workflow = json.loads((folder / 'workflow.osw').read_text())
        names = [s['measure_dir_name'] for s in workflow['steps']]
        self.assertEqual(names, ['persian_sunspace_retrofit', 'greenhouse_performance_report'])
        self.assertEqual(workflow['steps'][-1]['arguments']['room_zone'], 'Studio')
        self.assertEqual(Path(workflow['seed_file']), folder / 'model.osm')
        self.assertEqual((self.state.files['m']).read_text(), 'OS:Version,\nOS:ThermalZone,\n')  # the source copy is untouched
        status, body, headers = self.call('/api/study/%s/report' % d['id'])
        self.assertEqual(body, b'<html>report</html>')
        self.assertEqual(self.call('/api/recent')[1]['recent'][0]['kind'], 'study')
        self.assertEqual(self.call('/api/study/nope/report')[0], 404)
        # a finished study can be reopened from the recent list
        status, opened, _ = self.call('/api/open-path', {'kind': 'study', 'path': str(folder)})
        self.assertEqual((status, opened['name'], opened['report']), (200, 'Demo', True))
        self.assertEqual(self.call('/api/study/%s/report' % opened['id'])[1], b'<html>report</html>')

    def test_failed_study_returns_the_explanation(self):
        self.add_inputs()
        os.environ['GL_FAKE_FAIL'] = '1'
        try:
            _, d, _ = self.call('/api/study/run', {'model_id': 'm', 'weather_id': 'w', 'sunspace_zone': 'Sunspace', 'room_zone': 'Studio'})
            job = self.wait(d['id'])
        finally:
            os.environ.pop('GL_FAKE_FAIL')
        self.assertEqual(job['status'], 'failed')
        self.assertEqual(job['result']['explain']['fatal']['title']['en'][:1].isalpha(), True)

    def test_run_rejects_bad_requests(self):
        self.add_inputs()
        base = {'model_id': 'm', 'weather_id': 'w', 'sunspace_zone': 'Sunspace', 'room_zone': 'Studio'}
        for bad in (dict(base, sunspace_zone='Nope'), dict(base, room_zone='Sunspace'), dict(base, profile='x'), dict(base, limits={'sun_min': 50, 'sun_max': 10}),
                    dict(base, custom={'barrels_count': -1}, profile='custom'), {'model_id': 'm', 'weather_id': 'zzz'}):
            self.assertEqual(self.call('/api/study/run', bad)[0], 400, bad)

    def test_one_job_at_a_time_and_cancel(self):
        from persian_sunspace.study import Job
        busy = Job('study')
        self.state.jobs[busy.id] = busy
        self.add_inputs()
        status, d, _ = self.call('/api/study/run', {'model_id': 'm', 'weather_id': 'w', 'sunspace_zone': 'Sunspace', 'room_zone': 'Studio'})
        self.assertEqual(status, 400)
        self.assertIn('Another task', d['error'])
        self.assertEqual(self.call('/api/job/%s/cancel' % busy.id, {})[0], 200)
        self.assertTrue(busy.cancelled)

    def test_run_without_openstudio_is_a_clear_error(self):
        self.add_inputs()
        with mock.patch.object(type(self.state), 'cli', lambda self: None):
            status, d, _ = self.call('/api/study/run', {'model_id': 'm', 'weather_id': 'w', 'sunspace_zone': 'Sunspace', 'room_zone': 'Studio'})
        self.assertEqual(status, 400)
        self.assertIn('Settings', d['error'])


class AppDataTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self._old = os.environ.get('GREENHOUSE_LAB_HOME')
        os.environ['GREENHOUSE_LAB_HOME'] = self.tmp.name

    def tearDown(self):
        if self._old is None:
            os.environ.pop('GREENHOUSE_LAB_HOME')
        else:
            os.environ['GREENHOUSE_LAB_HOME'] = self._old
        self.tmp.cleanup()

    def test_defaults_and_roundtrip(self):
        self.assertEqual(appdata.load_settings()['theme'], 'system')
        appdata.save_settings({'language': 'fa', 'unknown': 'x'})
        self.assertEqual(appdata.load_settings()['language'], 'fa')
        self.assertNotIn('unknown', json.loads((Path(self.tmp.name) / 'settings.json').read_text()))

    def test_bad_values(self):
        for bad in ({'theme': 'purple'}, {'language': 'xx'}, {'cli_path': 5}, {'results_dir': 'a' * 2000}, {'cli_path': 'a\x00b'}):
            with self.assertRaises(ValueError):
                appdata.save_settings(bad)

    def test_recent_is_capped_deduplicated_and_survives_junk(self):
        for i in range(20):
            appdata.add_recent('p%d' % i, 'n%d' % i)
        appdata.add_recent('p5', 'n5')
        names = [r['name'] for r in appdata.load_recent()]
        self.assertEqual(len(names), appdata.MAX_RECENT)
        self.assertEqual(names[0], 'n5')
        self.assertEqual(names.count('n5'), 1)
        (Path(self.tmp.name) / 'recent.json').write_text('{"not": "a list"}')
        self.assertEqual(appdata.load_recent(), [])
        (Path(self.tmp.name) / 'recent.json').write_text('[1, {"path": "x"}, {"path": "p", "name": "n"}]')
        self.assertEqual([r['name'] for r in appdata.load_recent()], ['n'])

    def test_data_dir_locations(self):
        os.environ.pop('GREENHOUSE_LAB_HOME')
        try:
            d = appdata.data_dir()
            self.assertTrue(d.name in ('GreenhouseLab', '.greenhouse-lab'))
        finally:
            os.environ['GREENHOUSE_LAB_HOME'] = self.tmp.name


class WindowTests(unittest.TestCase):
    def test_edge_found_through_program_files(self):
        with tempfile.TemporaryDirectory() as t:
            exe = Path(t) / 'Microsoft/Edge/Application/msedge.exe'
            exe.parent.mkdir(parents=True)
            exe.write_text('')
            env = {'ProgramFiles(x86)': t, 'ProgramFiles': '', 'PATH': ''}
            with mock.patch.dict(os.environ, env), mock.patch.object(appwin, '_registry_path', return_value=None), mock.patch('shutil.which', return_value=None):
                self.assertEqual(appwin.find_edge(), str(exe))

    def test_registry_key_wins_over_folders(self):
        with mock.patch.object(appwin, '_registry_path', lambda name: 'C:/reg/' + name):
            self.assertEqual(appwin.find_edge(), 'C:/reg/msedge.exe')

    def test_app_mode_command_line(self):
        with tempfile.TemporaryDirectory() as t, mock.patch.dict(os.environ, {'GREENHOUSE_LAB_HOME': t}), \
                mock.patch.object(appwin, 'find_app_browser', return_value='C:/edge/msedge.exe'), mock.patch('subprocess.Popen') as popen:
            appwin.open_window('http://127.0.0.1:1/?t=x')
            args = popen.call_args[0][0]
            self.assertEqual(args[0], 'C:/edge/msedge.exe')
            self.assertIn('--app=http://127.0.0.1:1/?t=x', args)
            self.assertIn('--user-data-dir=' + str(Path(t) / 'window'), args)
            self.assertIn('--window-size=1280,860', args)
            self.assertIn('--no-first-run', args)
            self.assertNotIn('shell', popen.call_args[1])

    def test_browser_flag_and_missing_browser_use_the_default_browser(self):
        with mock.patch.object(appwin, 'find_app_browser', return_value='C:/edge/msedge.exe'), mock.patch('subprocess.Popen') as popen, \
                mock.patch('webbrowser.open') as web:
            self.assertIsNone(appwin.open_window('http://x', force_browser=True))
            web.assert_called_once_with('http://x')
            popen.assert_not_called()
        with mock.patch.object(appwin, 'find_app_browser', return_value=None), mock.patch('webbrowser.open') as web:
            appwin.open_window('http://y')
            web.assert_called_once_with('http://y')

    def test_version_compare(self):
        self.assertTrue(appwin.version_tuple('v0.7.0') > appwin.version_tuple('0.6.9'))
        self.assertFalse(appwin.version_tuple('v0.6.0') > appwin.version_tuple('0.6.0'))
        self.assertEqual(appwin.check_for_updates(lambda: {'tag_name': 'v0.6.0'})['newer'], False)

    @unittest.skipUnless(os.name == 'nt', 'Windows shortcuts')
    def test_shortcut_is_created_with_the_exe_target(self):
        with tempfile.TemporaryDirectory() as t:
            exe = Path(t) / 'OpenStudioGreenhouseLab.exe'
            exe.write_text('')
            with mock.patch.dict(os.environ, {'GREENHOUSE_LAB_EXE': str(exe)}):
                path = appwin.create_shortcut('x', folder=Path(t) / 'links')
            self.assertTrue(Path(path).is_file())
            self.assertEqual(Path(path).name, 'Greenhouse Lab.lnk')
            self.assertIn(b'OpenStudioGreenhouseLab.exe'.decode().encode('utf-16-le')[:20], Path(path).read_bytes())

    def test_shortcut_target_without_the_exe_is_python(self):
        with mock.patch.dict(os.environ, {'GREENHOUSE_LAB_EXE': ''}):
            target, args, workdir, icon = appwin.shortcut_target()
        self.assertTrue(Path(target).name.lower().startswith('python'))
        self.assertTrue(args)


if __name__ == '__main__':
    unittest.main()
