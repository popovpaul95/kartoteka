"""python tests/sync_browser.py /path/to/public/_site. Два изолированных профиля, тестовый GitHub."""
import base64
import functools
import hashlib
import json
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

SITE = Path(sys.argv[1]).resolve()
BASE = '/repos/collector/kartoteka-collection'
FILE = BASE + '/contents/collection.json'
REPO = {'id': 20, 'owner': {'id': 12}, 'private': True, 'visibility': 'private', 'default_branch': 'main'}
TOKEN = 'github_pat_' + 'only-for-browser-tests'
EMPTY = {'format':'NintendoSwitchCollection', 'version':1, 'entries':{}, 'hardware':{}}


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Github:
    def __init__(self):
        self.doc = json.loads(json.dumps(EMPTY))
        self.writes = 0
        self.private = True
        self.race = False
        self.expired = False

    def sha(self):
        return hashlib.sha1(json.dumps(self.doc, sort_keys=True).encode()).hexdigest()

    def route(self, route):
        q = route.request
        path = q.url.split('api.github.com')[-1].split('?')[0]
        def reply(status, data=None, headers=None):
            route.fulfill(status=status,headers={'Content-Type':'application/json',**(headers or {})},
                          body='' if data is None else json.dumps(data))
        if self.expired or q.headers.get('authorization') != 'Bearer ' + TOKEN:
            return reply(401, {})
        if path == '/user':
            return reply(200, {'id':12,'login':'collector'})
        if path == BASE:
            return reply(200, {**REPO, 'private':self.private})
        if path.startswith(BASE+'/git/blobs/'):
            raw=json.dumps(self.doc,ensure_ascii=False).encode()
            return reply(200,{'encoding':'base64','content':base64.b64encode(raw).decode(),'sha':self.sha()})
        if path != FILE:
            return reply(404, {})
        sha = self.sha()
        if q.method == 'GET':
            if q.headers.get('if-none-match') == '"'+sha+'"':
                return reply(304)
            raw = json.dumps(self.doc,ensure_ascii=False).encode()
            return reply(200,{'type':'file','size':len(raw),'encoding':'none','content':'','sha':sha},{'ETag':'"'+sha+'"'})
        if q.method == 'PUT':
            value=q.post_data_json
            if self.race:
                self.doc['hardware']['hw-race']={'title':'Подарок','kind':'Аксессуар','note':'','photo':None}
                self.race=False
            if value.get('sha') != self.sha():
                return reply(409,{})
            self.doc=json.loads(base64.b64decode(value['content']))
            self.writes+=1
            return reply(200,{'content':{'sha':self.sha()}})
        return reply(405,{})


def scenario(engine, address):
    backend=Github()
    with engine.launch() as browser:
        contexts=[]
        errors=[]
        def dispatcher(link):
            def dispatch(route):
                if route.request.url.startswith(address):
                    return route.continue_()
                if link['online'] and route.request.url.startswith('https://api.github.com/'):
                    return backend.route(route)
                return route.abort()
            return dispatch
        for _ in range(2):
            ctx=browser.new_context()
            network={'online':True}
            ctx.route('http**/*',dispatcher(network))
            page=ctx.new_page()
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(address+'#collection',wait_until='domcontentloaded')
            page.locator('#githubSync summary').click()
            page.locator('#syncToken').fill(TOKEN)
            page.locator('#syncConnect button').click()
            expect(page.locator('#syncStatus')).to_contain_text('Синхронизировано',timeout=15000)
            contexts.append((network,page))
        (network_a,a),(_,b)=contexts
        def sync(page):
            page.locator('#syncNow').click()
            page.wait_for_timeout(750)
        def record(page,note):
            page.evaluate("""note=>{
                const item={status:'owned',card:[null,'Игра','Windows',null,null,null,null],note};
                applyCards({'user-test':item});save({...memory,'user-test':item})
            }""",note)
        backend.race=True
        record(a,'первая')
        a.wait_for_function("document.querySelector('#syncStatus').textContent.includes('Синхронизировано') && Object.hasOwn(hardware,'hw-race')",timeout=15000,polling=120)
        sync(b)
        b.wait_for_function("memory['user-test']?.note==='первая'",polling=120)
        # Изменения на одном устройстве без сети и другая запись на втором.
        network_a['online']=False
        record(a,'офлайн')
        b.evaluate("""()=>{hardware={...hardware,'hw-new':{title:'Новая консоль',note:'',kind:'Консоль',photo:null}};save(memory)}""")
        sync(b)
        b.wait_for_timeout(500)
        a.wait_for_timeout(1200)
        a.reload(wait_until='domcontentloaded')
        a.wait_for_function("memory['user-test']?.note==='офлайн'",polling=120)
        network_a['online']=True
        a.locator('#githubSync').evaluate('e=>e.open=true')
        sync(a)
        a.wait_for_function("Object.hasOwn(hardware,'hw-new')",polling=120)
        assert backend.doc['entries']['user-test']['note']=='офлайн'
        sync(b)
        # Одновременные правки одного поля требуют решения владельца.
        network_a['online']=False
        record(a,'устройство');record(b,'GitHub')
        b.wait_for_timeout(2000);network_a['online']=True
        sync(a)
        expect(a.locator('#syncConflicts fieldset')).to_have_count(1)
        a.locator('#syncConflicts input').last.check()
        a.locator('#syncConflicts button').click()
        a.wait_for_function("memory['user-test']?.note==='GitHub'",polling=120)
        # Истёкший ключ и публичный репозиторий исключают отправку.
        writes=backend.writes
        backend.expired=True;sync(a)
        expect(a.locator('#syncStatus')).to_contain_text('отклонил ключ')
        backend.expired=False;backend.private=False;sync(a)
        expect(a.locator('#syncStatus')).to_contain_text('закрытым репозиторием')
        assert backend.writes==writes
        backend.private=True
        a.locator('#syncForget').click()
        expect(a.locator('#syncConnect')).to_be_visible()
        assert a.evaluate("memory['user-test'].note")=='GitHub'
        assert TOKEN not in a.evaluate('JSON.stringify(localStorage)')
        assert not errors,errors
        print(engine.name,'OK',flush=True)


with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=str(SITE))) as http, sync_playwright() as pw:
    threading.Thread(target=http.serve_forever,daemon=True).start()
    for engine in (pw.chromium,pw.webkit):
        scenario(engine,'http://127.0.0.1:'+str(http.server_port)+'/')
