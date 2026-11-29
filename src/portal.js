// Снимки в HTML дают тот же календарь и характеристики без соединения.
let editionSnapshot=JSON.parse($('#editionFacts').textContent),pressSnapshot=JSON.parse($('#pressData').textContent);
const snapshotVersions=JSON.parse($('#snapshotVersions').textContent);
const editorialGames=games.slice();
let pressByLb,pressKeysByLb,pressList,refreshingPortal,lastPortalCheck=0;
function indexPress(){
 pressByLb=new Map();pressKeysByLb=new Map();pressList=[];
 for(const [key,item] of Object.entries(pressSnapshot.editions)){
  pressList.push([key,item]);if(item.lb){pressByLb.set(item.lb,item);pressKeysByLb.set(item.lb,key)}
 }
}
indexPress();
function sourceEdition(number){return typeof number==='string'?pressSnapshot.editions[number]:pressByLb.get(number)}
function mcLink(m){return 'https://www.metacritic.com/game/'+encodeURIComponent(m.slug)+'/critic-reviews/?platform='+encodeURIComponent(m.param)}
function mcImage(m){
 if(!m?.cover||!/^\/provider\/[\w/-]+\.(jpg|png|webp)$/i.test(m.cover))return null;
 return localCovers['mc'+m.cover.replaceAll('/','-')]||'https://www.metacritic.com/a/img/catalog'+m.cover
}
function mcRow(key,m){return [key,m.title,m.platform,m.date?.slice(0,4)||null,null,(m.genres||[]).join('; ')||null,null,null,null,m.age||null,[],m.overview||null]}
function dayLocal(){
 const d=new Date();return [String(d.getFullYear()),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
function rawFacts(number){return editionSnapshot.facts[sourceEdition(number)?.lb||number]||[]}
function genreList(raw){return (raw||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>genreNamesRu[x]||x)}
function tentativeDate(m){
 return !!(m?.upcoming&&m.date&&m.date>=dayLocal()&&/-(03-31|06-30|09-30|12-31)$/.test(m.date)&&rawFacts(m.lb)[0]!==m.date)
}
function sourceDate(number){return sourceEdition(number)?.date||rawFacts(number)[0]||null}
function pressChoices(){return [...new Set([...editorialGames.filter(g=>g.scoreSource&&g.critic>=80).map(g=>g.scorePlatform),...pressList.filter(([,m])=>m.score>=80).map(([,m])=>m.platform)].filter(Boolean))]}
function pressDirectory(){
 const items=new Map(),state=bestState,today=dayLocal(),accept=directoryPredicate();
 for(const g of editorialGames){
  if(g.status==='released'&&g.scoreSource&&g.critic>=80)items.set(g.scorePlatform+'|'+g.id,{id:g.id,title:g.title,platform:g.scorePlatform,score:g.critic,url:g.scoreSource})
 }
 for(const [key,m] of pressList){
  if(m.score<80||!m.date||m.date>today)continue;
  const id=editionId([m.lb||key,m.title,m.platform]);
  items.set(m.platform+'|'+id,{id,title:m.title,platform:m.platform,score:m.score,url:mcLink(m)})
 }
 const rows=[...items.values()].filter(r=>(!state.platform||state.platform===r.platform)&&normal(r.title).includes(normal(state.q))&&accept(r.id,r.title,r.platform)).sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title,'ru'));
 $('#sectionTitle').textContent='Лучшие игры';$('#count').textContent=String(rows.length);
 $('#directory').innerHTML=rows.length?'<table class="rankTable"><caption class="visuallyHidden">Оценки критиков Metacritic</caption><thead><tr><th>Место</th><th>Игра</th><th>Metascore</th></tr></thead><tbody>'+rows.slice(0,limit).map((r,i)=>'<tr><td>'+String(i+1)+'</td><td><a class="rankGame" href="#game/'+esc(r.id)+'"><span><strong>'+esc(r.title)+'</strong><small>'+esc(platformName(r.platform))+'</small></span></a></td><td>'+link(String(r.score),r.url)+'</td></tr>').join('')+'</tbody></table>':'';
 directoryEnd(rows.length)
}
async function checkPortal(){
 if(refreshingPortal)return refreshingPortal;
 if(!/^https?:$/.test(location.protocol)||Date.now()-lastPortalCheck<3600000)return;
 lastPortalCheck=Date.now();
 refreshingPortal=(async()=>{try{
  const read=async file=>{const r=await fetch('assets/catalog/'+file+'.json',{cache:'no-cache',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Снимок недоступен');return r.json()};
  const next=await read('versions');
  let changed=false;
  for(const key of ['editions','metacritic','library','platforms','ratings','exclusives']){
   if(!next[key]||next[key]===snapshotVersions[key])continue;
   if(key==='editions'){const s=await read(key);if(s.version!==1||!s.facts||!s.days)continue;editionSnapshot=s}
   if(key==='metacritic'){const s=await read(key);if(s.version!==1||!s.editions)continue;pressSnapshot=s;indexPress();$('#bestPlatform').removeAttribute('data-source')}
   if(key==='library'||key==='metacritic'){libraryPromise=null;libraryLoadedAt=0}
   if(key==='platforms')platformRefresh=0;
   if(key==='ratings')ratingsChecked=0;
   if(key==='exclusives')exclusiveRefresh=0;
   snapshotVersions[key]=next[key];changed=true
  }
  if(changed&&!current&&['calendar','allgames','best','exclusives'].includes(view))render()
 }catch{lastPortalCheck=Date.now()-3300000}})();
 try{await refreshingPortal}finally{refreshingPortal=null}
}
window.addEventListener('focus',checkPortal);
setInterval(()=>{if(!document.hidden)checkPortal()},3600000);

function picker(){
 const text=normal($('#platformQuery').value);
 const rows=directory.platforms.concat(Object.values(pcStores).map(title=>({title,aliases:[title==='Steam'?'Стим':'Epic Games EGS Эпик']}))).filter(p=>modelNames(p).concat(platformName(p.title)).some(t=>normal(t).includes(text)))
  .sort((a,b)=>platformName(a.title).localeCompare(platformName(b.title),'ru',{numeric:true}));
 $('#platformLinks').innerHTML=rows.length?rows.map(p=>'<button type="button" data-platform="'+esc(p.title)+'">'+esc(exclusivePlatformLabel(p.title))+'</button>').join(''):'<p>Консоль не найдена.</p>'
}
$('#openPlatforms').onclick=()=>{$('#platformQuery').value='';picker();$('#platformPicker').showModal();$('#platformQuery').focus();refreshModels()};
$('#closePlatforms').onclick=()=>$('#platformPicker').close();
$('#platformQuery').oninput=picker;
$('#platformLinks').onclick=e=>{
 const button=e.target.closest('button[data-platform]');if(!button)return;
 $('#platformPicker').close();location.hash=allGamesHash(button.dataset.platform)
};

let calMonth='',calPlatform='',calDay='';
function calendarHash(month=calMonth,platform=calPlatform,day=''){
 const p=new URLSearchParams();if(month)p.set('month',month);if(platform)p.set('platform',platform);if(day)p.set('day',day);return 'calendar'+(p.size?'?'+p:'')
}
function readCalendar(hash){
 const p=new URLSearchParams(hash.split('?')[1]||'');const month=p.get('month');
 calMonth=/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)?month:dayLocal().slice(0,7);
 calPlatform=p.get('platform')||'';
 const day=p.get('day')||'',end=new Date(...calMonth.split('-').map(Number),0).getDate();
 calDay=/^\d{2}$/.test(day)&&Number(day)>=1&&Number(day)<=end?day:''
}
function shiftMonth(delta){
 const [year,month]=calMonth.split('-').map(Number),d=new Date(year,month-1+delta,1);
 if(d.getFullYear()>=1000&&d.getFullYear()<=9999)location.hash=calendarHash(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))
}
$('#calMonth').onchange=e=>{if(e.target.value)location.hash=calendarHash(e.target.value)};
$('#calPlatform').onchange=e=>{location.hash=calendarHash(calMonth,e.target.value)};
$('#calPrev').onclick=()=>shiftMonth(-1);$('#calNext').onclick=()=>shiftMonth(1);$('#calNow').onclick=()=>{location.hash=calendarHash(dayLocal().slice(0,7))};
const dayFormat=new Intl.DateTimeFormat('ru',{weekday:'long',day:'numeric',month:'long'});
const monthFormat=new Intl.DateTimeFormat('ru',{month:'long',year:'numeric'});
function monthGrid(rows){
 const counts=new Map();
 for(const e of rows)if(!e.tentative)counts.set(e.date,(counts.get(e.date)||0)+1);
 const first=new Date(calMonth+'-01T12:00:00'),end=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
 const firstColumn=1+(first.getDay()+6)%7,today=dayLocal();
 let html='<aside class="monthSheet" aria-label="Дни месяца"><h2>'+esc(monthFormat.format(first))+'</h2><div class="monthDays">';
 for(const label of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'])html+='<span class="weekday" aria-hidden="true">'+label+'</span>';
 for(let n=1;n<=end;n++){
  const day=String(n).padStart(2,'0'),date=calMonth+'-'+day,num=counts.get(date)||0;
  const style=n===1?' style="grid-column:'+firstColumn+'"':'';
  if(!num){html+='<span class="noRelease"'+style+'>'+n+'</span>';continue}
  const selected=calDay===day;
  const label=dayFormat.format(new Date(date+'T12:00:00'))+', изданий: '+num;
  html+='<a href="#'+esc(calendarHash(calMonth,calPlatform,selected?'':day))+'"'+style+
    (selected?' class="selectedDate" aria-current="true"':'')+(date===today?' data-today="true"':'')+
    ' aria-label="'+esc(label)+'" title="'+esc(label)+'"><b>'+n+'</b><small>'+num+'</small></a>'
 }
 return html+'</div>'+(calDay?'<a class="monthReset" href="#'+esc(calendarHash())+'">Весь месяц</a>':'')+'</aside>'
}
function calendarDirectory(){
 refreshModels();
 const platforms=[...new Set(['Windows',...directory.platforms.map(p=>p.title)])].sort((a,b)=>platformName(a).localeCompare(platformName(b),'ru'));
 const select=$('#calPlatform');if(select.length!==platforms.length+1)select.replaceChildren(new Option('Все платформы',''),...platforms.map(p=>new Option(exclusivePlatformLabel(p),p)));
 select.value=calPlatform;$('#calMonth').value=calMonth;
 $('#sectionTitle').textContent='Календарь релизов';
 $('#calStamp').textContent='Даты по платформам · LaunchBox от '+ruDate(editionSnapshot.asOf)+' · Metacritic от '+ruDate(pressSnapshot.asOf);
 const q=normal($('#search').value),events=new Map(),native=new Map(),accept=directoryPredicate();
 for(const g of editorialGames){
  const p=g.platform==='Switch'?'Nintendo Switch':g.platform==='Switch 2'?'Nintendo Switch 2':null;
  if(p&&g.date&&/^\d{4}-\d{2}-\d{2}$/.test(g.date))native.set(p+'|'+g.id,{id:g.id,title:g.title,platform:p,date:g.date,url:g.releaseSource||g.source,source:g.dateRegion||'Источник'})
 }
 function add(id,title,platform,date,url,source,tentative=false){
  if(!date?.startsWith(calMonth+'-')||calPlatform&&platform!==calPlatform||q&&!normal(title).includes(q)||!accept(id,title,platform))return;
  events.set(platform+'|'+id,{id,title,platform,date,url,source,tentative})
 }
 for(const [date,rows] of Object.entries(editionSnapshot.days)){
  if(!date.startsWith(calMonth+'-'))continue;
  for(const [number,title,platform] of rows){
   const id=editionId([number,title,platform]);
   if(native.has(platform+'|'+id)||pressByLb.get(number)?.date)continue;
   add(id,title,platform,date,ratingSource(number),'LaunchBox')
  }
 }
 for(const [key,m] of pressList){
  const id=editionId([m.lb||key,m.title,m.platform]);if(!native.has(m.platform+'|'+id))add(id,m.title,m.platform,m.date,mcLink(m),'Metacritic',tentativeDate(m))
 }
 for(const e of native.values())add(e.id,e.title,e.platform,e.date,e.url,e.source);
 const monthRows=[...events.values()];
 const rows=(calDay?monthRows.filter(e=>!e.tentative&&e.date===calMonth+'-'+calDay):monthRows).sort((a,b)=>Number(a.tentative)-Number(b.tentative)||a.date.localeCompare(b.date)||a.title.localeCompare(b.title,'ru')||a.platform.localeCompare(b.platform));
 let html='',last='';
 for(const e of rows.slice(0,limit)){
  const group=e.tentative?'tentative':e.date;
  if(last!==group){
   last=group;html+=e.tentative?'<h2 class="releaseDay">Предварительные сроки</h2><p class="quiet">Источник указывает конец квартала. Точный день пока требует подтверждения.</p>':'<h2 class="releaseDay"><time datetime="'+last+'">'+esc(dayFormat.format(new Date(last+'T12:00:00')))+'</time></h2>'
  }
  html+='<div class="releaseLine"><a href="#game/'+esc(e.id)+'"><strong>'+esc(e.title)+'</strong><small>'+esc(exclusivePlatformLabel(e.platform))+'</small></a>'+link(e.source,e.url)+'</div>'
 }
 $('#count').textContent=String(rows.length);$('#directory').innerHTML='<div class="releaseCalendar">'+monthGrid(monthRows)+'<div class="releaseAgenda">'+html+'</div></div>';directoryEnd(rows.length);
 if(!rows.length)$('#empty').textContent='На этот месяц нет релизов с известной датой по выбранным условиям.'
}
function editionProfile(number,title,platform,year){
 const [date,release,coop,players,genres,age,stars,votes,media]=rawFacts(number),m=sourceEdition(number);
 const when=m?.date||date;
 const discs=directory.discs.editions[m?.lb||number]||[],formats=media||[];
 const status=when>dayLocal()||m?.upcoming?'announced':(['Released','Early Access','Homebrew','Unlicensed'].includes(release)||m?.date?'released':null);
 return {id:editionId([number,title,platform]),number,title,year,platform:platformName(platform),date:when,status,
  genres:genreList(genres||(m?.genres||[]).join(';')),coop,players,ageLabel:age||m?.age,stars,votes,russian:discs.some(v=>v[2]===true)?true:null,mediaTypes:discs.length?[...new Set([...formats,'disc'])]:formats,physical:discs.length||formats.length?true:null,critic:m?.score??null,user:stars??null}
}
function externalFilters(){
 const data=filterValues(),source=exclusiveIndex.lists[exclusivePlatform]?.games||[];
 const profiles=source.map(([id,title,year])=>editionProfile(id,title,exclusivePlatform,year));
 const q=normal($('#search').value),sort=$('#sort').value;
 const filtered=sortGames(profiles.filter(g=>matches(g,data,true)&&(!q||normal(g.title).includes(q))),sort);
 const records=new Map(source.map(r=>[r[0],r])),grid=document.createElement('div');grid.className='grid';
 for(const g of filtered.slice(0,limit)){
  const row=records.get(g.number);if(row)appendEditionCard(grid,[row[0],row[1],exclusivePlatform,row[2],null,null,row[3]],false)
 }
 $('#directory').replaceChildren(grid);$('#count').textContent=String(filtered.length);directoryEnd(filtered.length);
 $('#sectionTitle').textContent='Эксклюзивы · '+exclusivePlatformLabel(exclusivePlatform);
 if(!filtered.length)$('#empty').textContent=source.length?'Нет игр с подтверждёнными данными по выбранным условиям.':'В каталоге пока нет подтверждённых эксклюзивов для этой платформы.';
 chips();$('#chips [data-quick=physical]').textContent='На носителе';$('#chips [data-quick=coop]').textContent='Совместная игра';
 const active=Object.keys(data).filter(k=>data[k]);
 $('#filterCount').textContent=active.length||'';
 const labels=[...active.map(k=>$('#f-'+k).selectedOptions[0]?.text),...quick?[$('#chips .on').textContent]:[],...q?['Поиск']:[]];
 const applied=$('#applied');applied.hidden=!labels.length;
 if(labels.length){applied.innerHTML='<span>'+esc(labels.join(' · '))+'</span><button type="button">Сбросить</button>';applied.querySelector('button').onclick=()=>{clearFilters();render()}}
}
function editionLayout(g,row,cover,focus){
 const number=row[0],m=sourceEdition(number),factsRow=rawFacts(number),profile=editionProfile(number,g.title,row[2],g.year);
 const launchboxId=m?.lb||(typeof number==='number'?number:null);
 const meta=m?.score??null,community=factsRow[6],platform=g.platform;
 const summary=editionDescription(g,row);
 const date=sourceDate(number);
 const fields=[['Платформа',platform],['Дата выхода',date?(tentativeDate(m)?'Предварительно · ':'')+ruDate(date):g.year],['Статус',profile.status==='announced'?'Анонсирована':profile.status==='released'?'Вышла':null],
  ['Издатель',g.publisher],['Разработчик',row[7]],['Жанр',g.genres.join(', ')],['Число игроков',row[8]||factsRow[3]],['Возрастной рейтинг',row[9]||factsRow[5]],
  ['Носитель',profile.mediaTypes.map(x=>x==='disc'?'Диск':'Картридж').join(', ')]];
 const coop=factsRow[2],play=section('play','Как играется',summary+facts([['Жанр',g.genres.join(', ')],['Игроки',row[8]||factsRow[3]],['Кооператив по LaunchBox',coop==null?null:coop?'Есть':'Нет']].filter(([,v])=>known(v)))+(!g.genres.length&&!row[8]&&!factsRow[3]&&coop==null?'<p>Сведения о режимах игры пока не найдены.</p>':''));
 const review=section('reviews','Оценки и обзоры', (m?.score?link('Metascore · '+meta+' / 100 · '+platform,mcLink(m))+'<p class="quiet">Проверено '+ruDate(m.checked)+'</p>':'<p>Подтверждённой оценки Metacritic для этого издания пока нет.</p>')+
  (community?'<div class="editionRatings">'+link('Игроки LaunchBox · '+rankScore.format(community)+' / 5 · '+rankNumber.format(factsRow[7])+' '+voteWord(factsRow[7]),ratingSource(launchboxId))+'</div>':ratingFacts(g.id)));
 const query=encodeURIComponent(g.title+' '+platform);
 const purchase=section('purchase','Покупка в России','<p>Поиск издания в магазинах и на площадках</p><div class="links">'+
  link('Авито · вся Россия','https://www.avito.ru/rossiya?q='+query)+link('Ozon','https://www.ozon.ru/search/?text='+query)+link('Яндекс Маркет','https://market.yandex.ru/search?text='+query)+'</div>');
 const frames=(row[10]||[]).filter(validImageFile);
 const gallery=frames.length?section('gallery','Галерея','<div class="gallery">'+frames.map((file,i)=>'<button type="button" data-frame="'+i+'" aria-label="Увеличить кадр '+(i+1)+'"><img loading="lazy" alt="'+esc(g.title)+' · игровой кадр '+(i+1)+'" src="'+esc(localCovers[file]||'https://images.launchbox-app.com/'+file)+'"></button>').join('')+'</div>'):'';
 const discRows=directory.discs.editions[m?.lb||number]||[];
 const discPanel=discRows.length?'<details><summary>Диски по регионам · '+discRows.length+'</summary><ul>'+discRows.map(([region,serial,ru,label])=>'<li>'+esc(label)+(serial?' · '+esc(serial):'')+' · '+(ru===true?'есть русский':ru===false?'русский не указан в списке языков':'языки не указаны')+'</li>').join('')+'</ul>'+link('Сведения о дисках · Redump',directory.discs.sources[row[2]])+'</details>':'';
 const links=[['spec','Об издании'],['purchase','Где купить'],['reviews','Обзоры'],['record','Моя запись']];
 const sources=storeLinks(row)+(launchboxId?link('Издание в LaunchBox',ratingSource(launchboxId)):'')+(m?link('Издание в Metacritic',mcLink(m)):'')+exclusivitySource(g.id)+(g.artSource?link('Источник изображения',g.artSource):'');
 $('#detail').innerHTML='<a class="back" href="#'+esc(lastListHash)+'">'+(lastListHash==='home'?'← На главную':'← Назад к списку')+'</a><div class="detailrow editionDetail">'+cover+
 '<div class="detailIntro"><div class="detailhead"><div class="detailKicker">'+esc(platform)+' · '+esc(g.year||'Издание')+'</div><h1>'+esc(g.title)+'</h1><div class="detailsub">'+esc([g.genres.slice(0,2).join(' / '),g.publisher].filter(Boolean).join(' · '))+'</div></div>'+
 '<div class="metricrow">'+metric('Metascore',meta)+metric('Игроки · LaunchBox',community?rankScore.format(community)+' / 5':null)+'</div></div></div><div class="detailnav">'+links.map(([id,t])=>'<a href="#game/'+esc(g.id)+'/'+id+'">'+t+'</a>').join('')+'</div>'+
 '<div class="detailsections"><div class="column">'+play+gallery+section('spec','Об издании',facts(fields.filter(([,v])=>known(v)))+discPanel)+review+'</div><div class="column">'+editor(g)+purchase+
 section('sources','Источники',sources||'<p>Запись добавлена вручную.</p>')+'</div></div>';
 const artwork=$('#detail .detailcover img');
 if(artwork)artwork.onerror=()=>{artwork.onerror=null;artwork.src=editionArt(g.title,platform);lightSet[0]={src:artwork.src,label:'Авторская обложка'}};
 function zoom(image){
  const all=[artwork,...$$('#gallery button:not([hidden]) img')].filter(Boolean);
  lightSet=all.map((im,i)=>({src:im.src,label:im===artwork?g.artDescription:im.alt}));
  openLight(all.indexOf(image))
 }
 if(artwork)artwork.parentElement.onclick=()=>zoom(artwork);
 for(const button of $$('#gallery button')){
  const im=button.querySelector('img');button.onclick=()=>zoom(im);
  im.onerror=()=>{button.hidden=true;if(!$('#gallery button:not([hidden])'))$('#gallery .gallery').textContent='Кадры недоступны без соединения с источником.'}
 }
 wireEditor(g);
 if(links.some(([id])=>id===focus))requestAnimationFrame(()=>document.getElementById(focus)?.scrollIntoView());else window.scrollTo(0,0)
}
let filterFamily='';
function setFilterFamily(external,platform){
 const key=external?platform:'native';
 if(filterFamily===key)return;
 filterFamily=key;
 const foreignGenre=new Set();
 if(external&&platform!=='*')for(const row of exclusiveIndex.lists[platform]?.games||[])for(const name of genreList(rawFacts(row[0])[4]))foreignGenre.add(name);
 const options={
  genre:external?[...foreignGenre].sort((a,b)=>a.localeCompare(b,'ru')).map(x=>[x,x]):filters.genre[1],
  ru:external?[['yes','Русский подтверждён на диске'],['unknown','Нет подтверждения']]:filters.ru[1],
  physical:external?[['yes','Подтверждён физический носитель'],['disc','Диск'],['cart','Картридж'],['unknown','Нет данных']]:filters.physical[1],
  coop:external?[['yes','С кооперативом'],['multi','От двух игроков'],['no','Без кооператива']]:filters.coop[1],
  kids:external?[['esrb:EC','ESRB EC'],['esrb:E','ESRB E'],['esrb:E10+','ESRB E10+'],['esrb:T','ESRB T'],['esrb:M','ESRB M'],['esrb:AO','ESRB AO']]:filters.kids[1],
  hours:external?[...filters.hours[1],['unknown','Нет данных']]:filters.hours[1]
 };
 if(platform==='*'&&external){
  options.genre=allGenreOptions();
  for(const name of ['ru','physical','kids','hours'])options[name]=[...new Map([...filters[name][1],...options[name]]).entries()];
  options.ru=options.ru.map(([v,t])=>[v,v==='yes'?'Есть русский':t])
 }
 for(const [field,values] of Object.entries(options)){
  const select=$('#f-'+field);select.replaceChildren(new Option('Все варианты',''),...values.map(([v,t])=>new Option(t,v)))
 }
 const hours=$('#f-hours');
 hours.disabled=external&&platform!=='*';hours.parentElement.title=external?'Для этих изданий пока нет подтверждённых значений HowLongToBeat':'';
 if(hours.disabled)hours.options[0].textContent='Нет сведений о длительности';
 $('#f-coop').parentElement.firstChild.textContent=external?'Совместная игра · тип подключения не указан':filters.coop[0];
 const sort=$('#sort');
 sort.options[0].textContent=external?'По списку источника':'Выбор редакции';
 for(const opt of sort.options)opt.hidden=external&&platform!=='*'&&['cheap','expensive'].includes(opt.value);
}
