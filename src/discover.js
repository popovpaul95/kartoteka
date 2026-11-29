// Справочник доступен и в автономной сборке, включая загруженные фото моделей.
const directory=JSON.parse($('#directoryData').textContent);
const models=new Map();
for(const p of directory.platforms)models.set(p.id,p);
for(const [id,p] of Object.entries(directory.devices))models.set(id,{...p,id,personalModel:true});
let platformRefresh=0;
async function refreshModels(){
 if(!/^https?:$/.test(location.protocol)||Date.now()-platformRefresh<86400000)return;
 platformRefresh=Date.now();
 try{
  const response=await fetch('src/platforms.json',{cache:'no-cache',signal:AbortSignal.timeout(15000)});
  if(!response.ok)return;
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length<60)return;
  const profiles=[];
  for(const p of rows){
   if(!/^lbp-\d+$/.test(p.id)||typeof p.title!=='string'||!p.specs||!Array.isArray(p.aliases))return;
   const file=p.file==='assets/platforms/'+p.id+'.webp'?p.file:null;
   profiles.push({...p,image:models.get(p.id)?.image||file})
  }
  const changed=profiles.length!==directory.platforms.length||profiles.some(p=>{const old=models.get(p.id);return !old||['title','aliases','category','specs','overview','file','source','imagePage','imageSource'].some(k=>JSON.stringify(old[k])!==JSON.stringify(p[k]))});
  if(!changed)return;
  directory.platforms=profiles;
  for(const p of profiles)models.set(p.id,p);
  if(['consoles','calendar'].includes(view)&&!current&&!$('#lightbox').open)render();
  if($('#platformPicker').open)picker();
  const choices=$('#hardwareModels');
  if(view==='hardware'&&choices)choices.replaceChildren(...hardwareModelTitles().map(title=>new Option(title)))
 }catch{/* Встроенные карточки остаются доступны без сети. */}
}
const modelTitle=p=>p.personalModel?p.title:platformName(p.title);
const modelCategory=p=>p.kind||(p.category==='Handhelds'?'Портативная консоль':'Домашняя консоль');
function modelImage(p){return hardwareArt[p.id]?.image||p.image}
function modelSummary(p){
 if(p.description)return p.description;
 const s=p.specs,year=s.ReleaseDate?.slice(0,4);
 return modelCategory(p)+(s.Manufacturer?' производства '+s.Manufacturer:'')+(year?' ('+year+')':'')+'. Подробного описания в картотеке пока нет.'
}
function gamePlatformFor(p){
 if(!p.personalModel)return p;
 if(p.platformId)return models.get(p.platformId);
 const title=normal(p.title);
 return directory.platforms.find(platform=>modelNames(platform).some(name=>normal(name)===title))
}
function modelInfo(p){
 const s=p.specs||{}, pairs=[['Тип',modelCategory(p)],['Производитель',p.manufacturer||s.Manufacturer],['Год выпуска',s.ReleaseDate?.slice(0,4)],['Носитель',s.Media],['Процессор',s.Cpu],['Память',s.Memory],['Экран / видеовыход',s.Display]].filter(([,v])=>v);
 const description=p.description||p.overview?russianDescription(p.description||p.overview):'<p>'+esc(modelSummary(p))+'</p>';
 return description+facts(pairs)+(p.overview&&!alreadyRussian(p.overview)?originalDescription(p.overview,'LaunchBox'):'')+link('Источник сведений',p.source)+(p.imagePage?link('Источник изображения',p.imagePage):'')
}
function modelFor(id,h){
 const linked=models.get(h.model)||models.get(id);
 if(linked?.personalModel)return linked;
 const named=exactModel(h.title);
 return named&&named.platformId===linked?.id?named:linked||named
}
function hardwareModelTitles(){return Array.from(models.values()).flatMap(p=>p.japanTitle?[modelTitle(p),p.japanTitle]:[modelTitle(p)])}
function japaneseLargeModel(id,h){return id.endsWith('-jp')||/\bll\b/i.test(h.title)||normal(h.title).endsWith('ll')}
function modelNames(p){return [modelTitle(p),p.title,...(p.aliases||[])].filter(Boolean)}
function exactModel(title){
 const key=normal(title);if(!key)return null;
 return Array.from(models.values()).reverse().find(p=>modelNames(p).some(t=>normal(t)===key))
}
function ownedModel(p,japanese=null){
 return Object.entries(hardware).find(([id,h])=>{
  const same=id===p.id||modelFor(id,h)?.id===p.id||normal(h.title)===normal(modelTitle(p));
  if(!same||japanese===null||!p.japanTitle)return same;
  return japaneseLargeModel(id,h)===japanese
 })
}
function modelAdd(p,japanese=false){
 if(ownedModel(p,japanese))return;
 const baseId=(p.personalModel?p.id:'hw-'+p.id)+(japanese?'-jp':'');
 const id=hardware[baseId]?'hw-'+crypto.randomUUID():baseId;
 hardware={...hardware,[id]:{title:japanese?p.japanTitle:modelTitle(p),kind:p.kind||'Консоль',note:'',photo:null,model:p.id}};
 save(memory);prepareRussian(deviceTranslationSource(id,hardware[id]));render();if(!storeError)toast('Добавлено в технику')
}
function modelAddButtons(p){
 return (p.japanTitle?[false,true]:[false]).map(jp=>{
  const edition=p.japanTitle?(jp?'LL (Япония)':'XL'):'';
  const has=ownedModel(p,jp);
  const text=has?(edition?edition+' в моей технике':'В моей технике'):(edition?'Добавить '+edition:'Добавить в мою технику');
  return '<button type="button" class="smallbtn modelAdd" data-jp="'+jp+'" '+(has?'disabled':'')+'>'+text+'</button>'
 }).join(' ')
}
function zoomFigures(container){
 const images=Array.from(container.querySelectorAll('figure img'));
 images.forEach((im,index)=>{
  const button=document.createElement('button');button.type='button';button.className='zoomPhoto';button.setAttribute('aria-label','Увеличить: '+im.alt);
  im.replaceWith(button);button.append(im);
  button.onclick=()=>{lightSet=images.map(i=>({src:i.currentSrc||i.src,label:i.alt}));openLight(index)}
 })
}
let catalogPlatform='',catalogSort='featured',catalogVersion=0,expandedModel=null;
function allGamesHash(platform='', query='', sort='featured'){
 const params=new URLSearchParams();
 if(platform)params.set('platform',platform);
 if(query)params.set('q',query);
 if(sort!=='featured')params.set('sort',sort);
 return params.size?'allgames?'+params:'allgames'
}
function saveGameFilters(){
 history.replaceState(history.state,'','#'+allGamesHash(catalogPlatform,$('#search').value,catalogSort))
}
const featuredEditions=Object.keys(initialEntries).filter(k=>k.startsWith('lb-'));
function directoryView(){
 const v=view,token=++catalogVersion,root=$('#directory'),q=normal($('#search').value);
 $('#sectionTitle').textContent=views[v];
 if(v==='consoles'){
  refreshModels();
  const profiles=Array.from(models.values());
  const ownedTitles=new Set(profiles.filter(p=>p.personalModel).map(p=>normal(p.title)));
  const rows=profiles.filter(p=>(p.personalModel||!ownedTitles.has(normal(modelTitle(p))))&&(modelNames(p).some(n=>normal(n).includes(q))||p.platformId&&normal(models.get(p.platformId)?.title).includes(q))).sort((a,b)=>modelTitle(a).localeCompare(modelTitle(b),'ru'));
  $('#count').textContent=rows.length;
  const p=models.get(expandedModel);
  root.innerHTML=(p?'<section id="modelDetail" class="panel"><button type="button" class="smallbtn modelClose">Закрыть карточку</button><h2>'+esc(modelTitle(p))+'</h2>'+(modelImage(p)?'<figure><img src="'+esc(modelImage(p))+'" alt="'+esc(modelTitle(p))+'"></figure>':'')+modelInfo(p)+modelAddButtons(p)+'</section>':'')+'<div class="grid">'+rows.slice(0,limit).map(p=>'<article class="card"><button type="button" data-model="'+p.id+'" class="hardwareCard">'+(modelImage(p)?'<img loading="lazy" src="'+esc(modelImage(p))+'" alt="">':'')+'<h2 class="cardTitle">'+esc(modelTitle(p))+'</h2><div class="mini">'+esc(modelCategory(p))+(p.japanTitle?' · '+esc(p.japanTitle):'')+(ownedModel(p)?' · В коллекции':'')+'</div></button></article>').join('')+'</div>';
  if(p){
   const platform=gamePlatformFor(p);
   if(platform){
    const browse=document.createElement('a');browse.className='smallbtn';browse.href='#'+allGamesHash(platform.title);browse.textContent='Игры для '+modelTitle(platform);
    $('#modelDetail').append(browse);
    const variants=profiles.filter(m=>m.platformId===p.id);
    if(variants.length){
     const title=document.createElement('h3');title.textContent='Модели семейства';
     const links=document.createElement('div');links.className='links';
     for(const m of variants){
      const btn=document.createElement('button');btn.type='button';btn.className='smallbtn';btn.dataset.model=m.id;
      btn.textContent=modelTitle(m)+(m.japanTitle?' / LL':'');links.append(btn)
     }
     $('#modelDetail').append(title,links)
    }
   }
  }
  root.querySelectorAll('[data-model]').forEach(b=>b.onclick=()=>{expandedModel=b.dataset.model;render();$('#modelDetail').scrollIntoView({block:'start'})});
  if(p){zoomFigures($('#modelDetail'));root.querySelector('.modelClose').onclick=()=>{expandedModel=null;render()};root.querySelectorAll('.modelAdd').forEach(btn=>btn.onclick=()=>modelAdd(p,btn.dataset.jp==='true'))}
  directoryEnd(rows.length);return
 }
 root.innerHTML='<p role="status">Открываем справочник игр…</p>';$('#count').textContent='…';$('#more').hidden=true;
 loadLibrary().then(list=>{
  if(token!==catalogVersion||view!==v||current)return;
  const platforms=Array.from(new Set(list.map(e=>e.row[2]))).sort();
  let rows=list.filter(e=>(!q||e.key.includes(q))&&(!catalogPlatform||e.row[2]===catalogPlatform));
  if(catalogSort==='name')rows.sort((a,b)=>a.row[1].localeCompare(b.row[1],'ru'));
  else if(catalogSort==='critic')rows.sort((a,b)=>(sourceEdition(b.row[0])?.score??-1)-(sourceEdition(a.row[0])?.score??-1));
  else if(catalogSort==='recent')rows.sort((a,b)=>(sourceDate(b.row[0])||String(b.row[3]||'')).localeCompare(sourceDate(a.row[0])||String(a.row[3]||'')));
  else if(!q&&!catalogPlatform){
   const featured=new Set(featuredEditions);rows=[...rows.filter(e=>featured.has('lb-'+e.row[0])),...rows.filter(e=>!featured.has('lb-'+e.row[0]))]
  }else if(q){rows.sort((a,b)=>Number(b.key===q)-Number(a.key===q)||Number(b.key.startsWith(q))-Number(a.key.startsWith(q)))}
  $('#count').textContent=rows.length;
  root.innerHTML='<div class="directoryTools"><label>Платформа <select id="directoryPlatform"><option value="">Все платформы</option>'+platforms.map(n=>'<option value="'+esc(n)+'">'+esc(platformName(n))+'</option>').join('')+'</select></label><label>Порядок <select id="directorySort"><option value="featured">По умолчанию</option><option value="name">Название А–Я</option><option value="recent">Сначала новые</option><option value="critic">Metascore ↓</option></select></label></div><div class="grid"></div>';
  const filter=$('#directoryPlatform'),sort=$('#directorySort');filter.value=catalogPlatform;sort.value=catalogSort;
  filter.onchange=()=>{catalogPlatform=filter.value;saveGameFilters();limit=24;render()};sort.onchange=()=>{catalogSort=sort.value;saveGameFilters();limit=24;render()};
  const grid=root.querySelector('.grid');
  for(const {row} of rows.slice(0,limit))appendEditionCard(grid,row,true);
  directoryEnd(rows.length)
 }).catch(()=>{if(view===v&&token===catalogVersion){root.textContent='Не удалось открыть справочник.';$('#count').textContent='0'}})
}
function appendEditionCard(grid,row,fullEdition){
 const id=editionId(row);const art=collectionArt[id],file=art?.file||row[6]||row[10]?.[0],src=localCovers[file]||(validImageFile(file)?'https://images.launchbox-app.com/'+file:null);
 const m=sourceEdition(row[0]),cover=src||mcImage(m);
 const el=document.createElement('article');el.className='card';
 el.innerHTML='<a class="cardlink" href="#game/'+id+'"><span class="coverframe">'+(cover?'<img loading="lazy" src="'+esc(cover)+'" alt="'+esc(row[1])+'">':'<span class="noart">'+esc(row[1])+'</span>')+(m?.score?'<span class="score" title="Metascore · '+esc(platformName(row[2]))+'">'+m.score+'</span>':'')+'</span><h2 class="cardTitle">'+esc(row[1])+'</h2><div class="mini">'+esc([platformName(row[2]),row[3],owned(memory[id]?.status)?'В коллекции':null].filter(Boolean).join(' · '))+'</div></a>';
 const im=el.querySelector('img');if(im)im.onerror=()=>{
  const fallback=document.createElement('span');fallback.className='noart';fallback.textContent=row[1];im.replaceWith(fallback)
 };
 if(fullEdition)el.querySelector('a').onclick=()=>{if(!byId.has(id))installCard(id,row)};
 grid.append(el)
}
function directoryEnd(n){
 $('#more').hidden=n<=limit;$('#more').textContent='Показать ещё '+Math.min(24,Math.max(0,n-limit));$('#empty').hidden=!!n;$('#empty').textContent='По запросу ничего не найдено.'
}
const switchTitles=new Map();
for(const g of games){
 for(const p of g.platform==='Обе'?['Switch','Switch 2']:[g.platform])switchTitles.set(normal(g.title)+'|'+p,g.id)
}
function editionId(row){
 const saved=typeof row[0]==='number'&&pressKeysByLb.get(row[0]);
 if(saved&&memory[saved])return saved;
 return switchTitles.get(normal(row[1])+'|'+platformName(row[2]))||(typeof row[0]==='string'?row[0]:'lb-'+row[0])}
function editionDescription(g,row){
 const note=directory.editions[g.id],press=sourceEdition(row[0]);
 const overview=row[11]||note?.overview||press?.overview;
 const origin=overview&&overview===press?.overview?'Metacritic':'LaunchBox';
 let description=note?.ru?'<p class="lead" lang="ru">'+esc(note.ru)+'</p>':'';
 if(overview){
  const translated=russianDescription(overview);
  description+=note?.ru?'<details><summary>Подробное описание</summary>'+translated+'</details>':translated;
  if(!alreadyRussian(overview))description+=originalDescription(overview,origin);
 }else if(row[12])description+=articleInfo(row[12]);
 if(!description){
  description='<p class="lead" lang="ru">'+esc(g.title+' — издание для '+g.platform+(g.year?' ('+g.year+')':'')+'.')+'</p><p class="quiet">Подробного описания в картотеке пока нет.</p>'
 }
 const reference=row[12]&&overview?link('Статья в Википедии',row[12].url):'';
 return '<div class="editionBlurb">'+description+reference+(needsArticle(g.id)&&memory[g.id]?lookupControl(g.id):'')+'</div>'
}
