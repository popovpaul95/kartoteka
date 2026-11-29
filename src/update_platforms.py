"""Обновить локальные карточки консолей из Platforms.xml и витрины LaunchBox."""
import io
import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote
from xml.etree import ElementTree
from zipfile import ZipFile
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
HOST = 'https://gamesdb.launchbox-app.com'

def download(url):
    return subprocess.check_output(['curl', '-fsSL', '--compressed', '--retry', '2', '--connect-timeout', '8', '--max-time', '35', url])

class PlatformLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.slug = None
        self.links = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a':
            self.slug = re.fullmatch(r'/platforms/games/([0-9]+-[a-z0-9-]+)', attrs.get('href', ''))
        if tag == 'img' and self.slug and attrs.get('src', '').startswith('https://images.launchbox-app.com/'):
            self.links[attrs.get('alt', '').strip()] = (self.slug[1], attrs['src'])

    def handle_data(self, data):
        if self.slug and data.strip() and data.strip() not in self.links:
            self.links[data.strip()]=(self.slug[1],None)

    def handle_endtag(self, tag):
        if tag == 'a':
            self.slug = None

def main(archive):
    parser = PlatformLinks()
    with ZipFile(archive) as z:
        root = ElementTree.fromstring(z.read('Platforms.xml'))
    aliases = {}
    for n in root.findall('PlatformAlternateName'):
        aliases.setdefault(n.findtext('Name'), []).append(n.findtext('Alternate'))
    target=ROOT/'src/platforms.json'
    existing={r['id']:r for r in json.loads(target.read_text())} if target.exists() else {}
    for old in existing.values():
        slug=old['source'].rsplit('/',1)[-1]
        parser.links[old['title']] = (slug,old.get('imageSource'))
    devices = [n for n in root.findall('Platform') if n.findtext('Category') in ('Consoles','Handhelds')
               and n.findtext('Name') not in ('PICO-8','WASM-4','Sony PSP Minis')]
    if any(n.findtext('Name') not in parser.links for n in devices):
        home=download(HOST).decode()
        parser.feed(home)
        pages=re.search(r'pages:\s*(\d+)',home)
        for number in range(2,int(pages[1])+1 if pages else 2):
            parser.feed(download(f'{HOST}/page/{number}').decode())
    def profile(n):
        title = n.findtext('Name')
        if title not in parser.links:
            raise ValueError(f'Платформа отсутствует в витрине: {title}')
        slug, url = parser.links[title]
        key = 'lbp-' + slug.split('-')[0]
        path = Path('assets/platforms') / (key + '.webp')
        (ROOT / path).parent.mkdir(exist_ok=True)
        old=existing.get(key,{})
        if old.get('imageSource') and ((ROOT / path).is_file() or old.get('imagePage')):
            url=old['imageSource']
        if not (ROOT / path).is_file():
            article=title.replace('Sony Playstation','PlayStation').replace('Sony PSP','PlayStation Portable').replace('Microsoft Xbox','Xbox').replace('Nintendo Game Boy','Game Boy')
            article={'PlayStation':'PlayStation (console)','Xbox':'Xbox (console)','Xbox Series X/S':'Xbox Series X and Series S','Nintendo Virtual Boy':'Virtual Boy','Ouya':'Ouya (console)'}.get(article,article)
            try:
                if not url:
                    page=json.loads(download('https://en.wikipedia.org/api/rest_v1/page/summary/'+quote(article.replace(' ','_'))))
                    url=page['thumbnail']['source']
                im=Image.open(io.BytesIO(download(url))).convert('RGBA')
                im.thumbnail((560,450))
                im.save(ROOT / path,'WEBP',quality=86)
            except (ValueError,KeyError,OSError,subprocess.SubprocessError):
                print('Нет фотографии:',title,flush=True)
        specs = {k:n.findtext(k) for k in ('Manufacturer','Developer','Cpu','Memory','Media','Display','ReleaseDate') if n.findtext(k)}
        return dict(id=key,title=title,aliases=aliases.get(title,[]),category=n.findtext('Category'),
                    specs=specs,overview=n.findtext('Notes'),source=HOST+'/platforms/details/'+slug,
                    file=str(path) if (ROOT / path).exists() else None,imageSource=url, imagePage=old.get('imagePage'))
    if len(devices)<60:
        raise ValueError('Не удалось получить полный список платформ')
    with ThreadPoolExecutor(8) as pool:
        rows=list(pool.map(profile,devices))
    if existing and len(rows)<len(existing)*0.95:
        raise ValueError('Не удалось получить полный каталог консолей')
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=target.parent,delete=False) as out:
        json.dump(rows,out,ensure_ascii=False,indent=1)
    update=Path(out.name)
    update.chmod(0o644)
    update.replace(target)
    print(len(rows),'платформ')

if __name__=='__main__':
    main(sys.argv[1])
