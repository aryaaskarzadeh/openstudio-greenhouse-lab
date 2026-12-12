import http.client
import json
import re
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

from app import create_server, export_html


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = tempfile.TemporaryDirectory()
        import os
        self._old = os.environ.get('GREENHOUSE_LAB_HOME')
        os.environ['GREENHOUSE_LAB_HOME'] = self.home.name
        self.server = create_server(self.tmp.name)
        self.port = self.server.server_address[1]
        self.token = self.server.state.token
        self.url = 'http://127.0.0.1:' + str(self.port)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        import os
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()
        self.home.cleanup()
        if self._old is None:
            os.environ.pop('GREENHOUSE_LAB_HOME', None)
        else:
            os.environ['GREENHOUSE_LAB_HOME'] = self._old

    def request(self, path, data=None, headers=None, token=True, method=None):
        h = dict(headers or {})
        if token:
            h.setdefault('X-GL-Token', self.token)
        return urllib.request.Request(self.url + path, data=data, headers=h, method=method)

    def open(self, path, **kw):
        return urllib.request.urlopen(self.request(path, **kw))

    def code(self, path, **kw):
        try:
            self.open(path, **kw)
        except urllib.error.HTTPError as e:
            return e.code
        return 200

    def raw(self, method, path, headers=None, body=None):
        """A request with exact headers (http.client lets us set Host and omit Origin)."""
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        c.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        for k, v in (headers or {}).items():
            c.putheader(k, v)
        c.endheaders(body)
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, dict(r.getheaders()), data


class ServerTests(Base):
    def test_bad_result_path(self):
        self.assertEqual(self.code('/api/result/extra/path/segment'), 404)

    def test_wrong_json_shape(self):
        for payload in [b'[]', b'{"model_id":[],"weather_id":"abc"}']:
            self.assertEqual(self.code('/api/run', data=payload), 400)

    def test_private_results_no_cache_or_framing(self):
        with self.open('/api/status') as r:
            self.assertEqual(r.headers['Cache-Control'], 'no-store')
            self.assertEqual(r.headers['X-Frame-Options'], 'DENY')

    def test_static(self):
        self.assertIn('text/html', self.open('/').headers['Content-Type'])
        self.assertIn('text/javascript', self.open('/shell.js').headers['Content-Type'])

    def test_index_has_content_security_policy(self):
        self.assertIn("object-src 'none'", self.open('/').headers['Content-Security-Policy'])

    def test_upload_and_report(self):
        req = self.request('/api/outputs', data=b'wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20\n21\n', headers={'X-Filename': 'test.csv'})
        d = json.load(urllib.request.urlopen(req))
        self.assertEqual(d['source'], 'test.csv')
        report = self.open('/api/report').read().decode()
        self.assertIn('window.EMBEDDED_DATA=', report)
        self.assertNotIn('src="/app.js"', report)
        self.assertNotIn('src="/shell.js"', report)

    def test_cross_origin_rejected(self):
        self.assertEqual(self.code('/api/status', headers={'Origin': 'https://example.com'}), 403)

    def test_no_path_traversal(self):
        self.assertEqual(self.code('/../../app.py'), 404)

    def test_reject_extension(self):
        self.assertEqual(self.code('/api/outputs', data=b'bad', headers={'X-Filename': 'code.exe'}), 400)

    def test_embedded_script_injection_escaped(self):
        report = export_html({'source': '</script><script>alert(1)</script>'})
        self.assertNotIn('"</script><script>', report)

    def test_export_preserves_strings(self):
        report = export_html({'source': '<original>'})
        payload = re.search(r'window.EMBEDDED_DATA=(.*?);</script>', report).group(1)
        self.assertEqual(json.loads(payload)['source'], '<original>')

    def test_null_origin_rejected(self):
        self.assertEqual(self.code('/api/status', headers={'Origin': 'null'}), 403)

    def test_host_rebinding_rejected(self):
        self.assertEqual(self.code('/api/status', headers={'Host': 'attacker.example'}), 403)

    def test_oversize_body_rejected_before_read(self):
        req = self.request('/api/outputs', method='POST', headers={'X-Filename': 'test.csv', 'Content-Length': str(251 * 1024 * 1024)})
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req, timeout=4)
        self.assertEqual(e.exception.code, 400)

    def test_per_kind_upload_limits(self):
        for path, name in (('/api/model', 'a.osm'), ('/api/weather', 'a.epw')):
            req = self.request(path, method='POST', headers={'X-Filename': name, 'Content-Length': str(120 * 1024 * 1024)})
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(req, timeout=4)
            self.assertEqual(e.exception.code, 400)

    def test_json_endpoints_are_small(self):
        req = self.request('/api/study/run', method='POST', headers={'Content-Length': '70000'})
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req, timeout=4)
        self.assertEqual(e.exception.code, 400)

    def test_chunked_upload_rejected(self):
        status, _, _ = self.raw('POST', '/api/outputs', {'Host': '127.0.0.1:%d' % self.port, 'X-GL-Token': self.token,
                                                     'X-Filename': 'a.csv', 'Transfer-Encoding': 'chunked'}, b'0\r\n\r\n')
        self.assertEqual(status, 411)

    def test_run_requires_owned_inputs(self):
        self.assertEqual(self.code('/api/run', data=b'{"model_id":"../../secret","weather_id":"fake"}'), 400)

    def test_nonexistent_archive_denied(self):
        self.assertEqual(self.code('/api/archive/not-a-job'), 404)

    def test_malformed_json_rejected(self):
        self.assertEqual(self.code('/api/run', data=b'{broken'), 400)

    def test_standalone_localization(self):
        report = export_html({'source': 'sample', 'series': []})
        self.assertIn('lang="en" dir="ltr"', report)
        self.assertIn('data-locale="fa"', report)
        self.assertNotIn('src="/locale.js"', report)
        self.assertIn('Copyright (c) 2026 dimah-kz', report)
        self.assertIn('root.ToolkitLocale=api', report)

    def test_listens_on_loopback_only(self):
        self.assertEqual(self.server.server_address[0], '127.0.0.1')


class TokenTests(Base):
    def test_api_without_token_is_403(self):
        for path in ('/api/status', '/api/settings', '/api/recent', '/api/templates', '/api/job/x', '/app.js', '/style.css', '/preview'):
            self.assertEqual(self.code(path, token=False), 403, path)

    def test_post_without_token_is_403(self):
        for path in ('/api/shutdown', '/api/run', '/api/outputs', '/api/open-path', '/api/settings', '/api/shortcuts', '/api/study/run'):
            self.assertEqual(self.code(path, data=b'{}', token=False), 403, path)

    def test_refused_post_body_is_drained_so_the_403_arrives(self):
        # Windows resets a socket closed with unread data; the client must still see the 403.
        body = b'{"x": "' + b'a' * 32000 + b'"}'
        for _ in range(30):
            status, headers, _ = self.raw('POST', '/api/run', {'Host': '127.0.0.1:%d' % self.port,
                                                              'Content-Type': 'application/json',
                                                              'Content-Length': str(len(body))}, body)
            self.assertEqual(status, 403)
            self.assertEqual(headers.get('Connection', '').lower(), 'close')

    def test_wrong_token_is_403(self):
        self.assertEqual(self.code('/api/status', headers={'X-GL-Token': 'x' * 43}), 403)
        self.assertEqual(self.code('/api/status', headers={'X-GL-Token': ''}, token=False), 403)

    def test_token_is_random_per_server(self):
        other = create_server(self.tmp.name)
        try:
            self.assertNotEqual(other.state.token, self.token)
            self.assertGreaterEqual(len(self.token), 32)
        finally:
            other.server_close()

    def test_index_without_session_is_403_page(self):
        status, _, body = self.raw('GET', '/', {'Host': '127.0.0.1:%d' % self.port})
        self.assertEqual(status, 403)
        self.assertNotIn(self.token.encode(), body)

    def test_one_time_url_sets_httponly_strict_cookie_and_redirects(self):
        nonce = self.server.state.new_nonce()
        status, headers, _ = self.raw('GET', '/?n=' + nonce, {'Host': '127.0.0.1:%d' % self.port})
        self.assertEqual(status, 303)
        self.assertEqual(headers['Location'], '/')
        cookie = headers['Set-Cookie']
        self.assertIn('HttpOnly', cookie)
        self.assertIn('SameSite=Strict', cookie)
        self.assertIn('gl_session_%d=%s' % (self.port, self.token), cookie)
        self.assertNotIn(nonce, cookie)  # the cookie holds the session secret, not the nonce
        pair = cookie.split(';')[0]
        status, _, body = self.raw('GET', '/', {'Host': '127.0.0.1:%d' % self.port, 'Cookie': pair})
        self.assertEqual(status, 200)
        self.assertIn(b'<title>Greenhouse Lab</title>', body)
        status, _, body = self.raw('GET', '/api/status', {'Host': '127.0.0.1:%d' % self.port, 'Cookie': pair})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)['app_version'], __import__('persian_sunspace').__version__)

    def test_wrong_nonce_gets_no_cookie(self):
        status, headers, _ = self.raw('GET', '/?n=wrong', {'Host': '127.0.0.1:%d' % self.port})
        self.assertEqual(status, 403)
        self.assertNotIn('Set-Cookie', headers)

    def test_cookie_of_another_port_does_not_work(self):
        status, _, _ = self.raw('GET', '/api/status', {'Host': '127.0.0.1:%d' % self.port, 'Cookie': 'gl_session_1=' + self.token})
        self.assertEqual(status, 403)

    def test_host_and_origin_checked_even_with_token(self):
        self.assertEqual(self.code('/api/status', headers={'Host': 'localhost:%d' % self.port}), 403)
        self.assertEqual(self.code('/api/status', headers={'Origin': 'http://127.0.0.1:1'}), 403)
        self.assertEqual(self.code('/api/status', headers={'Origin': 'http://127.0.0.1:%d' % self.port}), 200)


class ShutdownTests(Base):
    def test_shutdown_needs_token(self):
        self.assertEqual(self.code('/api/shutdown', data=b'{}', token=False), 403)
        self.assertTrue(self.thread.is_alive())

    def test_shutdown_checks_host_and_origin(self):
        self.assertEqual(self.code('/api/shutdown', data=b'{}', headers={'Origin': 'https://evil.example'}), 403)
        self.assertEqual(self.code('/api/shutdown', data=b'{}', headers={'Host': 'evil.example'}), 403)
        self.assertTrue(self.thread.is_alive())

    def test_shutdown_stops_the_server(self):
        with self.open('/api/shutdown', data=b'{}') as r:
            self.assertEqual(json.load(r), {'status': 'closed'})
        self.thread.join(5)
        self.assertFalse(self.thread.is_alive())

    def test_shutdown_waits_for_running_job_unless_forced(self):
        from persian_sunspace.study import Job
        job = Job('study')
        self.server.state.jobs[job.id] = job
        self.assertEqual(self.code('/api/shutdown', data=b'{}'), 400)
        self.assertTrue(self.thread.is_alive())
        self.open('/api/shutdown', data=b'{"force": true}').read()
        self.assertTrue(job.cancelled)
        self.thread.join(5)
        self.assertFalse(self.thread.is_alive())


if __name__ == '__main__':
    unittest.main()
