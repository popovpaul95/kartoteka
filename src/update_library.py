"""Создание справочника из Metadata.zip базы LaunchBox Games Database."""
import gzip
import json
import sys
import tempfile
from pathlib import Path
from datetime import date
from collections import defaultdict
from update_metacritic import write_json
from xml.etree.ElementTree import iterparse
from zipfile import ZipFile

from rankings import console_platforms, high_rating, snapshot_date, write_rankings

def overview(text):
    if not text:
        return None
    text = ' '.join(text.split())
    if len(text) <= 1200:
        return text
    end = max(text.rfind(mark, 280, 1200) for mark in ('. ', '! ', '? '))
    return text[:end+1] if end > 0 else text[:1198].rsplit(' ', 1)[0] + '…'

rows = {}
covers = {}
shots = {}
ratings = {}
facts = {}
steam_apps = {}
media = defaultdict(set)
release_days = defaultdict(list)
with ZipFile(sys.argv[1]) as archive, archive.open('Metadata.xml') as stream:
    platforms = sorted(set(console_platforms(archive)) | {'Windows'})
    ranked_platforms = set(platforms)
    as_of = snapshot_date(archive)
    events = iterparse(stream, events=('start', 'end'))
    _, root = next(events)
    for event, node in events:
        if event != 'end' or node.tag not in ('Game', 'GameImage', 'GameAlternateName'):
            continue
        get = node.findtext
        key = get('DatabaseID')
        if node.tag == 'Game' and key and get('Name') and get('Platform'):
            release = get('ReleaseDate')
            if release:
                try: release = date.fromisoformat(release).isoformat()
                except ValueError: release = None
            try:
                stars = float(get('CommunityRating') or 0)
                votes = max(0,int(get('CommunityRatingCount') or 0))
            except ValueError:
                stars, votes = 0, 0
            facts[key] = [release,get('ReleaseType'),get('Cooperative')=='true' if get('Cooperative') in ('true','false') else None,
                          get('MaxPlayers'),get('Genres'),get('ESRB'),stars if 0<stars<=5 and votes>0 else None,votes or None,None]
            steam_id=get('SteamAppId')
            if get('Platform')=='Windows' and steam_id and steam_id.isdigit() and int(steam_id)>0:
                steam_apps[key]=int(steam_id)
            if get('Platform') in ranked_platforms:
                release_type = get('ReleaseType')
                published = release_type in ('Released', 'Early Access', 'Homebrew', 'Unlicensed')
                announced = release_type == 'Unreleased' and release and release > as_of
                if release and (published or announced):
                    release_days[release].append([int(key),get('Name'),get('Platform')])
                rating = high_rating(node, as_of)
                if rating:
                    ratings[key] = rating
            year = (get('ReleaseDate') or get('ReleaseYear') or '')[:4]
            rows[key] = [int(key), get('Name'), get('Platform'), year or None,
                         get('Publisher'), get('Genres'), None, get('Developer'),
                         get('MaxPlayers'), get('ESRB'), [], overview(get('Overview'))]
        if node.tag == 'GameImage' and get('Type') in ('Cart - Front','Disc'):
            media[key].add('cart' if get('Type')=='Cart - Front' else 'disc')
        if node.tag == 'GameImage' and get('Type') == 'Box - Front':
            rank = {'North America': 0, 'Europe': 1, 'World': 2}.get(get('Region'), 3)
            if key not in covers or covers[key][0] > rank:
                covers[key] = (rank, get('FileName'))
        if node.tag == 'GameImage' and get('Type') == 'Screenshot - Gameplay':
            gallery = shots.setdefault(key, [])
            if len(gallery) < 3:
                gallery.append(get('FileName'))
        node.clear()
        root.clear()
for key, row in rows.items():
    row[10] = shots.get(key, [])
    row[6] = covers.get(key, (0, None))[1]
for key,types in media.items():
    if key in facts: facts[key][-1] = sorted(types)
payload = json.dumps(list(rows.values()), ensure_ascii=False, separators=(',', ':')).encode()
target = Path(__file__).resolve().parent / 'library.json.gz'
if len(rows) < 100000 or not covers:
    raise ValueError('Получен неполный справочник LaunchBox')
with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as stream:
    stream.write(gzip.compress(payload, compresslevel=6, mtime=0))
temporary = Path(stream.name)
temporary.chmod(target.stat().st_mode & 0o777 if target.exists() else 0o644)
temporary.replace(target)
write_json(target.parent.parent/'assets/catalog/editions.json', dict(version=1,asOf=as_of,facts=facts,days=release_days,steam=steam_apps))
write_rankings(platforms, as_of, rows, ratings)
print(len(rows), 'изданий,', len(ratings), 'изданий с высокой оценкой')
