"""Local UI. No external service, account, or third-party Python dependency required."""
import argparse
import json
import secrets
import sys
import shutil
import tempfile
import threading
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote,urlparse
from persian_sunspace.data import InputError,load
from persian_sunspace.model import find_cli,inspect_model,run_scenarios,validate_request

ROOT=Path(__file__).parent.resolve()


def export_html(data):
    html=(ROOT/'web/index.html').read_text(encoding='utf-8')
    html=html.replace('<link rel="stylesheet" href="/style.css">','<style>'+(ROOT/'web/style.css').read_text(encoding='utf-8')+'</style>')
    html=html.replace('<script src="/locale.js"></script>','<script>'+(ROOT/'web/locale.js').read_text(encoding='utf-8')+'</script>')
    payload=json.dumps(data,ensure_ascii=False).replace('<','\\u003c')
    return html.replace('<script src="/app.js"></script>','<script>window.EMBEDDED_DATA='+payload+';</script><script>'+(ROOT/'web/app.js').read_text(encoding='utf-8')+'</script>')


class State:
    def __init__(self,folder):
        self.folder=Path(folder).resolve();self.folder.mkdir(parents=True,exist_ok=True)
        self.files={};self.jobs={};self.data=None;self.lock=threading.Lock()


class Handler(BaseHTTPRequestHandler):
    server_version='OpenStudioGreenhouseLab/0.3'
    def log_message(self,*args):pass
    def send(self,value,status=200,content_type='application/json; charset=utf-8',attachment=None):
        body=value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False).encode()
        self.send_response(status);self.send_header('Content-Type',content_type);self.send_header('Content-Length',str(len(body)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Cache-Control','no-store')
        if attachment:self.send_header('Content-Disposition','attachment; filename="'+attachment+'"')
        self.end_headers();self.wfile.write(body)
    def local(self):
        expected='127.0.0.1:'+str(self.server.server_address[1])
        return self.headers.get('Host')==expected and self.headers.get('Origin','http://'+expected)=='http://'+expected
    def do_GET(self):
        if not self.local():return self.send({'error':'Local access only'},403)
        path=urlparse(self.path).path;state=self.server.state
        static={'/':'index.html','/locale.js':'locale.js','/app.js':'app.js','/style.css':'style.css'}
        if path in static:
            file=ROOT/'web'/static[path];mime={'html':'text/html','js':'text/javascript','css':'text/css'}[file.suffix[1:]]
            return self.send(file.read_bytes(),content_type=mime+'; charset=utf-8')
        if path=='/api/status':return self.send({'openstudio':bool(find_cli())})
        if path=='/api/report' and state.data is not None:
            return self.send(export_html(state.data).encode(),content_type='text/html; charset=utf-8',attachment='OpenStudio_Temperature_Report.html')
        if path=='/preview' and state.data is not None:
            return self.send(export_html(state.data).encode(),content_type='text/html; charset=utf-8')
        if path.startswith('/api/job/'):
            job=state.jobs.get(path.rsplit('/',1)[1]);return self.send(job or {'error':'Job not found'},200 if job else 404)
        if path.startswith('/api/archive/'):
            id=path.rsplit('/',1)[1];job=state.jobs.get(id)
            if not job or job['status']!='complete':return self.send({'error':'Not ready'},404)
            return self.send((state.folder/id/'scenarios.zip').read_bytes(),content_type='application/zip',attachment='OpenStudio_Scenarios.zip')
        if path.startswith('/api/result/'):
            parts=path.split('/')
            if len(parts)!=5:return self.send({'error':'Result not found'},404)
            id,case=parts[3:]
            job=state.jobs.get(id)
            if not job or case not in {r['id'] for r in job.get('result',{}).get('results',[]) if r['status']=='success'}:return self.send({'error':'Result not found'},404)
            state.data=load(state.folder/id/case/'run/eplusout.sql');return self.send(state.data)
        return self.send({'error':'Not found'},404)
    def do_POST(self):
        if not self.local():return self.send({'error':'Local access only'},403)
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=250*1024*1024:raise InputError('حجم فایل باید بین صفر و ۲۵۰ مگابایت باشد.')
            if self.path=='/api/run' and length>65536:raise InputError('تنظیمات بیش از حد بزرگ است.')
            body=self.rfile.read(length);state=self.server.state
            if self.path=='/api/shutdown':
                if any(j['status']=='running' for j in state.jobs.values()):raise InputError('برای بستن ابزار تا پایان مقایسه صبر کن.')
                self.send({'status':'closed'});threading.Thread(target=self.server.shutdown,daemon=True).start();return
            if self.path in ['/api/outputs','/api/model','/api/weather']:
                name=Path(unquote(self.headers.get('X-Filename','input'))).name;suffix=Path(name).suffix.lower()
                allowed={'/api/outputs':{'.sql','.csv'},'/api/model':{'.osm'},'/api/weather':{'.epw'}}[self.path]
                if suffix not in allowed:raise InputError('نوع فایل برای این بخش مناسب نیست.')
                id=secrets.token_hex(12);folder=state.folder/id;folder.mkdir();file=folder/('input'+suffix);file.write_bytes(body);state.files[id]=file
                if self.path=='/api/outputs':
                    state.data=load(file);state.data['source']=name;return self.send(state.data)
                if self.path=='/api/model':return self.send({'id':id,'name':name,**inspect_model(file,folder)})
                if not body.startswith(b'LOCATION,'):raise InputError('فایل EPW معتبر نیست.')
                return self.send({'id':id,'name':name})
            if self.path=='/api/run':
                config=json.loads(body)
                if not isinstance(config,dict) or not all(isinstance(config.get(key),str) for key in ('model_id','weather_id')):
                    raise InputError('شناسهٔ مدل و آب‌وهوا معتبر نیست.')
                model=state.files.get(config.pop('model_id'));weather=state.files.get(config.pop('weather_id'))
                if model is None or weather is None or model.suffix!='.osm' or weather.suffix!='.epw':raise InputError('ابتدا مدل و آب‌وهوا را انتخاب کن.')
                validate_request(config)
                with state.lock:
                    if any(j['status']=='running' for j in state.jobs.values()):raise InputError('یک مقایسه در حال اجراست؛ تا پایان آن صبر کن.')
                    id=secrets.token_hex(12);state.jobs[id]={'status':'running','message':'آماده‌سازی سناریوها'}
                def work():
                    d=state.folder/id;d.mkdir(exist_ok=True)
                    try:
                        report=run_scenarios(model,weather,config,d,lambda msg:state.jobs[id].update(message=msg))
                        shutil.copy2(weather,d/'weather.epw')
                        with zipfile.ZipFile(d/'scenarios.zip','w',zipfile.ZIP_DEFLATED) as z:
                            for p in d.rglob('*'):
                                if p.is_file() and p.suffix in {'.osm','.idf','.sql','.json','.epw','.err','.end','.log'}:z.write(p,p.relative_to(d))
                        state.jobs[id].update(status='complete',result=report)
                    except Exception as e:state.jobs[id].update(status='failed',message=str(e))
                threading.Thread(target=work,daemon=True).start();return self.send({'id':id},202)
            return self.send({'error':'Not found'},404)
        except (InputError,ValueError,KeyError) as e:self.send({'error':str(e)},400)
        except Exception:self.send({'error':'خطای پردازش؛ گزارش برنامه را بررسی کن.'},500)


def create_server(folder,port=0):
    server=ThreadingHTTPServer(('127.0.0.1',port),Handler);server.state=State(folder);return server


def main():
    p=argparse.ArgumentParser();p.add_argument('--port',type=int,default=0);p.add_argument('--no-browser',action='store_true');p.add_argument('--workspace',default=str(Path.home()/'OpenStudio-Greenhouse-Lab-Results'));args=p.parse_args()
    server=create_server(args.workspace,args.port);url='http://127.0.0.1:'+str(server.server_address[1])
    if sys.stdout is None:sys.stdout=open(server.state.folder/'application.log','a',encoding='utf-8')
    if sys.stderr is None:sys.stderr=sys.stdout
    print(url,flush=True)
    if not args.no_browser:webbrowser.open(url)
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()

if __name__=='__main__':main()
