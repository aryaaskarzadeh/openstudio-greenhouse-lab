"""Build the standalone project site from the public tree and release archives."""
import base64
import hashlib
import json
import math
import textwrap
import sys
import shutil
import zipfile
from pathlib import Path
from persian_sunspace.data import load
from persian_sunspace.server import export_html

def build_review(root, output):
    """Use only the public template and invented hourly inputs in the demo."""
    src = (root/'measures/greenhouse_performance_report/measure.rb').read_text(encoding='utf-8')
    template = textwrap.dedent(src.split("TEMPLATE = <<~'HTML'\n", 1)[1].split('\n  HTML', 1)[0])
    # Reuse the native template offline. The page never needs to post model data.
    toggle = "if(__START_FA__)$('lang').click();"
    template = template.replace('</script>', toggle + '</script>', 1)
    app = (root/'site/lab.js').read_text(encoding='utf-8')
    sample = (root/'examples/synthetic_demo.csv').read_text(encoding='utf-8')
    # A blob opened from the workspace inherits the page's CSP. Keep the CSV
    # in an inert JSON block and allow only the known report script by hash.
    offline = template.replace('<script>', '<script type="application/json" id="results">__GREENHOUSE_DATA__</script><script>', 1)
    offline = offline.replace('const data=__GREENHOUSE_DATA__;', "const data=JSON.parse(document.getElementById('results').textContent);")
    script = offline.split('<script>', 1)[1].split('</script>', 1)[0]
    allowed = []
    for mode in ('true', 'false'):
        digest = hashlib.sha256(script.replace('__START_FA__', mode).encode()).digest()
        allowed.append("'sha256-" + base64.b64encode(digest).decode() + "'")
    home = output/'csv.html'
    home.write_text(home.read_text(encoding='utf-8').replace("script-src 'self';", "script-src 'self' " + ' '.join(allowed) + ';'), encoding='utf-8')
    (output/'lab.js').write_text('window.labTemplate=' + json.dumps(offline) +
        ';\nwindow.labExample=' + json.dumps(sample) + ';\n' + app, encoding='utf-8')
    template = template.replace('__START_FA__', """(()=>{try{return localStorage.getItem('ost-language')==='fa'}catch{return false}})()""")
    hours = range(72)
    dates = [f'07-{1+i//24:02} {i%24:02}:00' for i in hours]
    sun = [max(0, math.sin((i%24-6)*math.pi/14)) for i in hours]
    outdoor = [round(20+10*x, 2) for x in sun]
    zones = [
        dict(name='Glasshouse', temp=[round(21+18*x, 2) for x in sun],
             gain=[round(1800*x) for x in sun], vent=[0]*72, allowed=[0]*72,
             control=dict(windows=1, season='Summer dates', labWindow=True, threshold=26, delta=1, area=1.2)),
        dict(name='Studio', temp=[round(min(26,22+8*x), 2) for x in sun],
             heat=[0]*72, cool=[round(max(0,8*x-4)*0.25, 3) for x in sun], hsp=[20]*72, csp=[26]*72),
        dict(name='Courtyard', temp=[round(19+14*x, 2) for x in sun],
             vent=[round(x*0.4, 3) for x in sun], control=dict(windows=2,equipment=['East','West']))]
    data = dict(periods=[dict(name='Demo · July',dates=dates,zones=zones,outside=outdoor)],low=5,high=35)
    demo = template.replace('__GREENHOUSE_DATA__',json.dumps(data,ensure_ascii=True))
    demo = demo.replace('<header>', '<p data-fa="دادهٔ ساختگی برای آموزش · سه زون، ۷۲ ساعت">Synthetic example · three zones, 72 hours</p><header>',1)
    (output/'review.html').write_text(demo, encoding='utf-8')
    with zipfile.ZipFile(output/'Greenhouse-Lab-OpenStudio-Measures.zip','w',zipfile.ZIP_DEFLATED) as z:
        for folder in ('greenhouse_performance_report','greenhouse_window_control','persian_sunspace_retrofit'):
            for path in sorted((root/'measures'/folder).rglob('*')):
                if path.is_file() and path.suffix in ('.rb','.xml') and not path.is_symlink():
                    z.write(path,path.relative_to(root/'measures'))
        z.write(root/'LICENSE','LICENSE')

def build(source, windows, output):
    root = Path(__file__).resolve().parent
    output.mkdir(exist_ok=True, parents=True)
    for asset in ('index.html', 'csv.html', 'guide.html', 'measures.png', 'results.png', 'diagnosis.png',
                  'interior.jpg', 'sunspace.jpg', 'guide.js', 'OFL.txt', 'vazirmatn.woff2', 'case.js', 'site.css', 'icon.svg'):
        shutil.copyfile(root/'site'/asset, output/asset)
    shutil.copyfile(root/'persian_sunspace/web/locale.js',output/'locale.js')
    shutil.copyfile(root/'examples/synthetic_demo.csv',output/'example.csv')
    data=load(root/'examples/synthetic_demo.csv')
    (output/'demo.html').write_text(export_html(data),encoding='utf-8')
    (output/'notices.txt').write_text('\n\n'.join((root/f).read_text(encoding='utf-8') for f in ['LICENSE','THIRD_PARTY_NOTICES.md']),encoding='utf-8')
    build_review(root,output)
    if source is None and windows is None:
        index=output/'index.html'
        page=index.read_text(encoding='utf-8')
        repo='https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab'
        page=page.replace('href="openstudio-greenhouse-lab-source.zip"',f'href="{repo}/archive/refs/heads/main.zip"')
        page=page.replace('href="OpenStudio-Greenhouse-Lab-Windows-x64.zip"',f'href="{repo}/releases/latest/download/OpenStudio-Greenhouse-Lab-Windows-x64.zip"')
        index.write_text(page,encoding='utf-8')
        return
    for archive,dest in [(source,'openstudio-greenhouse-lab-source.zip'),(windows,'OpenStudio-Greenhouse-Lab-Windows-x64.zip')]:
        with zipfile.ZipFile(archive) as z:
            if z.testzip() or any(Path(n).suffix.lower() in {'.osm','.epw','.sql','.idf','.env'} or '.git' in Path(n).parts for n in z.namelist()):
                raise ValueError('Unexpected archive contents')
        if archive == windows:
            index=output/'index.html'
            index.write_text(index.read_text(encoding='utf-8').replace('href="'+dest+'"','href="https://github.com/aryaaskarzadeh/openstudio-greenhouse-lab/releases/latest/download/'+dest+'"'),encoding='utf-8')
        else:
            shutil.copyfile(archive,output/dest)

if __name__=='__main__':
    if len(sys.argv)==1:
        build(None,None,Path('site-dist'))
    else:
        build(*(Path(x) for x in sys.argv[1:]))
