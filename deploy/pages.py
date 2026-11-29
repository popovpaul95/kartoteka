"""Сборка статического сайта и перенос истории Metacritic между облачными запусками."""
import argparse
import gzip
import hashlib
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRESS = ROOT/'assets/catalog/metacritic.json'
SNAPSHOTS = ('editions','exclusives','metacritic','ratings','versions')
MEDIA = re.compile(r'(?:(?:r\d+_)?[a-f0-9-]{36}|mc-provider-[\w-]+)\.(?:png|jpe?g|webp)\.webp',re.I)


def read(path):
    return json.loads(path.read_text())


def dump(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)


def write_history(file):
    data=read(PRESS)
    editions=data.pop('editions')
    with file.open('w') as out:
        print(dump(data),file=out)
        for key in sorted(editions):
            print(dump([key,editions[key]]),file=out)


def restore_history(file):
    with file.open() as stream:
        data=json.loads(next(stream))
        editions=dict(json.loads(row) for row in stream)
    if data.get('version')!=1 or not editions or any(not re.fullmatch(r'mc-\d+-\d+',k) for k in editions):
        raise ValueError('Повреждён снимок Metacritic')
    data['editions']=editions
    tmp=PRESS.with_suffix('.tmp')
    tmp.write_text(dump(data))
    tmp.replace(PRESS)


def build(target, mode):
    if any(read(ROOT/'src'/f'{name}.json') for name in ('collection_art','hardware_corrections')):
        raise ValueError('Запустите сборку в подготовленной папке публичных исходников')
    if target.exists():
        raise FileExistsError(f'Для новой сборки нужна пустая площадка: {target}')
    target.mkdir(parents=True)
    subprocess.run([sys.executable,ROOT/'src/build.py',ROOT,ROOT/'Nintendo_Switch_Games.json',
                    target/'index.html','--linked','--web'],check=True)
    games=read(ROOT/'Nintendo_Switch_Games.json')
    paths={h['image'] for h in games['heroes']}
    for game in games['games']:
        paths.add(game['cover'])
        paths.update(s['path'] for s in game['screens'])
    if not all(re.fullmatch(r'assets/[\w.-]+\.webp',p) for p in paths):
        raise ValueError('Неизвестный путь изображения')
    for folder in ('library','library-scenes','library-ranking','library-gallery'):
        paths.update(str(p.relative_to(ROOT)) for p in (ROOT/'assets'/folder).glob('*.webp') if MEDIA.fullmatch(p.name))
    for p in read(ROOT/'src/platforms.json'):
        if p.get('file'):
            if p['file']!='assets/platforms/'+p['id']+'.webp' or not re.fullmatch(r'lbp-\d+',p['id']):
                raise ValueError('Неизвестное изображение консоли')
            paths.add(p['file'])
    for key,item in read(ROOT/'src/hardware_art.json').items():
        if not re.fullmatch(r'hw-model-[a-z0-9-]+',key) or item['file']!='assets/models/'+key+'.webp' or not item['source'].startswith('https://'):
            raise ValueError('Допустимы только иллюстрации общих моделей')
        paths.add(item['file'])
    paths.update('assets/catalog/'+s+'.json' for s in SNAPSHOTS)
    paths.update(['sw.js','src/library.json.gz','src/platforms.json','assets/home/dreamcast.webp',
                  'assets/library/series.webp','assets/translation/en-ru-v1.js','assets/translation/SOURCES.txt',
                  'assets/translation/LICENSE.txt'])
    for name in sorted(paths):
        source=ROOT/name
        if source.resolve()!=source or not source.is_file() or not source.stat().st_size:
            raise ValueError(f'Отсутствует файл сборки: {name}')
        dest=target/name
        dest.parent.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(source,dest)
    with gzip.open(target/'src/library.json.gz','rt') as stream:
        titles=json.load(stream)
    calendar=read(target/'assets/catalog/editions.json')
    press=read(target/'assets/catalog/metacritic.json')
    if len(titles)<100000 or not calendar['days'] or not press['editions']:
        raise ValueError('Неполные данные каталога или календаря')
    status={'builtAt':datetime.now(timezone.utc).isoformat(timespec='seconds'),'mode':mode,
            'launchboxAsOf':calendar['asOf'],'metacriticAsOf':press['asOf'],'games':len(titles),
            'platforms':len(read(target/'src/platforms.json')),'metacriticEditions':len(press['editions']),
            'metacriticSha256':hashlib.sha256((target/'assets/catalog/metacritic.json').read_bytes()).hexdigest()}
    (target/'assets/catalog/publication.json').write_text(dump(status)+'\n')
    (target/'.nojekyll').touch()
    print(dump(status))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    subs=parser.add_subparsers(dest='command',required=True)
    for name in ('build','save','restore'):
        sub=subs.add_parser(name)
        sub.add_argument('path',type=Path)
        if name=='build':
            sub.add_argument('--mode',choices=['seed','refresh'],required=True)
    args=parser.parse_args()
    if args.command=='build':build(args.path.resolve(),args.mode)
    elif args.command=='restore':restore_history(args.path)
    else:write_history(args.path)
