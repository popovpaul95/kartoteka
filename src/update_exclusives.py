"""Сопоставление списков одноплатформенных игр с изданиями и региональными названиями LaunchBox."""
import argparse
import gzip
import json
import re
import subprocess
import tempfile
import time
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from xml.etree.ElementTree import iterparse
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
API = 'https://en.wikipedia.org/w/api.php'
CACHE = Path.home() / '.cache/kartoteka/exclusive-categories'
TARGET = ROOT / 'assets/catalog/exclusives.json'
SWITCH = {'Nintendo Switch', 'Nintendo Switch 2'}
NON_OFFICIAL_PORTS = {'Homebrew', 'ROM Hack', 'Unlicensed', 'DLC'}
# Остальные названия категорий совпадают с названием платформы или её стандартным псевдонимом.
CATEGORY_PLATFORMS = {
    'Amiga': 'Commodore Amiga', 'Android (operating system)': 'Android', 'Atari 8-bit computer':'Atari 800',
    'Browser':'Web Browser', 'CD-i':'Philips CD-i', 'Classic Mac OS':'Apple Mac OS', 'DOS':'MS-DOS',
    'Famicom Disk System':'Nintendo Famicom Disk System', 'GameCube':'Nintendo GameCube',
    'IOS':'Apple iOS', 'MSX':'Microsoft MSX', 'MSX2':'Microsoft MSX2', 'PlayStation (console)':'Sony Playstation',
    'PlayStation Portable':'Sony PSP', 'PlayStation Vita':'Sony Playstation Vita', 'PC-FX':'NEC PC-FX',
    'TI-99/4A':'Texas Instruments TI 99/4A','VIC-20':'Commodore VIC-20', 'X68000':'Sharp X68000',
    'ZX Spectrum':'Sinclair ZX Spectrum','Xbox':'Microsoft Xbox','Vectrex':'GCE Vectrex',
}
PARENT = 'Single-platform video games'
# Статья Astro Bot посвящена игре PS5 2024 года. Astrobot для C64 — другая игра 1986 года.
# https://www.playstation.com/en-us/games/astro-bot/ · LaunchBox DatabaseID 137615
ARTICLE_YEARS = {77070226: 2024}
EDITION_SUFFIX = re.compile(r'\s*[:–—-]?\s+\b(?:hd remaster(?:ed)?|remaster(?:ed)?(?: edition)?|definitive edition|game of the year edition|hd edition)\s*$', re.I)
QUALIFIER = re.compile(r'\s+\((?:(\d{4})\s+)?(?:video game|arcade game|computer game|board game)\)$', re.I)


def name_key(value):
    value=unicodedata.normalize('NFKD', value.casefold().replace('&',' and '))
    value=re.sub(r'^the\s+|,\s*the$', '', value)
    return ''.join(c for c in value if c.isalnum())


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w',encoding='utf-8',dir=path.parent,delete=False) as out:
        json.dump(value,out,ensure_ascii=False,separators=(',',':'))
    tmp=Path(out.name)
    tmp.chmod(0o644)
    tmp.replace(path)


def members(category, kind):
    cache=CACHE/(name_key(category)+'-'+kind+'.json')
    if cache.exists() and time.time()-cache.stat().st_mtime < 7*86400:
        return json.loads(cache.read_text())
    args=dict(action='query',format='json',list='categorymembers',cmtype=kind,cmlimit=500,cmtitle='Category:'+category)
    result=[]
    while True:
        time.sleep(3)
        data=json.loads(subprocess.check_output(['curl','-fsSL','--compressed','--retry','5','--retry-all-errors','--retry-delay','25','--retry-max-time','210','--max-time','35',
            '--user-agent','KartotekaCatalog/1.0 (game collection; MediaWiki category index)', API+'?'+urlencode(args)]))
        result.extend((p['pageid'],p['title']) for p in data['query']['categorymembers'] if p['ns']==(14 if kind=='subcat' else 0))
        if 'continue' not in data:break
        args.update(data['continue'])
    write_json(cache,result)
    return result


def platform_categories(platforms):
    aliases={name_key(p):p for p in platforms}
    for p in json.loads((ROOT/'src/platforms.json').read_text()):
        for alias in [*p['aliases'],re.sub(r'^(Nintendo|Sony|Microsoft|SNK|NEC|Mattel|GCE|Sega) ','',p['title'])]:
            aliases.setdefault(name_key(alias),p['title'])
    categories={}
    for _,title in members(PARENT,'subcat'):
        title=title.removeprefix('Category:')
        name=re.sub(r'-only (?:video )?games$', '',title)
        platform=CATEGORY_PLATFORMS.get(name,aliases.get(name_key(name)))
        if platform in platforms and platform not in SWITCH and platform not in categories:
            categories[platform]=title
    return categories


def release_names(archive):
    aliases=defaultdict(set)
    types={}
    with ZipFile(archive) as z,z.open('Metadata.xml') as stream:
        events=iterparse(stream,events=('start','end'));_,root=next(events)
        for event,node in events:
            if event!='end' or node.tag not in ('Game','GameAlternateName','GameImage'):continue
            key=node.findtext('DatabaseID')
            if key and node.tag=='GameAlternateName' and node.findtext('AlternateName'):
                aliases[int(key)].add(node.findtext('AlternateName'))
            if key and node.tag=='Game':types[int(key)]=node.findtext('ReleaseType')
            node.clear();root.clear()
    return aliases,types


def index_releases(rows, aliases, release_types):
    local=defaultdict(lambda:defaultdict(set))
    systems=defaultdict(dict)
    work_keys={}
    for number,row in rows.items():
        keys=set()
        for name in {row[1],*aliases.get(number,())}:
            key=name_key(name)
            if not key:continue
            work=name_key(EDITION_SUFFIX.sub('',name))
            keys.update((key,work))
            if release_types.get(number)=='Released':
                local[row[2]][key].add(number)
        work_keys[number]=keys
        if release_types.get(number) not in NON_OFFICIAL_PORTS:
            year=int(row[3]) if str(row[3]).isdigit() else 9999
            for key in keys:
                systems[key][row[2]]=max(systems[key].get(row[2],0),year)
    return local,systems,work_keys


def conflicting_release(platform,keys,systems,edition_year=None):
    return any(p!=platform and (edition_year is None or year>=edition_year)
               for key in keys for p,year in systems[key].items())


def article_year(page_id, title):
    qualifier=QUALIFIER.search(title)
    return int(qualifier[1]) if qualifier and qualifier[1] else ARTICLE_YEARS.get(page_id)


def match_pages(platform,pages,index,rows):
    local,systems,works=index
    chosen={}
    for article_id,title in pages:
        # Списки, серии и неоднозначные совпадения не подтверждают отдельную игру.
        if title.startswith(('List of ','Category:')) or '(video game series)' in title:continue
        year=article_year(article_id,title)
        key=name_key(QUALIFIER.sub('',title))
        matches=local[platform].get(key,())
        if len(matches)!=1:continue
        number=next(iter(matches));row=rows[number]
        if year and str(year)!=str(row[3]):continue
        if conflicting_release(platform,works[number],systems,year):continue
        chosen[number]=[number,row[1],row[3],row[6] or next(iter(row[10]),None),article_id]
    return sorted(chosen.values(),key=lambda r:r[1].casefold())


def switch_selection(games,index,edition_years=None):
    local,systems,works=index
    result={p:[] for p in sorted(SWITCH)}
    for g in games:
        platform={'Switch':'Nintendo Switch','Switch 2':'Nintendo Switch 2'}.get(g['platform'])
        if not platform:continue
        key=name_key(g['title'])
        keys={key,name_key(EDITION_SUFFIX.sub('',g['title']))}
        for number in local[platform].get(key,()):
            keys.update(works[number])
        confirmed_year=(edition_years or {}).get((platform,key))
        if str(confirmed_year)!=str(g.get('year')):confirmed_year=None
        if conflicting_release(platform,keys,systems,confirmed_year):continue
        result[platform].append(g['id'])
    return result


def main(archive):
    with gzip.open(ROOT/'src/library.json.gz','rt') as f:rows={r[0]:r for r in json.load(f)}
    platforms=sorted({r[2] for r in rows.values()})
    categories=platform_categories(platforms)
    if not {'Sony Playstation 2','Sony Playstation 5','Microsoft Xbox','Sega Dreamcast'}<=categories.keys():
        raise ValueError('Неполный список категорий платформ')
    index=index_releases(rows,*release_names(archive))
    lists={}
    for p,c in categories.items():
        lists[p]={'category':c,'games':match_pages(p,members(c,'page'),index,rows)}
    if sum(len(c['games']) for c in lists.values())<1000:
        raise ValueError('Недостаточно подтверждений для обновления указателя')
    edition_years={}
    for platform in sorted(SWITCH):
        for page_id,title in members(platform+'-only games','page'):
            year=article_year(page_id,title)
            if year:edition_years[platform,name_key(QUALIFIER.sub('',title))]=year
    curated=switch_selection(json.loads((ROOT/'Nintendo_Switch_Games.json').read_text())['games'],index,edition_years)
    write_json(TARGET,dict(version=1,curated=curated,updated=datetime.now(timezone.utc).isoformat(timespec='seconds'),platforms=platforms,lists=lists))
    print(sum(len(c['games']) for c in lists.values()),'изданий;',sum(bool(c['games']) for c in lists.values()),'платформ в источнике')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive',type=Path)
    main(parser.parse_args().archive)
