"""Build the standalone project site from the public tree and release archives."""
import sys
import shutil
import zipfile
from pathlib import Path
from persian_sunspace.data import load
from persian_sunspace.server import export_html

def build(source, windows, output):
    root = Path(__file__).resolve().parent
    output.mkdir(exist_ok=True, parents=True)
    for asset in ('index.html', 'case.js', 'site.css'):
        shutil.copyfile(root/'site'/asset, output/asset)
    shutil.copyfile(root/'persian_sunspace/web/locale.js',output/'locale.js')
    shutil.copyfile(root/'examples/synthetic_demo.csv',output/'example.csv')
    data=load(root/'examples/synthetic_demo.csv')
    (output/'demo.html').write_text(export_html(data),encoding='utf-8')
    (output/'notices.txt').write_text('\n\n'.join((root/f).read_text(encoding='utf-8') for f in ['LICENSE','THIRD_PARTY_NOTICES.md']),encoding='utf-8')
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
    build(*(Path(x) for x in sys.argv[1:]))
