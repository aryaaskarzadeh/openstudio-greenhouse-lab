"""Build the standalone project site from the public tree and release archives."""
import base64
import hashlib
import json
from xml.etree import ElementTree as ET
import textwrap
import sys
import shutil
import zipfile
from pathlib import Path
from persian_sunspace.data import load
from persian_sunspace.server import export_html

def build_review(root, output):
    """Render a 72-hour excerpt of the public Studio 01 teaching simulation."""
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
    data = json.loads((root/'site/study.json').read_text(encoding='utf-8'))
    payload = json.dumps(data,ensure_ascii=True).replace('<', r'\u003c').replace('>', r'\u003e').replace('&', r'\u0026')
    demo = template.replace('__GREENHOUSE_DATA__',payload)
    demo = demo.replace('<header>', '<p data-fa="مدل آموزشی استودیو ۰۱ · رشت · ۵ تا ۷ مارس · جمع بار فقط برای این ۷۲ ساعت است">Studio 01 · Rasht · March 5–7 · Load totals cover these 72 hours only.</p><header>',1)
    (output/'review.html').write_text(demo, encoding='utf-8')
    with zipfile.ZipFile(output/'Greenhouse-Lab-OpenStudio-Measures.zip','w',zipfile.ZIP_DEFLATED) as z:
        for folder in ('greenhouse_performance_report','greenhouse_window_control','persian_sunspace_retrofit'):
            for path in sorted((root/'measures'/folder).rglob('*')):
                if path.is_file() and path.suffix in ('.rb','.xml') and not path.is_symlink():
                    z.write(path,path.relative_to(root/'measures'))
        z.write(root/'LICENSE','LICENSE')
        z.write(output/'Studio-01.osm','Studio-01.osm')
        z.write(output/'START.txt','START.txt')
        z.write(output/'measures.json','measures.json')

STUDIO_HASH = "4d472223ae66b562915f9f4e765d115223b39f11166907659e61c4433fc9c939"

def local_metadata(path):
    """Read bounded UTF-8 measure metadata without DTDs or entity declarations."""
    if path.is_symlink() or path.stat().st_size > 256_000:
        raise ValueError('Unsafe measure metadata')
    with path.open('rb') as stream:
        raw = stream.read(256001)
    if len(raw) > 256000 or b'<!' in raw or b'\x00' in raw:
        raise ValueError('Unsafe measure metadata')
    # Build-time local files only. Reject all declarations before parsing, including
    # internal/external entities. Strict decoding prevents alternate UTF encodings.
    content = raw.decode('utf-8')
    parser = ET.XMLParser(encoding='UTF-8')  # nosec B314
    parser.feed(content)
    return parser.close()

def build_reference(root, output):
    """Derive human and agent documentation from the same shipped argument metadata."""
    from html import escape
    osm=(root/'site/Studio-01.osm').read_bytes().replace(b'\r\n', b'\n')
    if hashlib.sha256(osm).hexdigest()!=STUDIO_HASH:
        raise ValueError('Unrecognized public training model')
    (output/'Studio-01.osm').write_bytes(osm)
    registry=[]
    for folder in ('persian_sunspace_retrofit','greenhouse_window_control','greenhouse_performance_report'):
        xml=local_metadata(root/'measures'/folder/'measure.xml')
        entry={'measure_dir_name':folder,'name':xml.findtext('display_name'),'description':xml.findtext('description'),
               'version_id':xml.findtext('version_id'),'arguments':[]}
        for arg in xml.findall('arguments/argument'):
            row={k:arg.findtext(k) for k in ('name','display_name','type','description')}
            default=arg.findtext('default_value')
            kind=row['type']
            if default is not None and kind in ('Integer','Double','Boolean'):
                default=json.loads(default.lower())
            row.update(default=default,required=arg.findtext('required')=='true',model_dependent=arg.findtext('model_dependent')=='true')
            if not row['model_dependent'] and kind=='Choice':
                row['choices']=[v.text for v in arg.findall('choices/choice/value')]
            if not row['description']:
                raise ValueError('Missing input help: '+row['name'])
            entry['arguments'].append(row)
        registry.append(entry)
    settings=json.loads((root/'site/studio-settings.json').read_text(encoding='utf-8'))
    descriptions=json.loads((root/'site/inputs-fa.json').read_text(encoding='utf-8'))
    if len(settings)!=len(registry):
        raise ValueError('Missing example arguments')
    body=[]
    manual=[(output/'llms.txt').read_text(encoding='utf-8'),(output/'START.txt').read_text(encoding='utf-8')]
    for m,example in zip(registry,settings):
        m['example_arguments']=example
        if not set(example).issubset({a['name'] for a in m['arguments']}):
            raise ValueError('Invalid sample argument')
        manual.extend(['## '+m['name'],m['measure_dir_name'],m['description']])
        body.append('<details><summary>'+escape(m['name'].replace('Greenhouse Lab - ',''))+'</summary>')
        for a in m['arguments']:
            name=a['name']
            val=example.get(name,a['default'])
            val=json.dumps(val) if not isinstance(val,str) else val
            full=a['description']
            manual.append(f"- {name} ({a['type']}, default {a['default']}, Studio 01 {val}): {full}")
            body.append('<div class="field"><div dir="ltr"><strong>'+escape(a['display_name'])+'</strong> <code>'+escape(val)+'</code></div><p data-fa="'+escape(descriptions[name],quote=True)+'">'+escape(full)+'</p></div>')
        body.append('</details>')
    (output/'measures.json').write_text(json.dumps({'model':'Studio-01.osm','sdk':'3.11.0','steps':registry},indent=2)+'\n',encoding='utf-8')
    (output/'llms-full.txt').write_text('\n'.join(manual)+'\n',encoding='utf-8')
    page=output/'guide.html'
    page.write_text(page.read_text(encoding='utf-8').replace('<!-- INPUTS -->','\n'.join(body)),encoding='utf-8')

def build(source, windows, output):
    root = Path(__file__).resolve().parent
    output.mkdir(exist_ok=True, parents=True)
    for asset in ('index.html', 'csv.html', 'guide.html', 'ui.js', 'llms.txt', 'START.txt',
                  'studio.jpg', 'guide.js', 'OFL.txt', 'vazirmatn.woff2', 'case.js', 'site.css', 'icon.svg'):
        shutil.copyfile(root/'site'/asset, output/asset)
    shutil.copyfile(root/'persian_sunspace/web/locale.js',output/'locale.js')
    shutil.copyfile(root/'examples/synthetic_demo.csv',output/'example.csv')
    data=load(root/'examples/synthetic_demo.csv')
    (output/'demo.html').write_text(export_html(data),encoding='utf-8')
    (output/'notices.txt').write_text('\n\n'.join((root/f).read_text(encoding='utf-8') for f in ['LICENSE','THIRD_PARTY_NOTICES.md']),encoding='utf-8')
    build_reference(root,output)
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
            def unsafe(name):
                path = Path(name)
                if path.suffix.lower()=='.osm':
                    if path.parts[-2:]!=('site','Studio-01.osm') or z.getinfo(name).file_size>100_000:
                        return True
                    return hashlib.sha256(z.read(name).replace(b'\r\n',b'\n')).hexdigest()!=STUDIO_HASH
                return path.suffix.lower() in {'.epw','.sql','.idf','.env'} or '.git' in path.parts
            if z.testzip() or any(unsafe(n) for n in z.namelist()):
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
