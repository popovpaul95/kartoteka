"""Локальный портал с автоматическим обновлением справочника LaunchBox."""
import argparse
import fcntl
import contextlib
import functools
import json
from email.parser import Parser
import logging
import subprocess
import sys
import tempfile
import threading
import time
from catalog_updates import publish
from update_metacritic import write_json
from zipfile import ZipFile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

ROOT = Path(__file__).resolve().parent.parent
FEED = 'https://gamesdb.launchbox-app.com/Metadata.zip'
CACHE = Path.home() / '.cache' / 'kartoteka'
STATE = CACHE / 'launchbox.json'
LIBRARY = ROOT / 'src/library.json.gz'
DAY = 24 * 3600
IMPORT_VERSION = 3

def refresh():
    CACHE.mkdir(parents=True, exist_ok=True)
    try:
        state = json.loads(STATE.read_text())
    except (OSError, ValueError):
        state = {}
    archive = CACHE/'Metadata.zip'
    fingerprint = [str(LIBRARY), LIBRARY.stat().st_mtime_ns]
    if state.get('file') != fingerprint:
        state = {}
    pending = state.get('pending', [])
    if archive.is_file() and state.get('file')==fingerprint and state.get('importVersion')!=IMPORT_VERSION:
        pending=list(dict.fromkeys(['update_library.py', *pending]))
        state.update(pending=pending,importVersion=IMPORT_VERSION)
        write_json(STATE,state)
    elapsed = time.time() - state.get('checked', 0)
    if not pending and 0 <= elapsed < DAY:
        return max(1, DAY - elapsed)
    if not pending or not archive.is_file():
        with tempfile.TemporaryDirectory(dir=CACHE) as work:
            tmp=Path(work)/'download.zip'
            response_headers=Path(work)/'headers'
            cmd=['curl','--fail','--silent','--show-error','--location','--connect-timeout','15',
                 '--speed-time','45','--speed-limit','1024','--max-time','1200','--dump-header',str(response_headers),
                 '--output',str(tmp),'--write-out','%{http_code}']
            for field,header in [('etag','If-None-Match'),('modified','If-Modified-Since')]:
                if state.get(field) and not pending:cmd.extend(['--header',header+': '+state[field]])
            status=subprocess.check_output([*cmd,FEED],text=True)
            if status=='200':
                with ZipFile(tmp) as z:
                    if not {'Metadata.xml','Platforms.xml'}<=set(z.namelist()):raise ValueError('Неполный архив LaunchBox')
                tmp.replace(archive)
                fields=Parser().parsestr(response_headers.read_text(encoding='latin1').strip().split('\n\n')[-1].partition('\n')[2])
                pending=['update_library.py','update_platforms.py','update_exclusives.py']
                state.update(etag=fields['ETag'],modified=fields['Last-Modified'])
            elif status!='304':
                raise ValueError('Неожиданный код HTTP '+status)
            state.update(checked=time.time(),file=fingerprint,pending=pending,importVersion=IMPORT_VERSION)
            write_json(STATE,state)
    for script,timeout in [('update_library.py',360),('update_platforms.py',300),('update_exclusives.py',1200)]:
        if script not in pending or script=='update_exclusives.py' and 'update_library.py' in pending:continue
        try:
            subprocess.run([sys.executable,ROOT/'src'/script,archive],check=True,timeout=timeout)
        except (OSError,subprocess.SubprocessError):
            state.update(file=[str(LIBRARY),LIBRARY.stat().st_mtime_ns],pending=pending)
            write_json(STATE,state)
            logging.exception('%s: повтор через час из сохранённого архива',script)
            continue
        pending.remove(script)
        state.update(file=[str(LIBRARY),LIBRARY.stat().st_mtime_ns],pending=pending)
        write_json(STATE,state)
        publish()
    if pending:raise RuntimeError('Ожидают повтора: '+', '.join(pending))
    return max(1, DAY-(time.time()-state['checked']))

def refresh_press():
    stamp = CACHE / 'metacritic-checked.json'
    try:
        state=json.loads(stamp.read_text())
        elapsed=time.time()-state['checked']
        if state['root']==str(ROOT) and (ROOT/'assets/catalog/metacritic.json').exists() and 0<=elapsed<DAY:
            return max(1, DAY-elapsed)
    except (OSError,ValueError,KeyError):pass
    subprocess.run([sys.executable,ROOT/'src/update_metacritic.py'],check=True,timeout=2400)
    from update_metacritic import write_json
    write_json(stamp,{'root':str(ROOT),'checked':time.time()})
    return DAY

def run_job(job):
    CACHE.mkdir(parents=True,exist_ok=True)
    with (CACHE/(job.__name__+'.lock')).open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        try:
            return job()
        finally:
            publish()

def update_loop(job):
    while True:
        try:
            delay = run_job(job)
        except Exception:
            logging.exception('Справочник сохранён в прежней версии. Повтор через час.')
            delay = 3600
        time.sleep(delay)

@functools.lru_cache(maxsize=64)
def wiki_resource(path, lang, query):
    if path == '/api/wiki':
        if lang not in ('ru', 'en') or len(query) > 650 or query.count('|') > 1:
            raise ValueError
        args = dict(action='query', format='json', formatversion='2', redirects='1',
                    prop='extracts|pageimages|info|pageprops', inprop='url', exintro='1',
                    explaintext='1', exchars='950', pithumbsize='540', pilicense='any', titles=query)
        url = f'https://{lang}.wikipedia.org/w/api.php?' + urlencode(args)
        mime = 'application/json; charset=utf-8'
    else:
        image = urlsplit(query)
        if (len(query) > 2048 or image.scheme != 'https' or
                image.netloc not in ('upload.wikimedia.org', 'thumb.wikimedia.org') or
                not image.path.startswith('/wikipedia/') or image.query or image.fragment):
            raise ValueError
        mime = {'.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.png':'image/png', '.webp':'image/webp',
                '.gif':'image/gif'}.get(Path(image.path).suffix.lower())
        if not mime:
            raise ValueError
        url = query
    data = subprocess.check_output(['curl', '--fail', '--silent', '--show-error', '--proto', '=https',
                                    '--max-time', '8', '--max-filesize', '4194304', '--user-agent',
                                    'Kartoteka/1.0 (personal game collection)', url])
    return mime, data

class Portal(SimpleHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path not in ('/api/wiki', '/api/wiki-image'):
            return super().do_GET()
        params = parse_qs(url.query)
        key = 'titles' if url.path == '/api/wiki' else 'url'
        try:
            mime, data = wiki_resource(url.path, params.get('lang', [''])[0], params[key][0])
        except (KeyError, ValueError):
            return self.send_error(400)
        except (OSError, subprocess.SubprocessError):
            return self.send_error(502)
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'public, max-age=86400')
        self.end_headers()
        self.wfile.write(data)

    def send_head(self):
        path = urlsplit(self.path).path
        resolved = Path(self.translate_path(path)).resolve()
        allowed = resolved in (ROOT, ROOT / 'index.html', ROOT / 'sw.js', ROOT / 'src/library-file.js', ROOT / 'src/platforms.json', LIBRARY, ROOT / 'Nintendo_Switch_Collection.html')
        if not allowed and not resolved.is_relative_to(ROOT / 'assets'):
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--bind', default='127.0.0.1')
    parser.add_argument('--sync-once',action='store_true',help='Проверить оба источника и завершить работу')
    args = parser.parse_args()
    if args.sync_once:
        failures=[]
        for job in [refresh,refresh_press]:
            try:run_job(job)
            except Exception as e:failures.append(str(e))
        publish()
        sys.exit('; '.join(failures) if failures else 0)
    handler = functools.partial(Portal, directory=str(ROOT))
    with ThreadingHTTPServer((args.bind, args.port), handler) as server:
        publish()
        for job in [refresh,refresh_press]:
            threading.Thread(target=update_loop,args=(job,),daemon=True).start()
        print(f'Картотека: http://{args.bind}:{args.port}/', flush=True)
        with contextlib.suppress(KeyboardInterrupt):
            server.serve_forever()
