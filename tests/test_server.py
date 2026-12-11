import json,tempfile,threading,unittest,urllib.request,urllib.error
from app import create_server,export_html
class ServerTests(unittest.TestCase):
 def test_bad_result_path(self):
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(self.url+'/api/result/extra/path/segment')
  self.assertEqual(e.exception.code,404)
 def test_wrong_json_shape(self):
  for payload in [b'[]',b'{"model_id":[],"weather_id":"abc"}']:
   with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(self.url+'/api/run',data=payload)
   self.assertEqual(e.exception.code,400)
 def test_private_results_no_cache_or_framing(self):
  with urllib.request.urlopen(self.url+'/api/status') as r:
   self.assertEqual(r.headers['Cache-Control'],'no-store')
   self.assertEqual(r.headers['X-Frame-Options'],'DENY')
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.server=create_server(self.tmp.name);self.url='http://127.0.0.1:'+str(self.server.server_address[1]);self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
 def tearDown(self):self.server.shutdown();self.server.server_close();self.tmp.cleanup()
 def test_static(self):self.assertIn('text/html',urllib.request.urlopen(self.url).headers['Content-Type'])
 def test_upload_and_report(self):
  req=urllib.request.Request(self.url+'/api/outputs',data=b'wxDVFileHeaderVer.1\nRoom\n0.5\n1\nC\n20\n21\n',headers={'X-Filename':'test.csv'})
  d=json.load(urllib.request.urlopen(req));self.assertEqual(d['source'],'test.csv');report=urllib.request.urlopen(self.url+'/api/report').read().decode();self.assertIn('window.EMBEDDED_DATA=',report);self.assertNotIn('src="/app.js"',report)
 def test_cross_origin_rejected(self):
  req=urllib.request.Request(self.url+'/api/status',headers={'Origin':'https://example.com'})
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req)
  self.assertEqual(e.exception.code,403)
 def test_no_path_traversal(self):
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(self.url+'/../../app.py')
  self.assertEqual(e.exception.code,404)
 def test_reject_extension(self):
  req=urllib.request.Request(self.url+'/api/outputs',data=b'bad',headers={'X-Filename':'code.exe'})
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req)
  self.assertEqual(e.exception.code,400)
 def test_embedded_script_injection_escaped(self):
  report=export_html({'source':'</script><script>alert(1)</script>'});self.assertNotIn('"</script><script>',report)
 def test_export_preserves_strings(self):
  import re
  report=export_html({'source':'<original>'});payload=re.search(r'window.EMBEDDED_DATA=(.*?);</script>',report).group(1)
  self.assertEqual(json.loads(payload)['source'],'<original>')
 def test_null_origin_rejected(self):
  req=urllib.request.Request(self.url+'/api/status',headers={'Origin':'null'})
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req)
  self.assertEqual(e.exception.code,403)
 def test_host_rebinding_rejected(self):
  req=urllib.request.Request(self.url+'/api/status',headers={'Host':'attacker.example'})
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req)
  self.assertEqual(e.exception.code,403)
 def test_oversize_body_rejected_before_read(self):
  req=urllib.request.Request(self.url+'/api/outputs',data=None,method='POST',headers={'X-Filename':'test.csv','Content-Length':str(251*1024*1024)})
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req,timeout=4)
  self.assertEqual(e.exception.code,400)
 def test_run_requires_owned_inputs(self):
  req=urllib.request.Request(self.url+'/api/run',data=b'{"model_id":"../../secret","weather_id":"fake"}')
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req)
  self.assertEqual(e.exception.code,400)
 def test_nonexistent_archive_denied(self):
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(self.url+'/api/archive/not-a-job')
  self.assertEqual(e.exception.code,404)
 def test_malformed_json_rejected(self):
  req=urllib.request.Request(self.url+'/api/run',data=b'{broken')
  with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.urlopen(req)
  self.assertEqual(e.exception.code,400)
 def test_standalone_localization(self):
  report=export_html({'source':'sample','series':[]})
  self.assertIn('lang="en" dir="ltr"',report)
  self.assertIn('data-locale="fa"',report)
  self.assertNotIn('src="/locale.js"',report)
  self.assertIn('Copyright (c) 2026 dimah-kz',report)
  self.assertIn('root.ToolkitLocale=api',report)
if __name__=='__main__':unittest.main()
