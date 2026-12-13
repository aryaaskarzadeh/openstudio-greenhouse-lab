"""Bounded scenario evaluation; source model and thermostat settings stay untouched."""
import copy
import hashlib
import itertools
import json
import os
import shutil
import sqlite3
import subprocess
from pathlib import Path
from . import safepath
from .data import InputError, UserError, guard_sqlite, load

HERE = Path(__file__).parent


def usable_cli(path):
    """A path the user or an install gave us, if it is an existing openstudio executable.
    On Windows only a real .exe counts: never a .bat, .cmd or script."""
    try:
        p = Path(path).expanduser()
        if not safepath.is_local(p):
            return None
        if not p.is_file() or p.stem.lower() != 'openstudio':
            return None
        if os.name == 'nt' and p.suffix.lower() != '.exe':
            return None
        return str(p.resolve())
    except (OSError, ValueError):
        return None


def detected_installs():
    """OpenStudio installs found by the setup doctor, each with the CLI inside it. Program Files and the user's own
    Programs folder come first; folders under the drive root count only when a trusted account owns them."""
    from . import openstudio_setup as setup
    found = []
    try:
        installs = setup.find_installs(setup.install_roots())
    except OSError:
        installs = []
    for i in installs:
        cli = i['folder'] / ('bin/openstudio.exe' if os.name == 'nt' else 'bin/openstudio')
        if usable_cli(cli):
            found.append({'kind': i['kind'], 'folder': str(i['folder']), 'version': i['version'], 'energyplus': i['energyplus'], 'cli': str(cli)})
    return found


def find_cli(configured=None):
    """The CLI to use: the setting, OPENSTUDIO_CLI, an install the doctor finds (trusted ones only), then PATH.
    Finding a program never runs it."""
    for choice in (configured, os.environ.get('OPENSTUDIO_CLI')):
        if choice and usable_cli(choice):
            return usable_cli(choice)
    try:
        installs = detected_installs()
    except Exception:  # detection must never stop the app from starting
        installs = []
    if installs:
        return installs[0]['cli']
    return shutil.which('openstudio') and usable_cli(shutil.which('openstudio'))


def version_from_path(cli):
    """The OpenStudio version named by the install folder (OpenStudioApplication-1.12.0-rc2, OpenStudio-3.11.0), without running anything."""
    from . import openstudio_setup as setup
    for folder in list(Path(cli).parents)[:4]:
        found = setup.VERSION_RE.search(folder.name)
        if found:
            return found[1]
    return ''


_versions = {}


def cli_version(cli):
    """Text of `openstudio --version`, e.g. 3.11.0 (cached per path). This RUNS the program: call it only for a CLI
    the user chose or confirmed, never for one that was merely found."""
    if cli not in _versions:
        flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
        try:
            done = subprocess.run([cli, '--version'], capture_output=True, text=True, timeout=30, creationflags=flags, check=False)
            _versions[cli] = (done.stdout or '').strip().splitlines()[0][:60] if done.returncode == 0 and done.stdout.strip() else ''
        except (OSError, subprocess.SubprocessError):
            _versions[cli] = ''
    return _versions[cli]


def execute(args, cwd, log, timeout=600, job=None):
    """Run a program, logging to `log`. With a job, the process is registered as job.proc so Cancel can kill its whole tree."""
    from .study import kill_tree, popen_kwargs
    with open(log, 'w', encoding='utf-8') as out:
        proc = subprocess.Popen([str(x) for x in args], cwd=cwd, stdout=out, stderr=subprocess.STDOUT, **popen_kwargs())  # nosec B603
        if job is not None:
            job.proc = proc
        try:
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired as e:
            kill_tree(proc)
            proc.wait()
            raise InputError('زمان اجرای سناریو تمام شد؛ گزارش اجرا را بررسی کنید.') from e
        finally:
            if job is not None:
                job.proc = None
    if job is not None and job.cancelled:
        raise InputError('اجرا لغو شد.')
    if proc.returncode:
        raise InputError('اجرای نرم‌افزار ناموفق بود؛ '+str(Path(log).name)+' را بررسی کنید.')


def bridge(cli, config, folder, job=None):
    p = folder/'bridge_config.json'
    p.write_text(json.dumps(config), encoding='utf-8')
    execute([cli, HERE/'bridge.rb', p], folder, folder/'openstudio.log', job=job)


def inspect_model(model, folder, cli=None):
    cli = cli or find_cli()
    if not cli:
        raise UserError('OpenStudio was not found. Set its path in Settings, or set OPENSTUDIO_CLI.', 'OpenStudio پیدا نشد. مسیر آن را در تنظیمات بگذارید یا OPENSTUDIO_CLI را تنظیم کنید.')
    folder = Path(folder).resolve(); folder.mkdir(parents=True, exist_ok=True)
    result = folder/'inspection.json'
    bridge(cli, {'action':'inspect','model':str(Path(model).resolve()),'result':str(result)}, folder)
    return json.loads(result.read_text(encoding='utf-8'))


def evaluate(sql, room, sun, limits):
    """Use native timestep temperatures for constraints, never hourly averaged peaks."""
    c = sqlite3.connect(Path(sql).resolve().as_uri()+'?mode=ro', uri=True)
    try:
        guard_sqlite(c)
        catalog=c.execute('SELECT ReportDataDictionaryIndex,Name,KeyValue,ReportingFrequency FROM ReportDataDictionary').fetchall()
        envs=c.execute('SELECT EnvironmentPeriodIndex FROM EnvironmentPeriods WHERE EnvironmentType=3').fetchall()
        if len(envs)!=1:raise InputError('برای مقایسهٔ سناریوها، یک دورهٔ آب‌وهوایی مشخص لازم است.')
        def raw(name, zone):
            choices=[r for r in catalog if r[1]==name and (r[2] or '').casefold()==zone.casefold() and r[3] in ('Zone Timestep','Timestep')]
            if not choices:raise InputError('متغیر ضروری برای ارزیابی قیود موجود نیست: '+name+' / '+zone)
            rows=c.execute('''SELECT r.Value,t.Interval,t.Year,t.Month,t.Day,t.Hour,t.Minute FROM ReportData r JOIN Time t USING(TimeIndex)
                  WHERE r.ReportDataDictionaryIndex=? AND COALESCE(t.WarmupFlag,0)=0 AND t.EnvironmentPeriodIndex=? ORDER BY t.TimeIndex''',(choices[0][0],envs[0][0])).fetchall()
            if not rows:raise InputError('خروجی زمانی خالی است.')
            return rows
        st=raw('Zone Mean Air Temperature',sun)
        rt=raw('Zone Mean Air Temperature',room) if room else st
        heat=raw('Zone Air System Sensible Heating Energy',room or sun)
        cool=raw('Zone Air System Sensible Cooling Energy',room or sun)
        if not (len(rt)==len(st)==len(heat)==len(cool)):
            raise InputError('پوشش زمانی خروجی‌ها برای مقایسه برابر نیست.')
        if any([r[2:] for r in other]!=[r[2:] for r in rt] for other in [st,heat,cool]):
            raise InputError('زمان رکوردها برای ارزیابی برابر نیست.')
        signature=hashlib.sha256(json.dumps([r[2:] for r in rt]).encode()).hexdigest()
        total_h=sum(r[1]/60 for r in rt)
        room_bad=sum(r[1]/60 for r in rt if r[0]<limits['room_min'] or r[0]>limits['room_max']) if room else None
        sun_bad=sum(r[1]/60 for r in st if r[0]<limits['sun_min'] or r[0]>limits['sun_max'])
        return {'heating_kWh':sum(r[0] for r in heat)/3600000,'cooling_kWh':sum(r[0] for r in cool)/3600000,
                'room_min_C':min(r[0] for r in rt) if room else None,'room_max_C':max(r[0] for r in rt) if room else None,
                'target_zone':room or sun,'standalone':not room,
                'sun_degree_hours':sum(max(0,limits['sun_min']-v,v-limits['sun_max'])*dt/60 for v,dt,*_ in st),
                'sun_min_C':min(r[0] for r in st),'sun_max_C':max(r[0] for r in st),
                'room_violation_hours':room_bad,'sun_violation_hours':sun_bad,'coverage_hours':total_h,
                'timeline_sha256':signature,'feasible':(not room or room_bad<=limits['allowed_room_hours']+1e-8) and sun_bad<=limits['allowed_sun_hours']+1e-8}
    finally:c.close()


def validate_request(config):
    mode=config.get('project_type','attached')
    if mode not in ('standalone','attached') or not isinstance(config.get('sunspace_zone'),str) or not config['sunspace_zone'].strip():
        raise InputError('Select a project type and greenhouse zone.')
    standalone=mode=='standalone'
    if standalone and (config.get('airflow') or config.get('room_zone')):
        raise InputError('Standalone mode cannot add a room or interzone transfer.')
    if not standalone and (not isinstance(config.get('room_zone'),str) or not config['room_zone'].strip() or config['room_zone'].casefold()==config['sunspace_zone'].casefold()):
        raise InputError('زون اتاق و گلخانه را جداگانه انتخاب کنید.')
    limits=config.get('limits',{})
    for zone in (['sun'] if standalone else ['room','sun']):
        low,high=zone+'_min',zone+'_max'
        k='allowed_'+zone+'_hours'
        if not isinstance(limits,dict) or any(type(limits.get(key)) not in (int,float) for key in (low,high,k)):
            raise InputError('Temperature bounds and allowed hours must be numbers.')
        if not (-50<=limits[low]<limits[high]<=100):
            raise InputError('حد پایین و بالای دما معتبر نیست.')
        if not 0<=limits[k]<=8784:raise InputError('ساعت مجاز نقض قید معتبر نیست.')
    if config.get('shade',{}).get('mode','keep') not in ('keep','off','seasonal'):
        raise InputError('حالت سایه‌بان معتبر نیست.')
    mass=config.get('mass',{'type':'none'})
    if mass.get('type','none') not in ('none','water','concrete','brick','stone'):raise InputError('جرم حرارتی ناشناخته است.')
    if mass.get('type')!='none':
        if float(mass.get('count',0))!=int(mass.get('count',0)):raise InputError('تعداد واحدها باید عدد صحیح باشد.')
        if not 1<=int(mass.get('count',0))<=100 or not 1<=float(mass.get('liters_each',0))<=2000:
            raise InputError('تعداد یا حجم جرم حرارتی معتبر نیست.')
    return config


def scenario_configs(config):
    validate_request(config)
    selected={'sunspace_zone':config['sunspace_zone'],'mass':config.get('mass',{'type':'none'}),'shade':config.get('shade',{'mode':'keep'})}
    scenarios=[('baseline',None)]
    if config.get('compare',True):
        counts=[0]
        if selected['mass'].get('type')!='none':counts+=sorted(set([max(1,int(selected['mass']['count'])//2),int(selected['mass']['count'])]))
        mode=selected['shade'].get('mode','keep')
        modes=['keep'] if mode=='keep' else ['keep',mode]
        for count,mode in itertools.product(counts,modes):
            if not count and mode=='keep':continue
            c=copy.deepcopy(selected);c['mass']['type']=selected['mass'].get('type','water') if count else 'none'
            c['mass']['count']=count;c['shade']['mode']=mode
            scenarios.append((f'mass_{count}_shade_{mode}',c))
    else:scenarios.append(('selected',selected))
    if len(scenarios)>12:raise InputError('حداکثر ۱۲ سناریو در هر مقایسه مجاز است.')
    return scenarios


def choose_best(results):
    valid=[r for r in results if r.get('status')=='success' and r['metrics']['feasible']]
    def score(row):
        m=row['metrics']
        return (m['heating_kWh']+m['cooling_kWh'],m['sun_degree_hours'] if m.get('standalone') else 0)
    return min(valid,key=score) if valid else None


def run_scenarios(model, epw, config, folder, progress=lambda x:None, cli=None, job=None):
    cli=cli or find_cli()
    if not cli:raise InputError('OpenStudio CLI پیدا نشد.')
    cli=Path(cli).resolve();energy=cli.parent.parent/'EnergyPlus'/('energyplus.exe' if os.name=='nt' else 'energyplus')
    if not energy.is_file():raise InputError('EnergyPlus همراه OpenStudio پیدا نشد؛ نصب کامل OpenStudio Application لازم است.')
    folder=Path(folder).resolve();folder.mkdir(parents=True,exist_ok=True)
    model=Path(model).resolve();epw=Path(epw).resolve()
    if not epw.read_bytes().removeprefix(b'\xef\xbb\xbf').startswith(b'LOCATION,'):raise InputError('فایل آب‌وهوا EPW معتبر نیست.')
    model_hash=hashlib.sha256(model.read_bytes()).hexdigest();weather_hash=hashlib.sha256(epw.read_bytes()).hexdigest()
    results=[];baseline_signature=None
    for label,retrofit in scenario_configs(config):
        if job is not None and job.cancelled:break
        progress('اجرای سناریو: '+label)
        d=folder/label;d.mkdir(exist_ok=True)
        setup={'action':'prepare','model':str(model),'epw':str(epw),'retrofit':retrofit,'output_model':str(d/'model.osm'),'idf':str(d/'model.idf'),'result':str(d/'assumptions.json')}
        if config.get('airflow'):setup['airflow']=config['airflow']
        try:
            bridge(cli,setup,d,job)
            execute([energy,'-x','-w',epw,'-d',d/'run',d/'model.idf'],d,d/'energyplus.log',job=job)
            end=(d/'run/eplusout.end').read_text()
            if 'Completed Successfully' not in end or ' 0 Severe Errors' not in end:raise InputError('EnergyPlus بدون خطای شدید تمام نشده است.')
            metrics=evaluate(d/'run/eplusout.sql',config.get('room_zone'),config['sunspace_zone'],config['limits'])
            if baseline_signature is None:baseline_signature=metrics['timeline_sha256']
            if metrics['timeline_sha256']!=baseline_signature:raise InputError('بازهٔ زمانی سناریو با خط پایه متفاوت است.')
            results.append({'id':label,'status':'success','retrofit':retrofit,'metrics':metrics,'energyplus_end':end.strip(),'assumptions':json.loads((d/'assumptions.json').read_text())})
        except (InputError,OSError,sqlite3.Error,ValueError) as e:
            results.append({'id':label,'status':'failed','error':str(e)})
        (folder/'comparison.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
    if job is not None and job.cancelled:raise InputError('اجرا لغو شد.')
    if hashlib.sha256(model.read_bytes()).hexdigest()!=model_hash:raise RuntimeError('Source model unexpectedly changed.')
    best=choose_best(results) if results[0]['status']=='success' else None
    report={'source_sha256':model_hash,'weather_sha256':weather_hash,'criteria':config['limits'],'results':results,'best':best['id'] if best else None,
            'conclusion':'کمترین بار حرارتی در سناریوهای آزموده‌شده با رعایت قیود.' if best else 'هیچ سناریوی موفقی همهٔ قیود را رعایت نکرد؛ برندهٔ مجاز وجود ندارد.'}
    report.update(project_type=config.get('project_type','attached'),target_zone=config.get('room_zone') or config['sunspace_zone'],greenhouse_zone=config['sunspace_zone'])
    if results[0]['status']!='success':report['conclusion']='مقایسه بدون خط پایهٔ موفق ممکن نیست.'
    (folder/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    progress(report['conclusion'])
    return report
