"""Сборка автономного HTML. python3 src/build.py из корня распакованного архива."""
from pathlib import Path
import base64,html,json,sys,os,re
from functools import lru_cache
from urllib.parse import urlencode
src=Path(__file__).resolve().parent
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else src.parent
dbpath=Path(sys.argv[2]) if len(sys.argv)>2 else root/'Nintendo_Switch_Games.json'
target=Path(sys.argv[3]) if len(sys.argv)>3 else root/'Nintendo_Switch_Collection.html'
data=json.loads(dbpath.read_text(encoding='utf-8'))
def esc(v):return html.escape(str(v or ''),quote=True)
def serialize(v):return json.dumps(v,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c').replace('\u2028','\\u2028').replace('\u2029','\\u2029')
@lru_cache(None)
def uri(p):
 if '--linked' in sys.argv:return p
 path=root/p
 fmt={'webp':'webp','jpeg':'jpeg','jpg':'jpeg','png':'png'}[path.suffix.lower()[1:]]
 return 'data:image/'+fmt+';base64,'+base64.b64encode(path.read_bytes()).decode()
assets={p:uri(p) for g in data['games'] for s in g['screens'] for p in [s['path']]}
for h in data['heroes']:assets[h['image']]=uri(h['image'])
cards=[];static=[]
for i,g in enumerate(data['games']):
 t=esc(g['title']);gid=g['id'];k=g.get('coverKind');srcpath=g.get('cover');label='Обложка' if k=='box' else 'Игровой кадр' if k=='screen' else 'Арт игры';im='<img loading="'+('eager' if i<6 else 'lazy')+'" decoding="async" alt="'+label+' · '+t+'" src="'+uri(srcpath)+'">' if srcpath else '<span class="noart"><b>'+t+'</b><small>Обложка не найдена</small></span>'
 badge='<span class="score" title="Metacritic · критики">'+str(g['critic'])+'</span>' if g.get('critic') is not None else ''
 if k and k!='box':badge+='<span class="formatnote">'+label+'</span>'
 sub=' · '.join(str(x) for x in [('Switch / Switch 2' if g['platform']=='Обе' else g['platform']),g['year'],'Анонс' if g['status']=='announced' else None] if x)
 price='<div class="cardprice">от '+format(g['minPrice'],',').replace(',',' ')+' ₽</div>' if g.get('minPrice') is not None else ''
 cards.append('<article class="card" data-id="'+gid+'"><a class="cardlink" href="#game/'+gid+'"><span class="coverframe">'+im+badge+'</span><h3>'+t+'</h3><div class="mini">'+esc(sub)+'</div>'+price+'</a><button class="savecard" aria-label="Хочу купить '+t+'"><svg><use href="#i-bookmark"/></svg></button><span class="cardstate"></span></article>')
 static.append('<section class="staticinfo" id="game/'+gid+'"><h3>'+t+'</h3><p>'+esc(sub)+' · '+esc(g['genre'])+'</p><p>'+esc(g.get('description'))+'</p><a href="'+esc(g.get('source'))+'">Источник ↗</a> · <a href="#grid">К обложкам ↑</a></section>')
tmpl=(src/'layout.html').read_text();icons=json.loads((src/'icons.json').read_text());vals={'ICONS':''.join('<symbol id="i-'+k+'" viewBox="0 0 24 24">'+s+'</symbol>' for k,s in icons.items()),'CSS':(src/'style.css').read_text(),'JS':(src/'catalog.js').read_text(),'DATA':serialize(data),'ASSETS':serialize(assets),'HERO':uri(data['heroes'][0]['image']),'HEROID':data['heroes'][0]['id'],'CARDS':''.join(cards),'COUNT':str(len(cards)),'STATIC':''.join(static)}
initial = {}
if '--personal' in sys.argv:
 initial=json.loads(Path(sys.argv[sys.argv.index('--personal')+1]).read_text())
covers={}
for f in sorted((src.parent/'assets').glob('library*/*.webp')):
 covers[f.stem]=str(f.relative_to(src.parent)) if '--linked' in sys.argv else 'data:image/webp;base64,'+base64.b64encode(f.read_bytes()).decode()
art=json.loads((src/'collection_art.json').read_text())
equipment_art={}
for key,item in json.loads((src/'hardware_art.json').read_text()).items():
 if not item['source'].startswith('https://') and key not in initial.get('hardware',{}):
  continue
 path=item['file']
 image=path if '--linked' in sys.argv else 'data:image/webp;base64,'+base64.b64encode((src.parent/path).read_bytes()).decode()
 equipment_art[key]={'kind':item['kind'],'source':item['source'],'image':image}
vals['EQUIPMENTART']=serialize(equipment_art)
vals['CORRECTIONS']=serialize(json.loads((src/'hardware_corrections.json').read_text()))

series=src.parent/'assets/library/series.webp'
covers['series']='data:image/webp;base64,'+base64.b64encode(series.read_bytes()).decode()
web='--web' in sys.argv
if web and ('--linked' not in sys.argv or '--personal' in sys.argv):
 raise ValueError('Для веб-публикации требуется общая связанная сборка')
vals['HOSTING']='pages' if web else 'local'
origin=os.environ.get('KARTOTEKA_ACCOUNT_ORIGIN','').rstrip('/')
if origin and not re.fullmatch(r'https://[a-zA-Z0-9.-]+(?::[0-9]+)?',origin):
 raise ValueError('Для кабинета нужен HTTPS origin')
vals['ACCOUNT_LINK']='href="'+esc(origin+'/account/')+'"' if origin else 'hidden'
snapshot='' if web else base64.b64encode((src/'library.json.gz').read_bytes()).decode('ascii')
if '--linked' in sys.argv and not web:
 # Browsers restrict fetch from file://. Load this snapshot only when needed.
 fallback=target.parent/'src/library-file.js'
 fallback.parent.mkdir(parents=True,exist_ok=True)
 fallback.write_text("document.getElementById('libraryData').textContent='"+snapshot+"';\n",encoding='ascii')
 snapshot=''
vals.update(ART=serialize(art), INITIAL=serialize(initial), COVERS=serialize(covers), LIBRARY=snapshot)
platforms=json.loads((src/'platforms.json').read_text())
for platform in platforms:
 path=platform.get('file')
 platform['image']=(path if '--linked' in sys.argv else 'data:image/webp;base64,'+base64.b64encode((src.parent/path).read_bytes()).decode()) if path else None
# Эти издания образуют постоянную витрину независимо от изменений оценок LaunchBox.
home_games = [
 (3996, 'Halo: Combat Evolved', 'Xbox', '20915ba2-b5a2-4340-aa66-a2d703d27941.jpg'),
 (9040, 'Red Dead Redemption', 'PlayStation 3', 'r2_75d6169f-5ff4-4b23-ac64-0dd5565b0aa4.jpg'),
 (2319, 'Paper Mario: The Thousand-Year Door', 'GameCube', '0df8fb2d-f9cf-4129-91c0-44e186bff450.jpg'),
]
vals['HOMEGAMES'] = ''.join(
 f'<a href="#game/lb-{number}" aria-label="{esc(title)} · {esc(platform)}" title="{esc(title)} · {esc(platform)}">'
 f'<img src="{esc(covers[filename])}" alt="{esc(title)}" decoding="async"></a>'
 for number, title, platform, filename in home_games
)
platform_by_id = {p['id']: p for p in platforms}
dreamcast_file = 'assets/home/dreamcast.webp'
dreamcast_image = dreamcast_file if '--linked' in sys.argv else 'data:image/webp;base64,' + base64.b64encode((src.parent/dreamcast_file).read_bytes()).decode()
home_platforms = [('lbp-49', 'PlayStation 3'), ('lbp-19', 'Xbox 360'), ('lbp-31', 'Nintendo GameCube'), ('lbp-40', 'Sega Dreamcast')]
tiles = []
for key, label in home_platforms:
 platform = platform_by_id[key]
 photo = dreamcast_image if key == 'lbp-40' else platform['image']
 query = urlencode({'platform': platform['title']})
 tiles.append(f'<a class="platformTile" href="#allgames?{esc(query)}"><span class="platformPhoto"><img src="{esc(photo)}" alt="" decoding="async"></span>'
              f'<span class="platformName">{esc(label)}<svg aria-hidden="true"><use href="#i-right"/></svg></span></a>')
vals['HOMEPLATFORMS'] = ''.join(tiles)
from catalog_updates import publish
vals['VERSIONS']=serialize(publish())
for token,filename in [('EDITIONFACTS','editions'),('PRESS','metacritic')]:
 vals[token]=serialize(json.loads((src.parent/'assets/catalog'/f'{filename}.json').read_text()))
vals['RATINGS']=serialize(json.loads((src.parent/'assets/catalog/ratings.json').read_text()))
vals['EXCLUSIVES']=serialize(json.loads((src.parent/'assets/catalog/exclusives.json').read_text()))
vals['TRANSLATOR']='' if '--linked' in sys.argv else (src.parent/'assets/translation/en-ru-v1.js').read_text().replace('</script',r'<\/script')
vals['DIRECTORY']=serialize(dict(discs=json.loads((src/'disc_editions.json').read_text()),russianDescriptions=json.loads((src/'descriptions_ru.json').read_text()),platforms=platforms,devices=json.loads((src/'device_profiles.json').read_text()),editions=json.loads((src/'edition_notes.json').read_text())))
vals['JS']=vals['JS'].replace('/* LIBRARY */',(src/'library.js').read_text()+'\n'+(src/'hardware.js').read_text()+'\n'+(src/'discover.js').read_text()+'\n'+(src/'enrichment.js').read_text()+'\n'+(src/'translation.js').read_text()+'\n'+(src/'exclusives.js').read_text()+'\n'+(src/'rankings.js').read_text()+'\n'+(src/'portal.js').read_text()+'\n'+(src/'browse.js').read_text()+'\n'+(src/'account.js').read_text()+'\n'+(src/'sync-merge.js').read_text()+'\n'+(src/'github-sync.js').read_text())
import re
target.write_text(re.sub(r'@@([A-Z]+)@@',lambda m:vals[m[1]],tmpl),encoding='utf-8')
