import gzip
import json
import math
import re
from datetime import date
from functools import lru_cache
from urllib.parse import urlsplit

from django.conf import settings



def require(ok):
    if not ok:
        raise ValueError('Некорректная запись библиотеки')


def text(value, maximum):
    return isinstance(value, str) and len(value) <= maximum


def article(value):
    require(isinstance(value, dict) and text(value.get('text'), 2200) and value['text'] and text(value.get('title'), 350))
    for field, hosts in [('url', {'ru.wikipedia.org', 'en.wikipedia.org'}), ('image', {'upload.wikimedia.org', 'thumb.wikimedia.org'})]:
        if field == 'image' and not value.get(field):
            continue
        url = urlsplit(value[field])
        require(url.scheme == 'https' and url.netloc in hosts and (field == 'image' or url.path.startswith('/wiki/')))


IMAGE = re.compile(r'[a-zA-Z0-9_-]+\.(?:jpg|png|jpeg|webp)', re.I)


def validate_card(key, row):
    require(isinstance(row, list) and len(row) in (7, 11, 12, 13))
    number = row[0]
    require((number is None and re.fullmatch(r'user-[a-z0-9-]{1,64}', key)) or
            (type(number) is int and number > 0 and key == f'lb-{number}') or
            (isinstance(number, str) and re.fullmatch(r'mc-\d+-\d+', number) and key == number))
    require(all(v is None or text(v, 1024) for v in row[1:10]) and row[1] and row[2])
    require(not row[6] or IMAGE.fullmatch(row[6]))
    if len(row) >= 11:
        require(isinstance(row[10], list) and len(row[10]) <= 3 and all(IMAGE.fullmatch(f) for f in row[10]))
    if len(row) >= 12:
        require(row[11] is None or text(row[11], 5000))
    if len(row) == 13:
        article(row[12])


@lru_cache(maxsize=1)
def editorial_ids():
    # Доступ к управляемой сервером публичной базе. Ни один путь не приходит из запроса.
    path = settings.SITE_DIR / 'index.html'
    data = re.search(r'<script[^>]*id="catalogData"[^>]*>(.*?)</script>', path.read_text(), re.S)
    return {item['id'] for item in json.loads(data.group(1))['games']}


def validate_library(value):
    require(isinstance(value, dict) and set(value) == {'entries', 'hardware'})
    entries, hardware = value['entries'], value['hardware']
    require(isinstance(entries, dict) and len(entries) <= 50000 and isinstance(hardware, dict) and len(hardware) <= 5000)
    for key, rec in entries.items():
        require(re.fullmatch(r'[a-z0-9-]{1,240}', key) and key != 'constructor' and isinstance(rec, dict))
        require(set(rec) <= {'status', 'stores', 'purchasePrice', 'rating', 'purchaseDate', 'note', 'card'})
        require(rec.get('status') in ('', 'wish', 'owned', 'playing', 'done', 'skip') and text(rec.get('note', ''), 16000))
        stores = rec.get('stores', [])
        require(isinstance(stores, list) and len(stores) <= 2 and all(v in ('steam', 'epic') for v in stores))
        if 'card' in rec:
            validate_card(key, rec['card'])
        else:
            require(key in editorial_ids())
        for field, maximum in [('purchasePrice', 10**9), ('rating', 10)]:
            n = rec.get(field)
            require(n is None or type(n) in (int, float) and math.isfinite(n) and 0 <= n <= maximum)
        if rec.get('purchaseDate'):
            require(date.fromisoformat(rec['purchaseDate']).isoformat() == rec['purchaseDate'])
    for key, item in hardware.items():
        require(re.fullmatch(r'hw-[a-z0-9-]{1,64}', key) and isinstance(item, dict))
        require(set(item) <= {'title', 'kind', 'note', 'model', 'article', 'photo'})
        require(text(item.get('title'), 300) and item['title'].strip() and text(item.get('note'), 16000))
        require(item.get('kind') in ('Консоль', 'Аксессуар', 'VR', 'Устройство'))
        if item.get('model'):
            require(re.fullmatch(r'(lbp-\d+|hw-[a-z0-9-]+)', item['model']))
        if item.get('article'):
            article(item['article'])
        if item.get('photo'):
            require(text(item['photo'], 300000) and re.fullmatch(r'data:image/webp;base64,[A-Za-z0-9+/]+=*', item['photo']))


@lru_cache(maxsize=1)
def steam_rows():
    metadata = json.loads((settings.SITE_DIR / 'assets/catalog/editions.json').read_text())
    by_app = {}
    for number, appid in metadata.get('steam', {}).items():
        by_app[appid] = None if appid in by_app else int(number)
    with gzip.open(settings.SITE_DIR / 'src/library.json.gz', 'rt') as stream:
        rows = {r[0]: r for r in json.load(stream) if r[2] == 'Windows'}
    return {appid: rows[n] for appid, n in by_app.items() if n in rows}


def import_steam(library, games):
    catalog = steam_rows()
    entries = library['entries']
    changed = 0
    for item in games:
        appid = item.get('appid')
        if type(appid) is not int or appid < 1 or not text(item.get('name'), 1024) or not item['name'].strip():
            continue
        fallback = f'user-steam-{appid}'
        row = catalog.get(appid)
        key = f'lb-{row[0]}' if row and fallback not in entries else fallback
        row = row if key != fallback else [None, item['name'], 'Windows', None, None, None, None]
        old = entries.get(key, {})
        if 'steam' in old.get('stores', []) and old.get('status') in ('owned', 'playing', 'done'):
            continue
        entries[key] = {**old, 'card': old.get('card', row), 'stores': list(dict.fromkeys([*old.get('stores', []), 'steam'])),
                        'status': old['status'] if old.get('status') in ('playing', 'done') else 'owned'}
        changed += 1
    return changed
