"""Собрать автономный переводчик из закреплённых версий Mozilla и Bergamot."""
import base64
import gzip
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path

SRC = Path(__file__).resolve().parent
OUT = SRC.parent / 'assets/translation'
MODEL = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/en-ru/student_base_AYqN3ysXRp2EGkEqeaA5Rg/exported/'
REV = 'e7957fc407441a5e3e35bbcbf9d60d9b35764618'
POINTERS = f'https://raw.githubusercontent.com/mozilla/firefox-translations-models/{REV}/models/base/enru/'
WASM = 'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-wasm/05082c31-aee8-4249-9e01-c1865afd7520.wasm'
GLUE = 'https://raw.githubusercontent.com/mozilla-firefox/firefox/48d55cf7ec80093903e2ef7f58b61a84a22ef716/toolkit/components/translations/bergamot-translator/bergamot-translator.js'
RUNTIME = {
    'fx.wasm': (WASM, 'a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc'),
    'fx.js': (GLUE, 'faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d'),
}

def download(url):
    return subprocess.check_output(['curl','-fsSL','--retry','2','--max-time','240',url])

def build(folder):
    files = {}
    for key,name in [('model','model.enru.intgemm.alphas.bin.gz'),('vocab','vocab.enru.spm.gz')]:
        path = folder/name
        data = path.read_bytes() if path.exists() else download(MODEL+name)
        if ('oid sha256:'+hashlib.sha256(data).hexdigest()).encode() not in download(POINTERS+name).splitlines():
            raise ValueError('Ошибка проверки модели: '+name)
        files[key] = data
    runtime = {}
    for name,(url,expected) in RUNTIME.items():
        path=folder/name
        data=path.read_bytes() if path.exists() else download(url)
        if hashlib.sha256(data).hexdigest()!=expected:
            raise ValueError('Ошибка проверки Bergamot: '+name)
        runtime[name]=data
    files['wasm']=gzip.compress(runtime['fx.wasm'],mtime=0)
    glue=runtime['fx.js'].decode('utf-8')
    bundle=json.dumps({key:base64.b64encode(val).decode('ascii') for key,val in files.items()},separators=(',',':'))
    worker=(SRC/'translation-worker.js').read_text().replace('/* @PACKED@ */ {}',bundle).replace('/* @GLUE@ */',glue)
    OUT.mkdir(exist_ok=True)
    notices=(OUT/'SOURCES.txt').read_text()+'\n'+(OUT/'LICENSE.txt').read_text()
    worker='/*\n'+notices.replace('*/','* /')+'\n*/\n'+worker
    with tempfile.NamedTemporaryFile('w',dir=OUT,delete=False) as output:
        output.write(worker)
    path=Path(output.name)
    path.chmod(0o644)
    path.replace(OUT/'en-ru-v1.js')

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download-dir',type=Path,help='Каталог с ранее загруженными архивами')
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        build(args.download_dir or Path(work))
