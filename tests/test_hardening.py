"""Findings of the security review: planted OpenStudio, nonce URL, slow clients, UNC paths, SQL guards, packaging."""
import json
import os
import select
import socket
import sqlite3
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from app import create_server
from persian_sunspace import appwin, model, openstudio_setup as setup, safepath, server as server_module
from persian_sunspace.data import UserError, guard_sqlite
from test_app_api import ApiBase
from test_server import Base

ROOT = Path(__file__).resolve().parents[1]
BS = chr(92)


class PlantedOpenStudio(unittest.TestCase):
    def make_install(self, base, name='OpenStudio-9.9.9'):
        folder = Path(base) / name
        (folder / 'bin').mkdir(parents=True)
        exe = folder / 'bin' / ('openstudio.exe' if os.name == 'nt' else 'openstudio')
        exe.write_bytes(b'x')
        if os.name != 'nt':
            exe.chmod(0o755)
        return folder, exe

    def test_untrusted_owner_under_the_drive_root_is_ignored(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            self.make_install(root)
            with mock.patch.object(setup, 'is_drive_root', lambda f: f == root), mock.patch.object(setup, 'owned_by_trusted', lambda p: False):
                self.assertEqual(setup.find_installs([root]), [])
            with mock.patch.object(setup, 'is_drive_root', lambda f: f == root), mock.patch.object(setup, 'owned_by_trusted', lambda p: True):
                self.assertEqual(len(setup.find_installs([root])), 1)

    def test_only_drive_root_installs_are_checked_and_program_files_rank_first(self):
        with tempfile.TemporaryDirectory() as t:
            drive, programs = Path(t) / 'drive', Path(t) / 'programs'
            drive.mkdir()
            programs.mkdir()
            self.make_install(drive, 'OpenStudio-9.9.9')       # newest version, but under the "drive root"
            self.make_install(programs, 'OpenStudio-3.11.0')
            with mock.patch.object(setup, 'is_drive_root', lambda f: f == drive), mock.patch.object(setup, 'owned_by_trusted', lambda p: True):
                found = setup.find_installs([drive, programs])
            self.assertEqual([i['version'] for i in found], ['3.11.0', '9.9.9'])

    @unittest.skipUnless(os.name == 'nt', 'Windows security API')
    def test_owner_check_on_real_folders(self):
        self.assertTrue(setup.owned_by_trusted(os.environ['SystemRoot']))  # TrustedInstaller or SYSTEM
        with tempfile.TemporaryDirectory() as t:
            self.assertTrue(setup.owned_by_trusted(t))                      # created by this user
        self.assertFalse(setup.owned_by_trusted(Path(os.environ['SystemDrive']) / 'no-such-folder-gl'))
        sid = setup._current_user_sid()
        self.assertRegex(sid, r'^S-1-5-21-')
        with mock.patch.object(setup, '_windows_owner_sid', return_value='S-1-5-21-1-2-3-1001'):
            self.assertFalse(setup.owned_by_trusted(os.environ['SystemRoot']))  # another account's SID is refused

    @unittest.skipUnless(os.name == 'nt', 'Windows rule')
    def test_scripts_are_not_clis_on_windows(self):
        with tempfile.TemporaryDirectory() as t:
            for suffix in ('.bat', '.cmd', '.ps1', '.com'):
                (Path(t) / ('openstudio' + suffix)).write_text('echo hi')
                self.assertIsNone(model.usable_cli(Path(t) / ('openstudio' + suffix)))

    def test_found_cli_is_not_run_by_status(self):
        from test_study import make_fake_cli
        with tempfile.TemporaryDirectory() as t, tempfile.TemporaryDirectory() as home:
            cli = make_fake_cli(t)
            old = {k: os.environ.pop(k, None) for k in ('OPENSTUDIO_CLI',)}
            os.environ['GREENHOUSE_LAB_HOME'] = home
            srv = create_server(Path(t) / 'results')
            try:
                with mock.patch.object(server_module, 'find_cli', lambda configured=None: str(cli)):
                    handler_status = server_module.Handler.status
                    body = handler_status(mock.Mock(), srv.state)
                self.assertTrue(body['openstudio'])
                self.assertFalse(body['version_checked'])
                self.assertFalse((Path(t) / 'calls.txt').exists())  # --version was never executed
            finally:
                srv.server_close()
                os.environ.pop('GREENHOUSE_LAB_HOME')
                for k, v in old.items():
                    if v is not None:
                        os.environ[k] = v

    def test_version_comes_from_the_folder_name_without_running_anything(self):
        self.assertEqual(model.version_from_path(Path('C:/x/OpenStudio-3.11.0/bin/openstudio.exe')), '3.11.0')
        self.assertEqual(model.version_from_path(Path('C:/x/OpenStudioApplication-1.12.0-rc2/bin/openstudio.exe')), '1.12.0-rc2')
        self.assertEqual(model.version_from_path(Path('C:/tools/bin/openstudio.exe')), '')

    def test_no_legacy_drive_root_glob_remains(self):
        text = (ROOT / 'persian_sunspace' / 'model.py').read_text(encoding='utf-8')
        self.assertNotIn("Path('C:/')", text)


class NonceTests(Base):
    def test_nonce_is_single_use(self):
        n = self.server.state.new_nonce()
        host = {'Host': '127.0.0.1:%d' % self.port}
        self.assertEqual(self.raw('GET', '/?n=' + n, host)[0], 303)
        status, headers, _ = self.raw('GET', '/?n=' + n, host)
        self.assertEqual(status, 403)
        self.assertNotIn('Set-Cookie', headers)

    def test_nonce_expires(self):
        n = self.server.state.new_nonce()
        self.server.state.nonces[n] = time.time() - 1
        self.assertEqual(self.raw('GET', '/?n=' + n, {'Host': '127.0.0.1:%d' % self.port})[0], 403)

    def test_nonce_lives_about_a_minute(self):
        n = self.server.state.new_nonce()
        left = self.server.state.nonces[n] - time.time()
        self.assertTrue(55 < left <= 60)

    def test_session_token_is_not_accepted_in_the_url(self):
        status, headers, _ = self.raw('GET', '/?t=' + self.token, {'Host': '127.0.0.1:%d' % self.port})
        self.assertEqual(status, 403)
        self.assertNotIn('Set-Cookie', headers)

    def test_urls_never_contain_the_session_token(self):
        self.assertNotIn(self.token, server_module.session_url(self.server))
        ready = Path(self.tmp.name) / 'ready.json'
        server_module.write_ready(ready, self.server)
        data = json.loads(ready.read_text())
        self.assertNotIn(self.token, data['url'])
        self.assertIn('?n=', data['url'])
        self.assertEqual(data['token'], self.token)  # the launcher needs it for the shutdown call; the file is private to the user

    def test_session_link_needs_the_token_and_gives_a_fresh_working_nonce(self):
        self.assertEqual(self.code('/api/session-link', data=b'{}', token=False), 403)
        with self.open('/api/session-link', data=b'{}') as r:
            url = json.load(r)['url']
        self.assertRegex(url, r'^http://127\.0\.0\.1:%d/\?n=[A-Za-z0-9_-]{20,}$' % self.port)
        path = url.split('%d' % self.port, 1)[1]
        self.assertEqual(self.raw('GET', path, {'Host': '127.0.0.1:%d' % self.port})[0], 303)
        self.assertEqual(self.raw('GET', path, {'Host': '127.0.0.1:%d' % self.port})[0], 403)  # replay

    def test_nonce_table_is_bounded(self):
        for _ in range(40):
            self.server.state.new_nonce()
        self.assertLessEqual(len(self.server.state.nonces), 16)


class SlowClientTests(Base):
    def test_handler_has_a_socket_timeout_and_exclusive_bind(self):
        self.assertEqual(server_module.Handler.timeout, 30)
        self.assertFalse(server_module.GuardedServer.allow_reuse_address)

    def test_slowloris_is_cut_off_and_extra_connections_refused(self):
        # Timing-robust: the held connections time out after 3 s, so anything closed within the
        # first 2.5 s was refused by the connection cap, not cut off by the socket timeout.
        server_module.Handler.timeout = 3
        self.server._slots = threading.BoundedSemaphore(8)
        socks = []
        try:
            for _ in range(50):
                s = socket.create_connection(('127.0.0.1', self.port), timeout=5)
                s.sendall(b'GET /api/status HTTP/1.1' + bytes([13, 10]) + b'Host: 127.0.0.1')  # never finishes
                socks.append(s)
            start = time.time()
            open_socks, closed = list(socks), 0
            while open_socks and closed < 42 and time.time() - start < 2.5:
                ready, _, _ = select.select(open_socks, [], [], 0.1)
                for s in ready:
                    try:
                        data = s.recv(1)
                    except ConnectionError:
                        data = b''
                    if data == b'':
                        closed += 1
                        open_socks.remove(s)
            self.assertGreaterEqual(closed, 40)  # everything beyond the 8 slots is closed at once
            self.assertLessEqual(closed, 42)     # and the 8 held ones are not dropped early
            deadline = time.time() + 15            # the held ones hit the socket timeout and free their slots
            while self.server._slots._value != 8 and time.time() < deadline:
                time.sleep(0.2)
            self.assertEqual(self.server._slots._value, 8)
            self.assertEqual(self.code('/api/status'), 200)  # and an honest client gets served again
        finally:
            server_module.Handler.timeout = 30
            for s in socks:
                s.close()


class NetworkPathTests(ApiBase):
    def variants(self):
        return [BS * 2 + 'srv' + BS + 'share' + BS + 'a.csv', ' ' + BS * 2 + 'srv' + BS + 'share' + BS + 'a.csv',
                chr(9) + BS * 2 + 'srv' + BS + 'share', '"' + BS * 2 + 'srv' + BS + 'share' + BS + 'a.csv"',
                "'" + BS * 2 + 'srv' + BS + 'share' + "'", '/' + BS + 'srv' + BS + 'share', BS + '/srv/share', '//srv/share/a.csv',
                '  "  ' + BS * 2 + 'srv' + BS + 'x"  ', BS * 2 + '?' + BS + 'UNC' + BS + 'srv' + BS + 'share', BS * 2 + '.' + BS + 'pipe' + BS + 'x']

    @unittest.skipUnless(os.name == 'nt', 'UNC syntax exists only on Windows')
    def test_every_variant_is_refused_by_open_path_and_settings(self):
        for raw in self.variants():
            for kind in ('results', 'model', 'weather', 'study'):
                status, d, _ = self.call('/api/open-path', {'kind': kind, 'path': raw})
                self.assertEqual(status, 400, (kind, raw))
            status, d, _ = self.call('/api/settings', {'results_dir': raw})
            self.assertEqual(status, 400, raw)
            self.assertEqual(self.call('/api/settings', {'cli_path': raw})[0], 400, raw)

    @unittest.skipUnless(os.name == 'nt', 'UNC syntax is Windows only')
    def test_windows_reports_the_network_message_for_each_variant(self):
        for raw in self.variants():
            with self.assertRaises(UserError, msg=raw) as e:
                safepath.local_path(raw)
            self.assertIn('Network', str(e.exception), raw)

    @unittest.skipUnless(os.name == 'nt', 'mapped drives are Windows only')
    def test_mapped_network_drive_is_refused(self):
        with mock.patch.object(safepath, 'drive_is_remote', return_value=True):
            with self.assertRaises(UserError):
                safepath.local_path(os.environ['SystemRoot'])

    @unittest.skipUnless(os.name == 'nt', 'UNC syntax exists only on Windows')
    def test_results_dir_is_not_created_for_a_network_path(self):
        self.assertEqual(self.call('/api/settings', {'results_dir': self.variants()[0]})[0], 400)
        self.assertEqual(self.state.folder, (self.root / 'results').resolve())

    @unittest.skipIf(os.name == 'nt', 'POSIX rule')
    def test_posix_double_slash_is_just_a_local_path(self):
        # Decision: off Windows there is no UNC, so //srv/share is an ordinary (here missing) local path, not a network path.
        self.assertFalse(safepath.looks_remote('//srv/share/a.csv'))
        self.assertFalse(safepath.looks_remote(BS * 2 + 'srv' + BS + 'share'))
        with self.assertRaises(UserError) as e:
            safepath.local_path('//srv/share/a.csv')
        self.assertNotIn('Network', str(e.exception))   # refused only because it does not exist
        self.assertEqual(self.call('/api/open-path', {'kind': 'results', 'path': '//srv/share/a.csv'})[0], 400)

    def test_local_paths_with_quotes_and_spaces_still_work(self):
        f = self.root / 'a b.csv'
        f.write_bytes(b'wxDVFileHeaderVer.1' + bytes([10]) + b'Room' + bytes([10]) + b'0.5' + bytes([10]) + b'1' + bytes([10]) + b'C' + bytes([10]) + b'20' + bytes([10]) + b'21' + bytes([10]))
        self.assertEqual(self.call('/api/open-path', {'kind': 'results', 'path': '  "' + str(f) + '"  '})[0], 200)

    def test_default_workspace_ignores_a_network_path_in_settings(self):
        appdata_settings = Path(os.environ['GREENHOUSE_LAB_HOME']) / 'settings.json'
        appdata_settings.parent.mkdir(parents=True, exist_ok=True)
        appdata_settings.write_text(json.dumps({'results_dir': self.variants()[0]}))
        if os.name == 'nt':
            self.assertNotEqual(server_module.default_workspace(), self.variants()[0])


class SmallFixes(ApiBase):
    def test_preview_route_is_gone(self):
        self.assertEqual(self.call('/preview')[0], 404)

    def test_results_by_path_adds_one_recent_entry(self):
        f = self.root / 'r.csv'
        f.write_bytes(b'wxDVFileHeaderVer.1' + bytes([10]) + b'Room' + bytes([10]) + b'0.5' + bytes([10]) + b'1' + bytes([10]) + b'C' + bytes([10]) + b'20' + bytes([10]) + b'21' + bytes([10]))
        self.call('/api/open-path', {'kind': 'results', 'path': str(f)})
        self.call('/api/open-path', {'kind': 'results', 'path': str(f)})
        recent = self.call('/api/recent')[1]['recent']
        self.assertEqual(len(recent), 1)
        self.assertEqual(recent[0]['path'], str(f.resolve()))

    def test_update_link_must_point_into_the_project(self):
        good = appwin.check_for_updates(lambda: {'tag_name': 'v9', 'html_url': 'https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/tag/v9'})
        self.assertTrue(good['url'].startswith('https://github.com/aryaaskarzadeh/'))
        for bad in ('https://evil.example/x', 'http://github.com/aryaaskarzadeh/x', 'javascript:alert(1)', 'https://github.com.evil.example/aryaaskarzadeh/'):
            self.assertEqual(appwin.check_for_updates(lambda: {'tag_name': 'v9', 'html_url': bad})['url'], '')

    @unittest.skipUnless(os.name == 'nt', 'Windows shortcuts')
    def test_powershell_is_called_by_absolute_path(self):
        with mock.patch('subprocess.run') as run:
            run.return_value = mock.Mock(returncode=0, stdout='C:/x.lnk', stderr='')
            with mock.patch.object(appwin, 'shortcut_target', return_value=('a', '', 'b', 'c')):
                appwin.create_shortcut('desktop')
            exe = run.call_args[0][0][0]
            self.assertTrue(Path(exe).is_absolute() and exe.lower().endswith('powershell.exe'))


class SqlGuards(unittest.TestCase):
    def test_trusted_schema_off_and_runaway_query_interrupted(self):
        c = sqlite3.connect(':memory:')
        guard_sqlite(c, seconds=0.3)
        self.assertEqual(c.execute('PRAGMA trusted_schema').fetchone()[0], 0)
        with self.assertRaises(sqlite3.OperationalError):
            c.execute('WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n) SELECT count(*) FROM n').fetchall()
        c.close()

    def test_both_readers_use_the_guard(self):
        for name in ('data.py', 'model.py'):
            self.assertIn('guard_sqlite(c)', (ROOT / 'persian_sunspace' / name).read_text(encoding='utf-8'))


class PackagingAndDocs(unittest.TestCase):
    def test_wheel_patterns_exclude_template_tools_and_data(self):
        text = (ROOT / 'pyproject.toml').read_text(encoding='utf-8')
        line = next(l for l in text.splitlines() if l.startswith('"persian_sunspace.templates"'))
        patterns = json.loads(line.split('=', 1)[1].strip())
        base = ROOT / 'templates'
        matched = {p.relative_to(base).as_posix() for pattern in patterns for p in base.glob(pattern) if p.is_file()}
        self.assertTrue(matched)
        self.assertFalse([m for m in matched if m.startswith(('tools/', 'data/')) or m.endswith('build_models.rb')], matched)
        self.assertIn('catalog.json', matched)

    def test_security_and_readme_text(self):
        sec = (ROOT / 'SECURITY.md').read_text(encoding='utf-8')
        self.assertIn('?n=', sec)
        self.assertIn('session-link', sec)
        self.assertNotIn('?t=', sec)
        self.assertIn('%LOCALAPPDATA%' + BS + 'GreenhouseLab' + BS + 'ready.json', sec)
        self.assertNotIn('deleted when the app stops', sec)
        readme = (ROOT / 'README.md').read_text(encoding='utf-8')
        self.assertIn('SHA256', readme)
        self.assertIn('user profile', readme)


class LauncherSafety(unittest.TestCase):
    source = (ROOT / 'Launcher.cs').read_text(encoding='utf-8')

    def test_ready_file_is_validated(self):
        for text in ('^http://127' + BS + '.0' + BS + '.0' + BS + '.1:', '?n=', 'pythonw.exe', 'GetProcessById', 'MainModule'):
            self.assertIn(text, self.source)

    def test_no_shell_execute_on_unvalidated_text_and_exact_profile_match(self):
        self.assertIn('ValidUrl(', self.source)
        self.assertIn('--user-data-dir=', self.source)
        self.assertIn('/api/session-link', self.source)
        self.assertNotIn('s.Contains("--user-data-dir', self.source)


HARNESS = r"""
using System; using System.Reflection;
class H { static int Main(string[] a) {
  Type t = Assembly.LoadFrom(a[0]).GetType("Launcher");
  BindingFlags f = BindingFlags.NonPublic | BindingFlags.Static;
  MethodInfo valid = t.GetMethod("ValidUrl", f), ready = t.GetMethod("ParseReady", f), cmd = t.GetMethod("CommandUsesProfile", f);
  t.GetField("profile", f).SetValue(null, @"C:\Users\u\AppData\Local\GreenhouseLab\window");
  foreach (string line in Console.In.ReadToEnd().Split('\n')) {
    string[] p = line.TrimEnd('\r').Split('|');
    if (p[0] == "url") Console.WriteLine(valid.Invoke(null, new object[] { p[1], p.Length > 2 && p[2] != "" ? p[2] : null }));
    else if (p[0] == "cmd") Console.WriteLine(cmd.Invoke(null, new object[] { p[1] }));
    else if (p[0] == "ready") { object[] args = new object[] { p[1], null, null, null, 0 }; Console.WriteLine(ready.Invoke(null, args)); }
  }
  return 0; } }
"""
CSC_PATH = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe'


@unittest.skipUnless(os.name == 'nt' and Path(CSC_PATH).is_file(), 'needs the .NET compiler')
class LauncherValidationRuns(unittest.TestCase):
    """Compiles the launcher and calls its private validators through reflection. The window code is never started."""
    @classmethod
    def setUpClass(cls):
        import subprocess
        cls.tmp = tempfile.TemporaryDirectory()
        exe = Path(cls.tmp.name) / 'L.exe'
        done = subprocess.run([CSC_PATH, '/nologo', '/target:winexe', '/reference:System.Windows.Forms.dll', '/reference:System.Management.dll',
                               '/out:' + str(exe), str(ROOT / 'Launcher.cs')], capture_output=True, text=True)
        assert done.returncode == 0, done.stdout
        (Path(cls.tmp.name) / 'h.cs').write_text(HARNESS, encoding='utf-8')
        done = subprocess.run([CSC_PATH, '/nologo', '/out:' + str(Path(cls.tmp.name) / 'h.exe'), str(Path(cls.tmp.name) / 'h.cs')], capture_output=True, text=True)
        assert done.returncode == 0, done.stdout
        cls.exe = exe

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def run_cases(self, cases):
        import subprocess
        return subprocess.run([str(Path(self.tmp.name) / 'h.exe'), str(self.exe)], input=chr(10).join(cases), capture_output=True, text=True).stdout.split()

    def test_url_pattern(self):
        nonce = 'A' * 24
        good = 'http://127.0.0.1:5000/?n=' + nonce
        bad = ['http://127.0.0.1:5000/?n=short', 'http://localhost:5000/?n=' + nonce, 'https://127.0.0.1:5000/?n=' + nonce,
               'http://127.0.0.1:5000/?n=' + nonce + '&x=1', 'http://127.0.0.1:5000/?n=' + nonce + chr(34), 'http://127.0.0.1:5000/x?n=' + nonce,
               'file:///c:/windows/system32/calc.exe', 'http://127.0.0.1:5000@evil.example/?n=' + nonce, 'http://127.0.0.1:123456/?n=' + nonce,
               'http://127.0.0.1:5000/?n=' + nonce + ' --evil']
        out = self.run_cases(['url|' + good, 'url|' + good + '|5000', 'url|' + good + '|5001'] + ['url|' + b for b in bad])
        self.assertEqual(out, ['True', 'True', 'False'] + ['False'] * len(bad))

    def test_ready_file_fields(self):
        ok = '{"url": "http://127.0.0.1:5000/?n=%s", "token": "%s", "port": 5000, "pid": 42}' % ('B' * 24, 'T' * 30)
        cases = [ok, ok.replace('"port": 5000', '"port": 5001'), ok.replace('T' * 30, 'T' * 5), ok.replace(', "pid": 42', '')]
        self.assertEqual(self.run_cases(['ready|' + x for x in cases]), ['True', 'False', 'False', 'False'])

    def test_profile_argument_must_match_exactly(self):
        p = 'C:' + BS + 'Users' + BS + 'u' + BS + 'AppData' + BS + 'Local' + BS + 'GreenhouseLab' + BS + 'window'
        q = chr(34)
        cases = ['cmd|msedge.exe --app=x --user-data-dir=' + q + p + q + ' --no-first-run', 'cmd|msedge.exe --user-data-dir=' + p + ' --x',
                 'cmd|msedge.exe --user-data-dir=' + q + p + '-evil' + q, 'cmd|msedge.exe --user-data-dir=' + p + 'x', 'cmd|msedge.exe --other=' + p]
        self.assertEqual(self.run_cases(cases), ['True', 'True', 'False', 'False', 'False'])


if __name__ == '__main__':
    unittest.main()
