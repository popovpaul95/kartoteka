'use strict';
document.documentElement.classList.add('js');
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const {games,heroes,asOf}=JSON.parse($('#catalogData').textContent);
const images=JSON.parse($('#assetData').textContent);$('#assetData').remove();$('#catalogData').remove();
const byId=new Map(games.map(g=>[g.id,g])), cards=new Map($$('.card').map(c=>[c.dataset.id,c]));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>'<svg aria-hidden="true"><use href="#i-'+n+'"/></svg>';
const yes=v=>v===true?'Да':v===false?'Нет':'Нет данных';
const known=v=>v!==undefined&&v!==null&&v!=='';
const iprice=v=>known(v)?new Intl.NumberFormat('ru-RU').format(v)+' ₽':'Нет цены';
const ruDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v.slice(8)+'.'+v.slice(5,7)+'.'+v.slice(0,4):v;
const statusNames={wish:'Хочу купить',owned:'Куплено',playing:'Играю',done:'Пройдено',skip:'Не интересно'};
const stockNames={full:'Полноценный картридж',key:'Game-Key Card',code:'Код в коробке',digital:'Цифровая версия'};
const owned=s=>['owned','playing','done'].includes(s), plat=p=>p==='Обе'?'Switch и Switch 2':p;
const normal=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const views={home:'Главная',calendar:'Календарь релизов',exclusives:'Эксклюзивы',allgames:'Каталог игр',consoles:'Каталог консолей',catalog:'Подборка Nintendo Switch и Switch 2',best:'Лучшие игры',collection:'Игры в коллекции',hardware:'Техника'};
/* LIBRARY */
const storageKey='kartoteka.collection.v1'; let memory={}, storeError=false, appliedHardware=new Set();
function readState(){try{
 if(cloud){
  const {entries,unknown}=validate({format:'NintendoSwitchCollection',version:1,entries:cloud.library.entries});
  if(unknown.length)throw Error('В библиотеке есть неизвестные записи');
  hardware=validateHardware(cloud.library.hardware);memory=entries;applyCards(memory);return
 }
 const raw=JSON.parse(localStorage.getItem(storageKey)||'null');
 const prior=raw?validate(raw).entries:{};
 hardware=validateHardware(raw?.hardware);
 seeded=!!raw?.seeded;
 memory=prior;
 appliedHardware=new Set(raw?.appliedHardware||[]);
 const additions=initialData.hardwareAdditions||[];
 let changed=false;
 if(!seeded&&Object.keys(initialEntries).length){
  const originals=validateHardware(initialData.hardware);
  for(const id of additions)delete originals[id];
  hardware={...originals,...hardware};
  memory={...validate({format:'NintendoSwitchCollection',version:1,entries:initialEntries}).entries,...prior};
  seeded=true;changed=true
 }
 for(const id of additions){
  if(appliedHardware.has(id)||!initialData.hardware?.[id])continue;
  const item=validateHardware({[id]:initialData.hardware[id]})[id];
  const model=modelFor(id,item);
  if(!hardware[id]&&!(model&&ownedModel(model)))hardware[id]=item;
  appliedHardware.add(id);changed=true
 }
 if(changed)save(memory);
 applyCards(memory)
}catch(e){if(cloud){accountConflict=true;syncNotice('Не удалось открыть все записи кабинета. Сохранение остановлено.');throw e}storeError=true}}
function toast(t){const el=$('#feedback');el.textContent=t;clearTimeout(toast.timer);toast.timer=setTimeout(()=>{el.textContent=''},4600)}
function save(next){if(cloud){memory=next;queueLibrary(next);return}const data={format:'NintendoSwitchCollection',version:1,seeded,appliedHardware:[...appliedHardware],hardware,entries:next};try{localStorage.setItem(storageKey,JSON.stringify(data));storeError=false}catch(e){storeError=true}memory=next;githubSync.changed();if(storeError&&!githubSync.connected())toast('Локальное сохранение недоступно. Экспортируйте JSON до закрытия файла.')}
function validate(o){
 if(!o||o.format!=='NintendoSwitchCollection'||o.version!==1||!o.entries||Array.isArray(o.entries)||typeof o.entries!=='object')throw Error('Неподдерживаемый формат файла');
 const entries={},unknown=[];for(const [id,v] of Object.entries(o.entries)){
  if(v?.card)validateCard(id,v.card);
  if(!byId.has(id)&&!v?.card){unknown.push(id);continue}
  if(!v||typeof v!=='object'||Array.isArray(v)||!(v.status===''||Object.hasOwn(statusNames,v.status)))throw Error('Неизвестный статус игры');
  const rec={status:v.status};for(const [k,max] of [['purchasePrice',1e9],['rating',10]]){const n=v[k];if(known(n)&&(typeof n!=='number'||!Number.isFinite(n)||n<0||n>max))throw Error('Некорректное число');rec[k]=known(n)?n:null}
  const d=v.purchaseDate||'';if(d&&(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d))throw Error('Некорректная дата');
  if(v.note!=null&&(typeof v.note!=='string'||v.note.length>16000))throw Error('Некорректный комментарий');
  if(v.stores!==undefined&&(!Array.isArray(v.stores)||v.stores.some(x=>!Object.hasOwn(pcStores,x))))throw Error('Неизвестный магазин');
  entries[id]={...(v.stores?.length?{stores:[...new Set(v.stores)]}:{}),...(v.card?{card:v.card}:personal.has(id)?{card:personal.get(id)}:{}),...rec,purchaseDate:d,note:v.note||''}
 }return{entries,unknown}
}
readState();try{const t=localStorage.getItem('kartoteka.theme');if(['light','dark'].includes(t))document.documentElement.dataset.theme=t}catch(e){}
function applyTheme(){
 const dark=document.documentElement.dataset.theme==='dark';
 $('#theme').setAttribute('aria-label',dark?'Включить светлую тему':'Включить тёмную тему');
 document.querySelector('meta[name="theme-color"]').content=dark?'#101314':'#f6f5f0'
}
applyTheme();
$('#theme').onclick=()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;applyTheme();try{localStorage.setItem('kartoteka.theme',t)}catch(e){}};
$('.skipLink').onclick=e=>{e.preventDefault();$('#mainContent').focus();$('#mainContent').scrollIntoView({block:'start'})};
let view='home',current=null,limit=24,heroIndex=0,savedScroll=0,lastView='home',lastListHash='home',quick='',lightSet=[],lightPos=0;
const filters={
 platform:['Нативная версия',[['one','Есть версия Switch'],['two','Есть версия Switch 2'],['both','Есть обе версии'],['onlyone','Только Switch'],['onlytwo','Только Switch 2']]],
 store:['Мой магазин ПК',Object.entries(pcStores)],
 score:['Оценки',[['1','Есть Metascore'],['80','Metascore от 80'],['90','Metascore от 90'],['players','Есть оценка игроков']]],
 genre:['Жанр',Array.from(new Set(games.flatMap(g=>g.genres))).sort((a,b)=>a.localeCompare(b,'ru')).map(x=>[x,x])],
 ru:['Русский язык',[['yes','Есть русский'],['ui','Есть интерфейс'],['sub','Есть субтитры'],['voice','Есть озвучка'],['no','Нет русского'],['unknown','Нет данных']]],
 physical:['Формат издания',[['yes','Есть коробка'],['full','Полный картридж'],['key','Game-Key Card'],['code','Код в коробке'],['digital','Только цифровое'],['unknown','Нет данных']]],
 coop:['Игра на одной консоли',[['yes','Есть кооператив'],['multi','2+ локальных игрока'],['no','Без кооператива']]],
 kids:['Возрастной рейтинг',[['3','PEGI 3'],['7','PEGI 3 или 7'],['12','PEGI 3, 7 или 12']]],
 hours:['Основной сюжет',[['short','До 10 часов'],['mid','От 10 до 30 часов'],['long','Свыше 30 часов']]],
 collection:['Личная отметка',[['any','Любая отметка'],['own','Куплена / играю / пройдена'],...Object.entries(statusNames),['unmarked','Без отметки']]],
 release:['Релиз',[['released','Уже вышла'],['announced','Анонсирована']]],
};
$('#filters').innerHTML=Object.entries(filters).map(([k,[label,opts]])=>'<label>'+esc(label)+'<select id="f-'+k+'"><option value="">Все варианты</option>'+opts.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('')+'</select></label>').join('');
const picks=[['','Все игры'],['physical','В коробке'],['coop','Вдвоём'],['kids','Для детей'],['upcoming','Анонсы']];
function chips(){ $('#chips').innerHTML=picks.map(([v,t])=>'<button data-quick="'+v+'" class="'+(v===quick?'on':'')+'" aria-pressed="'+(v===quick)+'">'+t+'</button>').join('') }
$('#chips').onclick=e=>{const b=e.target.closest('[data-quick]');if(b){quick=b.dataset.quick;limit=24;if(view==='allgames')saveGameFilters();render()}};
function filterValues(){return Object.fromEntries(Object.keys(filters).map(k=>[k,$('#f-'+k).value]))}
function matches(g,f,external=false){
 const s=memory[g.id]?.status;
 if(!external&&view==='exclusives'&&!nativeSelections.get(exclusivePlatform)?.has(g.id))return false;
 if(!external&&personal.has(g.id)&&view!=='collection')return false;

 if(view==='collection'&&!memory[g.id])return false;
 if(quick==='physical'&&g.physical!==true||quick==='coop'&&(external?!(g.coop||Number(g.players)>=2):g.coop!==true)||quick==='kids'&&!((g.pegi!=null&&g.pegi<=7)||['CERO A','ESRB E','E - Everyone','EC - Early Childhood'].includes(g.ageLabel))||quick==='upcoming'&&g.status!=='announced')return false;
 if(f.platform.startsWith('p:')?g.platform!==f.platform.slice(2):f.platform&&!(f.platform==='both'?g.platform==='Обе':f.platform==='onlytwo'?g.platform==='Switch 2':f.platform==='onlyone'?g.platform==='Switch':g.platform==='Обе'||g.platform===(f.platform==='one'?'Switch':'Switch 2')))return false;
 if(f.store&&!memory[g.id]?.stores?.includes(f.store))return false;
 if(f.genre&&!g.genres.includes(f.genre))return false;
 if(f.score&&(f.score==='players'?!known(g.user):!known(g.critic)||g.critic<Number(f.score)))return false;
 if(f.ru&&!(f.ru==='unknown'?g.russian==null:f.ru==='no'?g.russian===false:f.ru==='yes'?g.russian===true:g[{ui:'ruUi',sub:'ruSub',voice:'ruVoice'}[f.ru]]===true))return false;
 if(f.physical&&!(f.physical==='yes'?g.physical===true:f.physical==='unknown'?g.physical==null:f.physical==='digital'?g.physical===false:g.mediaTypes.includes(f.physical)))return false;
 if(f.coop&&!(f.coop==='multi'?(g.localMulti===true||external&&Number(g.players)>=2):g.coop===(f.coop==='yes')))return false;
 if(f.kids&&!(f.kids.startsWith('esrb:')?g.ageLabel?.split(' - ')[0]===f.kids.slice(5):g.pegi!=null&&g.pegi<=Number(f.kids)))return false;
 if(f.hours&&(f.hours==='unknown'?known(g.hours):!known(g.hours)||!(f.hours==='short'?g.hours<10:f.hours==='mid'?g.hours>=10&&g.hours<=30:g.hours>30)))return false;
 if(f.collection&&!(f.collection==='any'?!!memory[g.id]:f.collection==='unmarked'?!memory[g.id]:f.collection==='own'?owned(s):s===f.collection))return false;
 return !f.release||g.status===f.release
}
function cardState(id){const c=cards.get(id),s=memory[id]?.status,b=c.querySelector('.savecard');b.dataset.filled=String(!!s);const t=s?statusNames[s]:'Хочу купить';b.setAttribute('aria-label',s?'Изменить отметку «'+t+'»':'Хочу купить '+byId.get(id).title);b.title=s?t:'Хочу купить';c.querySelector('.cardstate').textContent=s?t:''}
function sortGames(rows,how){if(how==='featured')return rows;if(how==='name')return rows.sort((a,b)=>a.title.localeCompare(b.title,'ru'));
 const k={critic:'critic',user:'user',cheap:'minPrice',expensive:'minPrice',recent:'year',old:'year'}[how],sign=['cheap','old'].includes(how)?1:-1;
 return rows.sort((a,b)=>{if(!known(a[k]))return known(b[k])?1:0;if(!known(b[k]))return -1;const d=a[k]-b[k];if(!d&&k==='year')return sign*String(a.date||'').localeCompare(String(b.date||''));return sign*d})}
function render(){
 githubSync.show(view);
 if(view==='home'){
  $('#homeOwned').textContent=String(Object.values(memory).filter(r=>owned(r.status)).length);
  $('#homeDevices').textContent=String(Object.keys(hardware).length);
  return
 }
 const exclusive=view==='exclusives',native=exclusive&&switchPlatforms.has(exclusivePlatform);
 const best=view==='best',foreign=exclusive&&!!exclusivePlatform&&!native;
 const mixed=['allgames','collection','best','calendar'].includes(view);
 setFilterFamily(foreign||mixed,mixed?'*':exclusivePlatform);
 $('#f-store').closest('label').hidden=!mixed;
 $('#directoryControls').hidden=view!=='allgames';
 $('#sort').closest('label').hidden=best||view==='calendar';
 $('#calendarTools').hidden=view!=='calendar';
 const directoryPage=['allgames','consoles'].includes(view)||exclusive&&!native||best||view==='calendar';
 const heading=$('.listHeading'),tag=['catalog','collection'].includes(view)?'H2':'H1';
 if(heading.tagName!==tag){
  const replacement=document.createElement(tag);replacement.className='listHeading';
  replacement.append(...heading.childNodes);heading.replaceWith(replacement)
 }
 $('#bestTools').hidden=!best;
 if(best)bestControls();
 $('#exclusiveTools').hidden=!exclusive;
 $('#count').hidden=false;
 $('#f-platform').closest('label').hidden=exclusive||best||view==='allgames'||view==='calendar';
 if(exclusive)exclusiveControls();
 $('#directory').hidden=!directoryPage;
 $('#search').placeholder=exclusive&&!exclusivePlatform?'Найти платформу':['hardware','consoles'].includes(view)?'Найти устройство':'Найти игру';
 $('#search').setAttribute('aria-label',$('#search').placeholder);
 if(directoryPage){
  for(const id of ['equipment','collectionSummary','empty','lookup','hero','applied','grid'])$('#'+id).hidden=true;
  if(!foreign&&!mixed)$('#filters').hidden=true;
  $('.tools').hidden=!foreign&&!mixed;
  if(mixed)browseTools();
  if(foreign){externalFilters();return}
  if(exclusive)exclusiveDirectory();else if(best){if(bestState.source==='press')pressDirectory();else bestDirectory()}else if(view==='calendar')calendarDirectory();else directoryView();
  return
 }
 const hw=view==='hardware';
 $('#equipment').hidden=!hw;
 for(const el of [$('.tools'),$('#applied'),$('#grid')])el.hidden=hw;
 if(hw){
  $('#sectionTitle').textContent=views.hardware;
  for(const id of ['collectionSummary','more','filters','empty','lookup','hero'])$('#'+id).hidden=true;
  hardwareView();return
 }
 const select=$('#f-platform'),existing=new Set(Array.from(select.options,o=>o.value));
 for(const row of personal.values()){
  const p=platformName(row[2]),v='p:'+p;
  if(!existing.has(v)){existing.add(v);select.add(new Option(p,v))}
 }
 const f=filterValues(),q=normal($('#search').value);let rows=sortGames(games.filter(g=>(!q||(normal(g.title).includes(q)||normal(g.japaneseTitle).includes(q)))&&matches(view==='collection'?collectionProfile(g):g,f,view==='collection')).map(g=>view==='collection'?collectionProfile(g):g),$('#sort').value);
 const n=Object.values(f).filter(Boolean).length;$('#filterCount').textContent=n||'';const applied=[q?'Поиск':null,...Object.entries(f).filter(([,v])=>v).map(([k,v])=>($('#f-'+k).selectedOptions[0]?.text)),quick?picks.find(x=>x[0]===quick)[1]:null].filter(Boolean);
 $('#applied').hidden=!applied.length;$('#applied').innerHTML='<span>'+applied.map(esc).join(' · ')+'</span><button id="reset">Сбросить</button>';$('#reset').onclick=()=>{clearFilters();if(view==='best'){bestState={...bestState,q:''};history.replaceState(history.state,'','#'+bestHash())}render()};
 if(view==='collection')browseTools();else chips();$('#count').textContent=rows.length;$('#sectionTitle').textContent=native?'Эксклюзивы · '+exclusivePlatform:views[view];$('#hero').hidden=view!=='catalog';
 const frag=document.createDocumentFragment();for(const g of rows.slice(0,limit)){cardState(g.id);const card=cards.get(g.id),h=card.querySelector('h2,h3'),level=tag==='H1'?'h2':'h3';
  if(h.localName!==level){const title=document.createElement(level);title.textContent=h.textContent;h.replaceWith(title)}
  frag.append(card)}$('#grid').replaceChildren(frag);$('#more').hidden=rows.length<=limit;$('#more').textContent='Показать ещё '+Math.min(24,rows.length-limit);$('#empty').hidden=rows.length>0;
 $('#empty').innerHTML=view==='collection'&&!Object.keys(memory).length?'<strong>Здесь будет твоя коллекция</strong>Нажми на закладку у обложки или укажи статус в карточке игры.':'<strong>Игр с такими параметрами нет</strong>Попробуй изменить запрос или фильтры.';
 lookup();$('#collectionSummary').hidden=view!=='collection';if(view==='collection')collectionSummary()
}
function clearFilters(){Object.keys(filters).forEach(k=>$('#f-'+k).value='');$('#search').value='';quick='';limit=24}
$('#filters').onchange=$('#sort').onchange=()=>{limit=24;if(view==='allgames'){catalogSort=$('#sort').value;saveGameFilters()}render()};
$('#homeSearch').onsubmit=e=>{
 e.preventDefault();location.hash=allGamesHash('',$('#homeQuery').value.trim())
};
$('#search').oninput=()=>{
 if(view==='allgames')saveGameFilters();
 if(view==='best'){
  bestState={...bestState,q:$('#search').value};
  history.replaceState(history.state,'','#'+bestHash())
 }
 limit=24;render()
};
$('#more').onclick=()=>{limit+=24;render()};
$('#filterToggle').onclick=()=>{const e=$('#filters');e.hidden=!e.hidden;$('#filterToggle').setAttribute('aria-expanded',String(!e.hidden))};
$('#grid').onclick=e=>{const b=e.target.closest('.savecard');if(!b)return;const id=b.closest('.card').dataset.id;if(memory[id]?.status){location.hash='game/'+id+'/record';return}save({...memory,[id]:{...(memory[id]||{}),status:'wish'}});cardState(id);if(view==='collection')render();if(!storeError)toast('Добавлено в «Хочу купить»')};
function hero(n){heroIndex=(n+heroes.length)%heroes.length;const h=heroes[heroIndex];if(!h)return;const el=$('#hero');el.style.setProperty('--hero','url("'+images[h.image]+'")');$('#hTitle').textContent=h.title;$('#hSeries').textContent=h.series;$('#hLead').textContent=h.lead;$('#hOpen').href='#game/'+h.id;$('#hNumber').textContent=String(heroIndex+1).padStart(2,'0')+' / '+String(heroes.length).padStart(2,'0');$('#hRail').hidden=heroes.length<2}
$('#hPrev').onclick=()=>hero(heroIndex-1);$('#hNext').onclick=()=>hero(heroIndex+1);
function link(name,url){try{if(!['https:','http:'].includes(new URL(url).protocol))return ''}catch(e){return ''}return '<a class="link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(name)+icon('external')+'</a>'}
function facts(entries){return '<dl class="facts">'+entries.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(known(v)?v:'Нет данных')+'</dd></div>').join('')+'</dl>'}
function section(id,title,content){return '<section class="panel" id="'+id+'"><h2>'+esc(title)+'</h2>'+content+'</section>'}
function metric(label,v){return '<div class="metric"><small>'+esc(label)+'</small><b>'+esc(known(v)?v:'—')+'</b></div>'}
function storageNotice(){return storeError?'<p class="notice">Браузер ограничил локальное сохранение. Экспортируйте JSON, чтобы сохранить записи.</p>':''}
function collectionSummary(){
 const records=Object.entries(memory);const own=records.filter(([,r])=>owned(r.status)),want=records.filter(([,r])=>r.status==='wish');const paid=own.filter(([,r])=>known(r.purchasePrice));
 const budget=want.map(([id])=>byId.get(id)?.minPrice).filter(known);const released=games.filter(g=>g.status==='released'),inSet=own.filter(([id])=>byId.get(id)?.status==='released').length;
 const phys=games.filter(g=>g.status==='released'&&g.physical===true),physOwned=phys.filter(g=>owned(memory[g.id]?.status)).length;
 const percent=released.length?(100*inSet/released.length).toFixed(1).replace('.',','):0;
 const stat=(n,v,h)=>'<div class="stat"><small>'+n+'</small><b>'+v+'</b><span>'+h+'</span></div>';
 $('#collectionSummary').innerHTML='<div class="collection-actions"><div class="over">ЛИЧНАЯ БИБЛИОТЕКА</div><h1>Моя коллекция</h1>'+storageNotice()+'<div class="stats">'+stat('Куплено',own.length,'Включая игры в процессе и пройденные')+stat('Хочу купить',want.length,'В списке желаний')+stat('Потрачено',iprice(paid.reduce((v,[,r])=>v+r.purchasePrice,0)),'Цена указана у '+paid.length+' из '+own.length)+stat('Бюджет желаний',budget.length||!want.length?iprice(budget.reduce((a,b)=>a+b,0)):'Нет цен','По минимумам для '+budget.length+' из '+want.length)+'</div><div class="coverage"><progress max="'+Math.max(1,released.length)+'" value="'+inSet+'"></progress><b>'+percent+'% каталога эксклюзивов</b><span>'+inSet+' из '+released.length+' вышедших игр · отмечено '+physOwned+' из '+phys.length+' игр с коробкой</span></div><div class="files"><button class="smallbtn" id="exportJSON">Экспорт JSON</button><button class="smallbtn" id="exportCSV">Экспорт CSV</button><button class="smallbtn" id="importJSON">Импорт JSON</button><input type="file" id="infile" accept=".json,application/json" hidden></div><p>Импорт объединяет записи. При совпадении игры используется запись из файла.</p><details id="pasteBox"><summary>Вставить резервную копию текстом</summary><label class="pasteLabel">JSON коллекции<textarea id="pasteText" rows="4" spellcheck="false"></textarea></label><button class="smallbtn" id="pasteImport">Импортировать текст</button></details><div id="importResult" role="status"></div></div>';
 $('#exportJSON').onclick=async()=>{
  const entries=memory,devices=hardware;
  const russianDescriptions=await exportRussian(entries,devices);
  download('Nintendo_My_Collection.json','application/json',JSON.stringify({format:'NintendoSwitchCollection',version:1,exportedAt:new Date().toISOString(),entries,hardware:devices,russianDescriptions},null,2))
 };
 $('#exportCSV').onclick=()=>{const rows=[['Игра','Платформа','Статус','Цена покупки, ₽','Дата покупки','Личная оценка','Комментарий','Магазины ПК'],...records.map(([id,r])=>[byId.get(id).title,plat(byId.get(id).platform),statusNames[r.status]||'',r.purchasePrice,r.purchaseDate,r.rating,r.note,(r.stores||[]).map(k=>pcStores[k]).join(', ')])];download('Nintendo_My_Collection.csv','text/csv;charset=utf-8','\ufeff'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,m=>"'"+m).replace(/"/g,'""')+'"').join(';')).join('\r\n'))};
 function importText(text){const input=JSON.parse(text.replace(/^\ufeff/,''));const r=validate(input);hardware={...hardware,...validateHardware(input.hardware)};applyCards(r.entries);importRussian(input.russianDescriptions,r.entries,validateHardware(input.hardware));save({...memory,...r.entries});render();$('#importResult').textContent='Импортировано записей: '+Object.keys(r.entries).length+'. Игр вне каталога: '+r.unknown.length+'. Техника: '+Object.keys(input.hardware||{}).length+'.'}
 $('#pasteImport').onclick=()=>{try{importText($('#pasteText').value)}catch(err){$('#importResult').textContent='Файл не импортирован. '+err.message}};
 $('#importJSON').onclick=()=>$('#infile').click();$('#infile').onchange=async e=>{const file=e.target.files[0];if(!file)return;let contents;try{if(file.size>20e6)throw Error('Файл слишком большой');contents=await file.text();importText(contents)}catch(err){$('#importResult').textContent='Файл не импортирован. '+(contents===undefined?'Можно вставить текст резервной копии в поле выше. ': '')+err.message;if(contents===undefined)$('#pasteBox').open=true}finally{if($('#infile'))$('#infile').value=''}};
}
function download(name,type,data){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function editor(g){const r=memory[g.id]||{};return section('record','Моя запись',storageNotice()+'<form id="entry" class="editor">'+storeEditor(g)+'<label class="wide">Статус<select name="status"><option value="">Без статуса</option>'+Object.entries(statusNames).map(([k,n])=>'<option value="'+k+'" '+(r.status===k?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label>Цена покупки, ₽<input name="purchasePrice" type="number" inputmode="decimal" min="0" max="1000000000" step=".01" value="'+esc(r.purchasePrice)+'"></label><label>Дата покупки<input type="date" name="purchaseDate" value="'+esc(r.purchaseDate)+'"></label><label class="wide">Личная оценка из 10<input type="number" inputmode="decimal" name="rating" min="0" max="10" step=".1" value="'+esc(r.rating)+'"></label><label class="wide">Комментарий<textarea name="note" maxlength="16000" placeholder="Регион картриджа, состояние коробки, впечатления…">'+esc(r.note)+'</textarea></label><div class="wide"><button class="smallbtn btnaccent" type="submit">Сохранить запись</button></div><span class="wide editorStatus" role="status"></span></form>')}
function copyControl(g){
  const copy=document.createElement('button');copy.className='smallbtn';copy.textContent='Добавить другой экземпляр';
  copy.onclick=()=>{
   const edition=prompt('Как отличить этот экземпляр? Например, регион или название издания.');if(!edition?.trim())return;
   const row=[...(personal.get(g.id)||[null,g.title,g.platform,String(g.year||''),g.publisher,g.genres.join(';'),null])];row[6]=g.artFile||row[6];row[0]=null;row[1]=(g.title+' — '+edition.trim()).slice(0,300);
   addPurchase('user-'+crypto.randomUUID(),row)
  };
  $('#record').append(copy);
}
function wireEditor(g){copyControl(g);
 if(g.id.startsWith('user-')){
  const rename=document.createElement('button');rename.className='smallbtn';rename.textContent='Уточнить название';
  rename.onclick=()=>{
   const title=prompt('Название игры или издания',g.title)?.trim();if(!title||title===g.title)return;
   const row=[...personal.get(g.id)];row[1]=title.slice(0,300);g.title=row[1];personal.set(g.id,row);
   const card=cards.get(g.id);card.querySelector('h2,h3').textContent=g.title;card.querySelector('.noart b').textContent=g.title;
   save({...memory,[g.id]:{...memory[g.id],card:row,status:memory[g.id]?.status||'owned'}});openDetail(g,'record')
  };
  $('#record').append(rename)
 }
 const f=$('#entry');f.oninput=()=>{f.querySelector('.editorStatus').textContent='Есть несохранённые изменения'};f.onsubmit=e=>{e.preventDefault();const fields=new FormData(f),v=Object.fromEntries(fields);if(fields.has('stores'))v.stores=fields.getAll('stores');['purchasePrice','rating'].forEach(k=>v[k]=v[k]===''?null:Number(v[k]));const n={...memory};if(Object.values(v).some(known))n[g.id]={...v,...(personal.has(g.id)?{card:personal.get(g.id)}:{})};else delete n[g.id];save(n);if(n[g.id]){prepareRussian(gameTranslationSource(g.id,n[g.id]));keepOwnedMedia(g.id);if(needsArticle(g.id))enrichUnknown(g.id,false)};cardState(g.id);f.querySelector('.editorStatus').textContent=githubSync.connected()?'Сохраняется на устройстве…':storeError?'Запись в памяти. Сохраните копию через экспорт JSON.':cloud?'Сохраняется в кабинете…':'Сохранено на этом устройстве.'}}
function openDetail(g,focus){
 if(memory[g.id]){keepOwnedMedia(g.id);upgradeSavedEdition(g.id)}
 const src=cards.get(g.id).querySelector('img')?.getAttribute('src');const shots=g.screens.filter(s=>images[s.path]);
 lightSet=[...(src?[{src,label:g.artDescription||(g.coverKind==='box'?'Обложка издания':g.coverKind==='screen'?'Кадр трейлера':'Арт игры')}]:[]),...shots.map((s,i)=>({src:images[s.path],label:'Игровой кадр '+(i+1)}))];
 const metrics=metric('Metascore',g.critic)+metric('Игроки · MC',g.user)+metric('Основной сюжет',known(g.hours)?g.hours+' ч':null)+metric('Цена от',known(g.minPrice)?iprice(g.minPrice):null);
 const cover=src?'<button class="detailcover" data-light="0" aria-label="Увеличить обложку"><img alt="'+esc(g.title)+'" src="'+esc(src)+'"></button>':'<div class="noart"><small>Обложка не найдена</small></div>';
 if(personal.has(g.id)){editionLayout(g,personal.get(g.id),cover,focus);return}
 const fieldRefs=new Map();function ref(label,url){if(url&&!fieldRefs.has(url))fieldRefs.set(url,label)}
 ref('Карточка игры',g.source);ref('Японская версия',g.japaneseSource);ref('Дата релиза',g.releaseSource);ref('Специальное издание',g.editionSource);(g.editionSources||[]).forEach(u=>ref('Комплектация издания',u));ref('Региональные выпуски',g.physicalEditionSource);ref('Характеристики издания',g.metaSource);ref('Об игре',g.descriptionSource);ref('Metacritic · критики',g.scoreSource);ref('Metacritic · игроки',g.userScoreSource);ref('HowLongToBeat',g.hoursSource);ref('Обложка и галерея',g.artPage);ref('Файл обложки',g.coverSource);Object.entries(g.fieldSources||{}).forEach(([k,u])=>ref('Сведения об издании',u));
 const gallery=shots.length?section('gallery','Галерея','<div class="gallery">'+shots.map((s,i)=>'<button data-light="'+(i+(src?1:0))+'" aria-label="Увеличить кадр '+(i+1)+'"><img loading="lazy" src="'+images[s.path]+'" alt="'+esc(g.title)+' — кадр '+(i+1)+'"></button>').join('')+'</div>'):'';
 const bareFeatures=g.features?.length?'<ul>'+g.features.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul>':'<p>Особенности пока не описаны.</p>';
 const features=bareFeatures+(shots.length?'':'<p class="quiet">Подтверждённые игровые кадры пока не найдены.</p>');
 const spec=section('spec','Об издании',facts([...(g.japaneseTitle?[['Японское название',g.japaneseTitle]]:[]),['Нативные версии',plat(g.platform)],['Дата выхода',[(ruDate(g.date)||g.year||'Срок не объявлен'),g.dateRegion].filter(Boolean).join(' · ')],['Статус',g.status==='announced'?'Анонсирована':'Вышла'],['Жанр',g.genres.join(', ')],['Разработчик',g.developer],['Издатель',g.publisher],['Возраст',g.ageLabel],['Локальные игроки',g.players],['Локальный кооператив',yes(g.coop)],['Русский язык',yes(g.russian)],['Интерфейс / субтитры / голос',[g.ruUi,g.ruSub,g.ruVoice].map(yes).join(' / ')],['Коробочное издание',yes(g.physical)],['Носитель',g.title==='Mario Kart Live: Home Circuit'?'Цифровая загрузка и физический набор с машинкой':g.mediaTypes.map(x=>stockNames[x]||x).join(' / ')],['Регион игры',g.region]])+(g.compatibilityNote?'<p>Совместимость со Switch 2: '+esc(g.compatibilityNote)+'</p>':'')+(g.mediaRegion?'<p class="quiet">Данные о носителе: '+esc(g.mediaRegion)+'</p>':'')+(g.notes?'<p>'+esc(g.notes)+'</p>':'')+(g.editions?'<p><b>Особые издания.</b> '+esc(g.editions)+'</p>':'')+(g.editionNotes&&g.editionNotes!==g.editions?'<details><summary>Другие сведения о комплектациях</summary><p>'+esc(g.editionNotes)+'</p></details>':'')+(g.physicalEditions?.length?'<details><summary>Коробки по регионам ('+g.physicalEditions.length+')</summary><div class="skutables">'+g.physicalEditions.map(v=>'<div class="variant"><b>'+esc(v.region)+'</b>'+esc([v.name,v.carrier,v.code].filter(Boolean).join(' · '))+'<span>'+esc(Object.keys(v.languages||{}).length?'Языки: '+Object.keys(v.languages).join(', '):'Языки не указаны')+'</span></div>').join('')+'</div></details>':'')+(g.cartridgeVariants?.length?'<details><summary>Коды и языки картриджей ('+g.cartridgeVariants.length+')</summary><ul>'+g.cartridgeVariants.map(v=>'<li>'+esc([v.productCode,v.region,Array.isArray(v.languages)?v.languages.join(', '):v.languages].filter(Boolean).join(' · '))+' '+link('Источник',v.source)+'</li>').join('')+'</ul></details>':'')+'<p class="quiet">Указаны нативные версии. Совместимость игр первого Switch с новой консолью зависит от игры и аксессуаров.</p>');
 const reviews=section('reviews','Отзывы и обзоры',(g.verdict?'<p>'+esc(g.verdict)+'</p>':'<p>Резюме русскоязычных отзывов пока не составлено.</p>')+'<div class="links">'+(g.reviewLinks||[]).map(v=>link(v.name,v.url)).join('')+'</div><details style="margin-top:12px"><summary>Найти другие мнения</summary><div class="links">'+Object.entries(g.reviewSearch).map(([k,v])=>link('Поиск · '+k,v)).join('')+'</div></details>');
 const offers=g.offers||[];const offer=v=>'<a class="offer" target="_blank" rel="noopener noreferrer" href="'+esc(v.url)+'"><span>'+esc(v.shop)+' ↗<small>'+esc(v.edition)+'</small><small>'+esc([v.condition==='used'?'Б/у':v.condition==='new'?'Новая':null,v.availability,v.priceNote].filter(Boolean).join(' · '))+'</small></span><strong>'+esc(known(v.price)?iprice(v.price):'—')+'</strong></a>';
 const purchase=section('purchase','Покупка в России',g.physical===false?'<p>Подтверждена только цифровая версия.</p>':(g.shopSearch?(g.physical==null?'<p>Выпуск в коробке пока не подтверждён. Поиск по названию игры</p>':'<p>Поиск коробочного издания</p>')+'<div class="links shoplinks">'+Object.entries(g.shopSearch).map(([n,u])=>link(n,u)).join('')+'</div>':'')+(offers.length?'<h3>Карточки магазинов</h3><div class="offers">'+offers.slice(0,4).map(offer).join('')+'</div>'+(offers.length>4?'<details><summary>Ещё предложений: '+(offers.length-4)+'</summary>'+offers.slice(4).map(offer).join('')+'</details>':''):'<p class="quiet">Активные предложения с подтверждённой ценой пока не найдены.</p>')+facts([['Минимум',iprice(g.minPrice)],['Ориентир новой',iprice(g.newPrice)],['Ориентир б/у',iprice(g.usedPrice)],['Проверка цены',ruDate(g.priceDate)]])+(g.priceBasis?'<p class="quiet">'+esc(g.priceBasis)+'</p>':''));
 const sourcePanel=section('sources','Источники',ratingFacts(g.id)+'<div class="links">'+Array.from(fieldRefs,([u,n])=>link(n,u)).join('')+'</div>'+(g.scorePlatform?'<p class="quiet">Оценки Metacritic: '+esc(g.scorePlatform)+(g.scoreAsOf?' · срез '+esc(ruDate(g.scoreAsOf)):'')+'.</p>':'')+(g.userScoreAsOf?'<p class="quiet">Пользовательская оценка на '+esc(ruDate(g.userScoreAsOf))+'.</p>':'')+(g.hoursAsOf?'<p class="quiet">Основной сюжет по HowLongToBeat, срез '+esc(ruDate(g.hoursAsOf))+(g.hoursTitle&&g.hoursTitle!==g.title?' · карточка «'+esc(g.hoursTitle)+'»':'')+'.</p>':'')+(g.coverNote?'<p class="quiet">'+esc(g.coverNote)+'</p>':'')+(g.coverKind==='keyart'?'<p class="quiet">Подтверждённая обложка коробки отсутствует. Показан арт игры.</p>':g.coverKind==='screen'?'<p class="quiet">Обложка отсутствует. Показан кадр официального трейлера.</p>':''));
 $('#detail').innerHTML='<a class="back" id="back" href="#'+esc(lastListHash)+'">'+icon('left')+(lastListHash==='home'?'На главную':'Назад к списку')+'</a><div class="detailrow">'+cover+'<div class="detailIntro"><div class="detailhead"><div class="detailKicker">'+esc(plat(g.platform))+' · '+(g.status==='announced'?'АНОНС':esc(g.year||'РЕЛИЗ'))+'</div><h1>'+esc(g.title)+'</h1><div class="detailsub">'+esc([g.genres.slice(0,2).join(' / '),g.publisher].filter(Boolean).join(' · '))+'</div></div><p class="lead">'+esc(g.description||'Подробное описание пока не найдено.')+'</p><div class="metricrow">'+metrics+'</div></div></div><div class="detailnav">'+[['spec','Об издании'],['purchase','Где купить'],['reviews','Обзоры'],['record','Моя запись']].map(([id,t])=>'<a href="#game/'+g.id+'/'+id+'">'+t+'</a>').join('')+'</div><div class="detailsections"><div class="column">'+section('play','Как играется',features)+gallery+spec+reviews+'</div><div class="column">'+editor(g)+purchase+sourcePanel+'</div></div>';
 $('#detail').querySelectorAll('[data-light]').forEach(b=>b.onclick=()=>openLight(Number(b.dataset.light)));wireEditor(g);if(focus&&['record','purchase','spec','reviews'].includes(focus))requestAnimationFrame(()=>document.getElementById(focus)?.scrollIntoView());else window.scrollTo(0,0);
}
function updateLight(){const g=byId.get(current),s=lightSet[lightPos];$('#lightImage').src=s.src;$('#lightImage').alt=(g?.title?g.title+' · ':'')+s.label;$('#lightTitle').textContent=s.label;$('#lightIndex').textContent=(lightPos+1)+' / '+lightSet.length;$('#lightPrev').hidden=$('#lightNext').hidden=lightSet.length<2}
function openLight(n){lightPos=n;updateLight();$('#lightbox').showModal()}
function stepLight(d){lightPos=(lightPos+d+lightSet.length)%lightSet.length;updateLight()}
$('#lightClose').onclick=()=>$('#lightbox').close();$('#lightPrev').onclick=()=>stepLight(-1);$('#lightNext').onclick=()=>stepLight(1);$('#lightbox').onclick=e=>{if(e.target===$('#lightbox'))$('#lightbox').close()};
document.addEventListener('keydown',e=>{if($('#lightbox').open){if(e.key==='ArrowLeft')stepLight(-1);if(e.key==='ArrowRight')stepLight(1);return}if(e.key==='/'&&!current&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){e.preventDefault();$(view==='home'?'#homeQuery':'#search').focus()}});
async function route(){
 const hash=location.hash,parts=hash.slice(1).split('?')[0].split('/');
 if(parts[0]==='switch2'){history.replaceState(history.state,'','#'+exclusiveHash('Nintendo Switch 2'));return route()}
 if(parts[0]==='game'&&!byId.has(parts[1])&&/^(?:lb-\d+|mc-\d+-\d+)$/.test(parts[1])){
  await checkPortal();if(location.hash!==hash)return;
  const alternate=pressSnapshot.editions[parts[1]];
  if(alternate){
   let row=mcRow(parts[1],alternate);
   if(alternate.lb){
    try{const list=await loadLibrary();row=list.find(e=>e.row[0]===alternate.lb)?.row||row}catch{}
    if(location.hash!==hash)return
   }
   installCard(parts[1],row);return route()
  }
  const pending='Открываем карточку игры…';
  $('#feedback').textContent=pending;
  let failed=false;
  try{
   const list=await loadLibrary();if(location.hash!==hash)return;
   const found=list.find(e=>editionId(e.row)===parts[1]||'lb-'+e.row[0]===parts[1]);
   if(found)installCard(parts[1],found.row)
  }catch{failed=true}
  finally{if($('#feedback').textContent===pending)$('#feedback').textContent=''}
  if(location.hash!==hash)return;
  if(!byId.has(parts[1])){
   const from=view==='best'?bestHash():view==='exclusives'?exclusiveHash(exclusivePlatform):view==='allgames'?savedBrowseHash():view;
   current=null;$('#homeView').hidden=true;$('#libraryView').hidden=true;$('#detail').hidden=false;
   $('#detail').innerHTML='<a class="back" href="#'+esc(from)+'">← Назад к списку</a><section class="panel"><h1>'+(failed?'Не удалось открыть справочник':'Издание отсутствует в справочнике')+'</h1>'+(failed?'<button type="button" class="smallbtn">Попробовать ещё раз</button>':'')+'</section>';
   if(failed)$('#detail button').onclick=route;
   return
  }
 }
 const g=parts[0]==='game'&&byId.get(parts[1]);
 if($('#lightbox').open)$('#lightbox').close();
 if(g){
  if(!current){
   const origin=history.state?.exclusiveOrigin;
   if(view!=='exclusives'&&origin?.game===g.id&&exclusiveIndex.platforms.includes(origin.platform)){
    view='exclusives';exclusivePlatform=origin.platform
   }
   const ranked=history.state?.bestOrigin;
   if(view!=='best'&&ranked?.game===g.id&&typeof ranked.list==='string'){
    view='best';bestState=readBestHash(ranked.list)
   }
   const catalogOrigin=history.state?.catalogOrigin;
   if(!['best','exclusives'].includes(view)&&catalogOrigin?.game===g.id&&typeof catalogOrigin.list==='string'){
    view='allgames'
   }
   if(history.state?.calendarOrigin?.game===g.id)view='calendar';
   savedScroll=window.scrollY;lastView=view;
   lastListHash=view==='exclusives'?exclusiveHash(exclusivePlatform):view==='best'?bestHash():view;
   if(view==='calendar'){
    lastListHash=history.state?.calendarOrigin?.list||calendarHash(calMonth,calPlatform,calDay);
    history.replaceState({...history.state,calendarOrigin:{game:g.id,list:lastListHash}},'')
   }
   if(view==='allgames'){
    lastListHash=catalogOrigin?.game===g.id?catalogOrigin.list:savedBrowseHash();
    history.replaceState({...history.state,catalogOrigin:{game:g.id,list:lastListHash}},'')
   }
   if(view==='best')history.replaceState({...history.state,bestOrigin:{game:g.id,list:lastListHash}},'');
   if(view==='exclusives'&&exclusivePlatform){
    history.replaceState({...history.state,exclusiveOrigin:{game:g.id,platform:exclusivePlatform}},'')
   }
  }
  const same=current===g.id;current=g.id;$('#homeView').hidden=true;$('#libraryView').hidden=true;$('#detail').hidden=false;if(!same)openDetail(g,parts[2]);else if(parts[2])document.getElementById(parts[2])?.scrollIntoView();document.title=g.title+' · Картотека';return}
 const v=Object.hasOwn(views,parts[0])?parts[0]:'home';
 const nextPlatform=v==='exclusives'?exclusiveIndex.platforms.find(name=>exclusiveSlug(name)===parts[1])||'':'';
 const platformChanged=nextPlatform!==exclusivePlatform;
 const nextBest=v==='best'?readBestHash(hash):null;
 const bestChanged=nextBest&&bestHash(nextBest)!==bestHash();
 const returning=!!current&&v===lastView&&!platformChanged&&!bestChanged;
 current=null;exclusivePlatform=nextPlatform;$('#detail').hidden=true;$('#detail').replaceChildren();$('#libraryView').hidden=v==='home';$('#homeView').hidden=v!=='home';
 if(view!==v||platformChanged||bestChanged){expandedModel=null;clearFilters();$('#sort').value=v==='best'?'critic':'featured';$('#filters').hidden=true;$('#filterToggle').setAttribute('aria-expanded','false')}
 if(v==='allgames'){
  const params=new URLSearchParams(hash.split('?').slice(1).join('?'));
  catalogPlatform=params.get('platform')||'';catalogSort=['recent','old','cheap','expensive','name','user','critic'].includes(params.get('sort'))?params.get('sort'):'featured';
  setFilterFamily(true,'*');$('#sort').value=catalogSort;
  for(const k of Object.keys(filters)){if(k!=='platform')$('#f-'+k).value=params.get(k)||''}
  quick=picks.some(([k])=>k===params.get('quick'))?params.get('quick'):'';
  $('#search').value=params.get('q')||''
 }
 if(v==='calendar')readCalendar(hash);
 if(nextBest){bestState=nextBest;$('#search').value=bestState.q}
 view=v;$$('[data-nav]').forEach(a=>{a.classList.toggle('on',a.dataset.nav===view);if(a.dataset.nav===view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});render();document.title=view==='home'?'Картотека — каталог игр и консолей':views[view]+(view==='best'&&bestState.platform?' · '+exclusivePlatformLabel(bestState.platform):'')+(view==='exclusives'&&exclusivePlatform?' · '+exclusivePlatformLabel(exclusivePlatform):'')+' · Картотека';requestAnimationFrame(()=>window.scrollTo(0,returning?savedScroll:0))
}
window.addEventListener('hashchange',route);window.addEventListener('storage',e=>{if(!cloud&&!githubSync.connected()&&e.key===storageKey){readState();if(!current)render()}});$('#lookupPlatform').onchange=lookup;$('#manualPurchase').onsubmit=manualPurchase;hero(0);route();githubSync.start();checkPortal();if(storeError)toast('Проверьте доступ к локальному хранилищу. Резервная копия доступна в «Моей коллекции».');
