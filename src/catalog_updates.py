"""Манифест опубликованных справочников для открытых вкладок портала."""
import json
from pathlib import Path
from update_metacritic import write_json

ROOT = Path(__file__).resolve().parent.parent
FILES = {'library':'src/library.json.gz','editions':'assets/catalog/editions.json',
         'metacritic':'assets/catalog/metacritic.json','exclusives':'assets/catalog/exclusives.json',
         'ratings':'assets/catalog/ratings.json','platforms':'src/platforms.json'}


def publish():
    versions = {key:str((ROOT/path).stat().st_mtime_ns) for key,path in FILES.items()}
    target = ROOT/'assets/catalog/versions.json'
    if not target.exists() or json.loads(target.read_text())!=versions:
        write_json(target, versions)
    return versions
