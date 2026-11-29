"""Платформенные оценки и расписание из публичных списков Metacritic."""
import argparse
import concurrent.futures
import gzip
import fcntl
import json
import logging
import re
import subprocess
import tempfile
import unicodedata
from collections import defaultdict
from datetime import date, timedelta
from html import unescape
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / 'assets/catalog/metacritic.json'
CACHE = Path.home() / '.cache/kartoteka/metacritic-pages-v3'
# Короткое имя в browse, идентификатор платформы Metacritic, справочник LaunchBox, параметр critic-reviews.
SYSTEMS = [
 ('pc',19,'Windows','pc'),
 ('ps3',113,'Sony Playstation 3','playstation-3'), ('xbox-360',111,'Microsoft Xbox 360','xbox-360'),
 ('ps5',128,'Sony Playstation 5','playstation-5'), ('ps4',120,'Sony Playstation 4','playstation-4'),
 ('xbox-series-x',129,'Microsoft Xbox Series X/S','xbox-series-x'), ('xbox-one',121,'Microsoft Xbox One','xbox-one'),
 ('ps2',94,'Sony Playstation 2','playstation-2'), ('ps1',78,'Sony Playstation','playstation'),
 ('xbox',98,'Microsoft Xbox','xbox'), ('dreamcast',67,'Sega Dreamcast','dreamcast'),
 ('gamecube',99,'Nintendo GameCube','gamecube'), ('psp',109,'Sony PSP','psp'),
 ('ps-vita',117,'Sony Playstation Vita','playstation-vita'), ('nintendo-ds',108,'Nintendo DS','ds'),
 ('3ds',116,'Nintendo 3DS','3ds'), ('game-boy-advance',91,'Nintendo Game Boy Advance','game-boy-advance'),
 ('nintendo-64',84,'Nintendo 64','nintendo-64'), ('wii',114,'Nintendo Wii','wii'),
 ('wii-u',118,'Nintendo Wii U','wii-u'), ('nintendo-switch',124,'Nintendo Switch','nintendo-switch'),
 ('nintendo-switch-2',154,'Nintendo Switch 2','nintendo-switch-2'),
]
MODERN = {19,113,111,128,120,129,121,124,154}
TODAY = date.today().isoformat()


def write_json(path, obj):
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False) as file:
        json.dump(obj, file, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    tmp = Path(file.name)
    tmp.chmod(0o644)
    tmp.replace(path)


def read_page(html, system):
    tag = re.search(r'<script\b[^>]*\bid="__NUXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not tag:
        raise ValueError('Нет данных списка')
    data = json.loads(tag[1])

    def expand(value):
        if isinstance(value, dict):
            return {k:expand(data[v]) if v>=0 else None for k,v in value.items()}
        if isinstance(value, list):
            return [expand(data[v]) for v in value if isinstance(v,int) and v>=0]
        return value

    block = next(v for v in data if isinstance(v,dict) and 'items' in v and 'total' in v)
    listing = expand(block)
    records = []
    for item in listing['items']:
        platforms = item.get('platforms') or []
        if not platforms or platforms[0]['id'] != 1500000000+system:
            continue
        if not re.fullmatch(r'[a-z0-9-]+',item['slug']):
            continue
        score = (item.get('criticScoreSummary') or {}).get('score')
        score = score if type(score) is int and 0<score<=100 else None
        value = item.get('releaseDate') or ''
        try:
            release = date.fromisoformat(value).isoformat()
        except ValueError:
            release = None
        image = (item.get('image') or {}).get('bucketPath') or ''
        cover = image if re.fullmatch(r'/provider/[\w/-]+\.(?:jpg|png|webp)', image, re.I) else None
        description = ' '.join(unescape(item.get('description') or '').split())
        if len(description)>750:
            end = max(description.rfind(mark, 150, 750) for mark in ('. ', '! ', '? '))
            description = description[:end+1] if end>0 else description[:746].rsplit(' ',1)[0]+'…'
        records.append([item['id'],unescape(item['title']),release,score,item['slug'],cover,
                        [g['name'] for g in item.get('genres') or [] if g.get('name')],item.get('rating'),description or None])
    if listing['items'] and not records:
        raise ValueError('В ответе другая платформа')
    return listing['total'], len(listing['items']), records


def fetch_page(system, mode, page, archive):
    slug,number,_,_ = system
    file = CACHE / f'{slug}-{mode}-{page}.json'
    if file.exists():
        cached=json.loads(file.read_text())
        if cached['day']==TODAY:
            return cached['data']
    params={'page':page}
    if mode=='upcoming':
        params['releaseType']='coming-soon'
    suffix='all/all-time/new/' if mode=='recent' else ''
    url=f'https://www.metacritic.com/browse/game/{slug}/{suffix}?'+urlencode(params)
    html=subprocess.check_output(['curl','-fsSL','--compressed','--retry','2','--retry-max-time','95','--connect-timeout','10','--max-time','40',url],text=True)
    result=read_page(html,number)
    write_json(file,dict(day=TODAY,data=result))
    return result


def retrieve(system, archive, since):
    pages=[]
    errors=[]
    for mode in (['best','recent','upcoming'] if system[1] in MODERN else ['best']):
        try:
            first=fetch_page(system,mode,1,archive)
            pages.extend((mode,rec) for rec in first[2])
            total=(first[0]+max(1,first[1])-1)//max(1,first[1])
            if mode=='best':
                rest=range(2,total+1) if archive else ([2+date.today().toordinal()%(total-1)] if total>1 else [])
            elif mode=='recent':
                rest=range(2,total+1)
            else:
                rest=range(2,min(total,20)+1)
            page=first
            for n in rest:
                if mode=='recent' and any(rec[2] and rec[2]<since for rec in page[2]):
                    break
                page=fetch_page(system,mode,n,archive)
                pages.extend((mode,rec) for rec in page[2])
            if mode=='upcoming' and total<=20:
                pages.append(('schedule-complete',None))
        except (ValueError,KeyError,StopIteration,OSError,subprocess.SubprocessError) as err:
            errors.append((system[0],mode))
            logging.warning('%s %s: %s',system[0],mode,err)
    return system,pages,errors


def name_key(title):
    return ''.join(c for c in unicodedata.normalize('NFKD',title).casefold() if c.isalnum())


def synchronize(archive):
    with gzip.open(ROOT/'src/library.json.gz','rt') as f:
        catalog=json.load(f)
    index=defaultdict(list)
    for row in catalog:
        index[(row[2],name_key(row[1]))].append((row[0],row[3],row[6]))
    previous=json.loads(TARGET.read_text()) if TARGET.exists() else {}
    editions=previous.get('editions',{})
    recent_checks=previous.get('recentChecks',{})
    def check(system):
        last=date.fromisoformat(recent_checks.get(system[0]) or previous.get('asOf') or TODAY)
        since=(min(date.today(),last)-timedelta(days=7)).isoformat()
        return retrieve(system,archive,since)
    failures=[]
    fetched=False
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for system,items,errors in pool.map(check,SYSTEMS):
            failures.extend(errors)
            fetched |= bool(items)
            _,number,platform,query=system
            if system[1] in MODERN and (system[0],'recent') not in errors and any(mode=='recent' for mode,_ in items):
                recent_checks[system[0]]=TODAY
            pending=set()
            for mode,rec in items:
                if mode=='schedule-complete':
                    for key,entry in editions.items():
                        if entry['platform']==platform and entry.get('upcoming') and key not in pending:
                            entry['upcoming']=False
                            if entry.get('date') and entry['date']>=TODAY:entry['date']=None
                    continue
                mc,title,release,score,slug,cover,genres,age,overview=rec
                key=f'mc-{mc}-{number}'
                old=editions.get(key,{})
                candidates=index[platform,name_key(title)]
                # Совпадение обязано быть однозначным по названию, платформе и году издания.
                matches=[r for r in candidates if release and str(r[1])==release[:4]]
                match=matches[0] if len(matches)==1 else None
                if mode=='upcoming':pending.add(key)
                editions[key]=dict(title=title,platform=platform,date=release,slug=slug,param=query,
                    genres=genres,age=age,overview=overview or old.get('overview'),score=score if score is not None else old.get('score'),checked=TODAY if score is not None else old.get('checked'),
                    lb=match[0] if match else None,cover=cover,upcoming=mode=='upcoming' or bool(old.get('upcoming') and mode=='best'),
                    listed=mode!='best' or bool(old.get('listed')))
            if items:print(platform,len(items),flush=True)
    if not fetched or not editions:raise ValueError('Не удалось получить платформенные данные')
    # При появлении издания в LaunchBox связываем и старые карточки из архивных страниц.
    for entry in editions.values():
        matches=[r for r in index[entry['platform'],name_key(entry['title'])] if entry['date'] and str(r[1])==entry['date'][:4]]
        entry['lb']=matches[0][0] if len(matches)==1 else None
    write_json(TARGET,dict(version=1,asOf=TODAY,recentChecks=recent_checks,editions=editions))
    if failures:raise RuntimeError(f'Часть списков требует повторной проверки: {failures}')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backfill',action='store_true',help='Загрузить исторические страницы рейтингов')
    args=parser.parse_args()
    CACHE.mkdir(exist_ok=True,parents=True)
    with (CACHE/'sync.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        synchronize(args.backfill)
