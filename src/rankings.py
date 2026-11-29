"""Снимок высоких оценок сообщества для консольных изданий LaunchBox."""
import json
import math
import tempfile
from datetime import date
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent


def console_platforms(archive):
    with archive.open('Platforms.xml') as stream:
        platforms = ElementTree.parse(stream)
    return sorted({p.findtext('Name') for p in platforms.findall('Platform')
                   if p.findtext('Category') in {'Consoles', 'Handhelds'}
                   and p.findtext('Name') not in {'WASM-4', 'PICO-8', 'Sony PSP Minis'}})


def high_rating(node, as_of):
    if node.findtext('ReleaseType') != 'Released':
        return None
    release = node.findtext('ReleaseDate') or node.findtext('ReleaseYear') or ''
    if release[:10] > as_of:
        return None
    try:
        score = float(node.findtext('CommunityRating') or '')
        count = int(node.findtext('CommunityRatingCount') or '')
    except ValueError:
        return None
    if not math.isfinite(score) or not 4 <= score <= 5 or count < 1:
        return None
    return score, count


def snapshot_date(archive):
    return date(*archive.getinfo('Metadata.xml').date_time[:3]).isoformat()


def write_rankings(platforms, as_of, rows, ratings):
    groups = {p: [] for p in platforms}
    for key, (score, votes) in ratings.items():
        number, title, platform, year, _, _, cover = rows[key][:7]
        groups[platform].append([number, title, year, score, votes, cover])
    if not any(groups.values()):
        raise ValueError('В архиве не найдены оценки изданий для консолей')
    path = ROOT / 'assets/catalog/ratings.json'
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False, encoding='utf-8') as out:
        json.dump(dict(version=1, asOf=as_of, platforms=groups), out, ensure_ascii=False,
                  separators=(',', ':'), allow_nan=False)
    tmp = Path(out.name)
    tmp.chmod(0o644)
    tmp.replace(path)
